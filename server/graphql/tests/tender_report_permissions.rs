//! Printing a tender report through `generateReport`, as the front end does: the server's own
//! schema with access control on, a signed-in user's session cookie, and the report's GraphQL
//! query run back through the schema as that user. A server test rather than an e2e case: the
//! hermetic stack's provisional permissions grant every tender ability at login (#1843), so the
//! refusal can't be reached in the app.

use std::sync::{Arc, Mutex, RwLock};

use actix_web::{
    App,
    test::{TestRequest, call_and_read_body_json, init_service},
    web::Data,
};
use chrono::{Timelike, Utc};
use graphql::{GraphSchemaData, GraphqlSchema, OperationalStatus, attach_graphql_schema};
use graphql_core::loader::{LoaderRegistry, get_loaders};
use repository::{
    PermissionType, ReportFilter, ReportRepository, StorageConnection, StringFilter, TenderRow,
    TenderRowRepository, TenderSourcingType, TenderStatus, UserAccountRow, UserPermissionRow,
    mock::{MockData, MockDataInserts, mock_store_a, mock_user_account_a},
    test_db::setup_all_with_data,
};
use serde_json::{Value, json};
use service::{
    auth_data::AuthData, plugin::validation::ValidatedPluginBucket,
    service_provider::ServiceProvider, session_store::SessionStore,
    standard_reports::StandardReports,
};

const LINES_WITH_SUPPLIER_QUOTE: &str = "tender-lines-with-supplier-quote";
const TENDER: &str = "tender_report_permissions_tender";
/// "view tenders" without "view suppliers' quotes"
const VIEWER: &str = "tender_viewer";
/// "view tenders" and "view suppliers' quotes"
const QUOTE_VIEWER: &str = "tender_quote_viewer";

/// Asks for HTML: the permission is checked when the report's data is fetched, before any
/// format is rendered, and HTML renders without the headless Chrome a PDF needs.
const GENERATE_REPORT: &str = r#"
    query generate($storeId: String!, $reportId: String!, $dataId: String) {
        generateReport(storeId: $storeId, reportId: $reportId, dataId: $dataId, format: HTML) {
            __typename
            ... on PrintReportNode { fileId }
            ... on PrintReportError {
                error {
                    __typename
                    description
                    ... on FailedToFetchReportData { errors }
                    ... on NoPermissionForReportData { errors }
                }
            }
        }
    }
"#;

fn user(id: &str) -> UserAccountRow {
    UserAccountRow {
        id: id.to_string(),
        username: id.to_string(),
        ..Default::default()
    }
}

fn grants(user_id: &str, permissions: &[PermissionType]) -> Vec<UserPermissionRow> {
    permissions
        .iter()
        .map(|permission| UserPermissionRow {
            id: format!("{user_id}_{permission:?}"),
            user_id: user_id.to_string(),
            store_id: Some(mock_store_a().id),
            permission: permission.clone(),
            context_id: None,
        })
        .collect()
}

fn report_id(connection: &StorageConnection, code: &str) -> String {
    let mut reports = ReportRepository::new(connection)
        .query_by_filter(ReportFilter::new().code(StringFilter::equal_to(code)))
        .unwrap();
    assert_eq!(reports.len(), 1, "one {code} report is installed");
    reports.pop().unwrap().report_row.id
}

#[test]
fn tender_report_lines_with_supplier_quote_needs_view_suppliers_quotes() {
    // covers: OMS-REG-PRCM-SRC-10.8
    // The server's whole schema, unoptimised, runs deeper than a test thread's default stack
    std::thread::Builder::new()
        .stack_size(64 * 1024 * 1024)
        .spawn(|| actix_rt::System::new().block_on(printing_needs_view_suppliers_quotes()))
        .unwrap()
        .join()
        .unwrap();
}

async fn printing_needs_view_suppliers_quotes() {
    use PermissionType::*;
    let (_, connection, connection_manager, database_settings) = setup_all_with_data(
        "tender_report_permissions_generate_report",
        MockDataInserts::all(),
        MockData {
            user_accounts: vec![user(VIEWER), user(QUOTE_VIEWER)],
            user_permissions: [
                grants(VIEWER, &[StoreAccess, Report, TenderQuery]),
                grants(
                    QUOTE_VIEWER,
                    &[StoreAccess, Report, TenderQuery, TenderQuoteQuery],
                ),
            ]
            .concat(),
            ..Default::default()
        },
    )
    .await;
    StandardReports::load_reports(&connection, true).unwrap();
    let now = Utc::now().naive_utc().with_nanosecond(0).unwrap();
    TenderRowRepository::new(&connection)
        .upsert_one(&TenderRow {
            id: TENDER.to_string(),
            store_id: mock_store_a().id,
            tender_number: 1,
            status: TenderStatus::ResponsesReceived,
            sourcing_type: TenderSourcingType::Competitive,
            created_datetime: now,
            created_by: mock_user_account_a().id,
            confirmed_datetime: Some(now),
            confirmed_by: Some(mock_user_account_a().id),
            ..Default::default()
        })
        .unwrap();
    let report_id = report_id(&connection, LINES_WITH_SUPPLIER_QUOTE);

    let mut settings = service::settings::test_settings(database_settings, None);
    settings.server.base_dir = std::env::temp_dir()
        .join("oms_tender_report_permissions")
        .to_string_lossy()
        .to_string();
    let service_provider = Data::new(ServiceProvider::new(connection_manager.clone()));
    let loaders = get_loaders(&connection_manager, service_provider.clone()).await;
    let auth = Data::new(AuthData {
        session_store: Arc::new(RwLock::new(SessionStore::new())),
        cookie_suffix: "test".to_string(),
        no_ssl: true,
        debug_no_access_control: false,
    });
    let schema = Data::new(GraphqlSchema::new(
        GraphSchemaData {
            connection_manager: Data::new(connection_manager.clone()),
            loader_registry: Data::new(LoaderRegistry { loaders }),
            service_provider,
            auth: auth.clone(),
            settings: Data::new(settings.clone()),
            validated_plugins: Data::new(Mutex::new(
                ValidatedPluginBucket::new(&settings.server.base_dir).unwrap(),
            )),
            subscription_broadcast: tokio::sync::broadcast::channel(1).0,
        },
        OperationalStatus::Operational,
    ));
    let app = init_service(App::new().configure(attach_graphql_schema(schema))).await;

    let print_as = async |user_id: &str| -> Value {
        let token = auth.session_store.write().unwrap().create(user_id);
        let request = TestRequest::post()
            .uri("/graphql")
            .insert_header(("cookie", format!("session_test={token}")))
            .set_json(json!({
                "query": GENERATE_REPORT,
                "variables": {
                    "storeId": mock_store_a().id,
                    "reportId": report_id,
                    "dataId": TENDER,
                },
            }))
            .to_request();
        let response: Value = call_and_read_body_json(&app, request).await;
        assert!(response.get("errors").is_none(), "{response:#}");
        response["data"]["generateReport"].clone()
    };

    // With "view tenders" alone, the report's quotes are refused and nothing is printed. The
    // refusal is the typed permission error, naming the missing permission, so the front end
    // shows it as a permission message rather than a failed report.
    let refused = print_as(VIEWER).await;
    assert_eq!(refused["__typename"], "PrintReportError", "{refused:#}");
    assert_eq!(
        refused["error"]["__typename"], "NoPermissionForReportData",
        "{refused:#}"
    );
    let errors = refused["error"]["errors"].as_array().unwrap();
    assert_eq!(errors.len(), 1, "{refused:#}");
    assert_eq!(errors[0]["message"], "Forbidden", "{refused:#}");
    assert_eq!(errors[0]["path"], json!(["tenderQuotes"]), "{refused:#}");
    let details = errors[0]["extensions"]["details"].as_str().unwrap();
    assert!(
        details.contains("HasPermission(TenderQuoteQuery)"),
        "{refused:#}"
    );

    // With "view suppliers' quotes" too, the report is printed
    let printed = print_as(QUOTE_VIEWER).await;
    assert_eq!(printed["__typename"], "PrintReportNode", "{printed:#}");
    assert!(
        !printed["fileId"].as_str().unwrap().is_empty(),
        "{printed:#}"
    );
}
