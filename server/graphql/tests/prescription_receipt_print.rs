//! Printing the Dispensing Receipt through `generateReport`, as the front end does: the form's
//! own GraphQL query run back through the server's schema for a dispensing record in the
//! database. The service's tests (`report/prescription_receipt_tests.rs`) feed the template
//! hand-written data; this one checks the query fetches what the template reads.

use std::sync::{Arc, Mutex, RwLock};

use actix_web::{
    App,
    test::{TestRequest, call_and_read_body_json, init_service},
    web::Data,
};
use chrono::NaiveDate;
use graphql::{GraphSchemaData, GraphqlSchema, OperationalStatus, attach_graphql_schema};
use graphql_core::loader::{LoaderRegistry, get_loaders};
use repository::{
    InvoiceLineRow, InvoiceLineType, InvoiceRow, InvoiceStatus, InvoiceType, PermissionType,
    ReportFilter, ReportRepository, StringFilter, UserAccountRow, UserPermissionRow,
    mock::{
        MockData, MockDataInserts, mock_item_a, mock_item_service_item, mock_patient, mock_store_a,
    },
    test_db::setup_all_with_data,
};
use serde_json::{Value, json};
use service::{
    auth_data::AuthData,
    plugin::validation::ValidatedPluginBucket,
    service_provider::ServiceProvider,
    session_store::SessionStore,
    standard_reports::StandardReports,
    static_files::{StaticFileCategory, StaticFileService},
};

const RECEIPT: &str = "prescription-receipt";
const VISIT: &str = "prescription_receipt_print_visit";
const DISPENSER: &str = "prescription_receipt_dispenser";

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

/// A dispensed visit: two packs of ten of a medicine at 500 a pack, and a 10,000 visit fee,
/// which as a service line has no pack size, number of packs or price
fn visit() -> (InvoiceRow, Vec<InvoiceLineRow>) {
    let invoice = InvoiceRow {
        id: VISIT.to_string(),
        name_id: mock_patient().id,
        store_id: mock_store_a().id,
        invoice_number: 12,
        r#type: InvoiceType::Prescription,
        status: InvoiceStatus::Picked,
        created_datetime: NaiveDate::from_ymd_opt(2026, 12, 1)
            .unwrap()
            .and_hms_opt(9, 0, 0)
            .unwrap(),
        ..Default::default()
    };
    let medicine = InvoiceLineRow {
        id: format!("{VISIT}_medicine"),
        invoice_id: VISIT.to_string(),
        item_id: mock_item_a().id,
        item_name: "Paracetamol 500mg".to_string(),
        item_code: mock_item_a().code,
        r#type: InvoiceLineType::StockOut,
        pack_size: 10.0,
        number_of_packs: 2.0,
        sell_price_per_pack: 500.0,
        total_before_tax: 1000.0,
        total_after_tax: 1000.0,
        ..Default::default()
    };
    let fee = InvoiceLineRow {
        id: format!("{VISIT}_fee"),
        invoice_id: VISIT.to_string(),
        item_id: mock_item_service_item().id,
        item_name: "Outpatient fee".to_string(),
        item_code: mock_item_service_item().code,
        r#type: InvoiceLineType::Service,
        total_before_tax: 10000.0,
        total_after_tax: 10000.0,
        ..Default::default()
    };
    (invoice, vec![fee, medicine])
}

/// The text of each cell of each row of the receipt's table
fn rows(html: &str) -> Vec<Vec<String>> {
    let document = scraper::Html::parse_document(html);
    let rows = scraper::Selector::parse(".container table tr").unwrap();
    let cells = scraper::Selector::parse("td").unwrap();
    document
        .select(&rows)
        .map(|row| {
            row.select(&cells)
                .map(|cell| {
                    cell.text()
                        .collect::<String>()
                        .split_whitespace()
                        .collect::<Vec<_>>()
                        .join(" ")
                })
                .collect()
        })
        .collect()
}

#[test]
fn prescription_receipt_query_fetches_what_the_receipt_prints() {
    // covers: OMS-REG-DIS-12.431
    // The server's whole schema, unoptimised, runs deeper than a test thread's default stack
    std::thread::Builder::new()
        .stack_size(64 * 1024 * 1024)
        .spawn(|| actix_rt::System::new().block_on(prints_the_visit_fee_with_only_its_amount()))
        .unwrap()
        .join()
        .unwrap();
}

async fn prints_the_visit_fee_with_only_its_amount() {
    use PermissionType::*;
    let (invoice, lines) = visit();
    let (_, connection, connection_manager, database_settings) = setup_all_with_data(
        "prescription_receipt_print",
        MockDataInserts::all(),
        MockData {
            user_accounts: vec![UserAccountRow {
                id: DISPENSER.to_string(),
                username: DISPENSER.to_string(),
                ..Default::default()
            }],
            // The receipt reads `invoice` without a type, which asks for every invoice view
            // permission
            user_permissions: [
                StoreAccess,
                Report,
                PrescriptionQuery,
                OutboundShipmentQuery,
                InboundShipmentQuery,
                InboundShipmentExternalQuery,
                SupplierReturnQuery,
                CustomerReturnQuery,
            ]
            .into_iter()
            .map(|permission| UserPermissionRow {
                id: format!("{DISPENSER}_{permission:?}"),
                user_id: DISPENSER.to_string(),
                store_id: Some(mock_store_a().id),
                permission,
                context_id: None,
            })
            .collect(),
            invoices: vec![invoice],
            invoice_lines: lines,
            ..Default::default()
        },
    )
    .await;
    StandardReports::load_reports(&connection, true).unwrap();
    let mut reports = ReportRepository::new(&connection)
        .query_by_filter(ReportFilter::new().code(StringFilter::equal_to(RECEIPT)))
        .unwrap();
    assert_eq!(reports.len(), 1, "one receipt is installed");
    let report_id = reports.pop().unwrap().report_row.id;

    let mut settings = service::settings::test_settings(database_settings, None);
    settings.server.base_dir = std::env::temp_dir()
        .join("oms_prescription_receipt_print")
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

    let token = auth.session_store.write().unwrap().create(DISPENSER);
    let request = TestRequest::post()
        .uri("/graphql")
        .insert_header(("cookie", format!("session_test={token}")))
        .set_json(json!({
            "query": GENERATE_REPORT,
            "variables": {
                "storeId": mock_store_a().id,
                "reportId": report_id,
                "dataId": VISIT,
            },
        }))
        .to_request();
    let response: Value = call_and_read_body_json(&app, request).await;
    assert!(response.get("errors").is_none(), "{response:#}");
    let printed = &response["data"]["generateReport"];
    assert_eq!(printed["__typename"], "PrintReportNode", "{printed:#}");

    let path = StaticFileService::new(&settings.server.base_dir)
        .unwrap()
        .find_file(
            printed["fileId"].as_str().unwrap(),
            StaticFileCategory::Temporary(DISPENSER.to_string()),
        )
        .unwrap()
        .expect("the printed receipt is stored")
        .path;
    let html = std::fs::read_to_string(path).unwrap();

    // The fee is known for a service line by its type, and comes under the medicine with
    // blank price and quantity; the total is the record's own, which the lines add up to
    assert_eq!(
        rows(&html),
        vec![
            vec!["Item name", "Price", "Quantity", "Line total"],
            vec!["Paracetamol 500mg", "50", "20", "1000"],
            vec!["Outpatient fee", "", "", "10000"],
            vec!["", "", "Total", "11000"],
        ]
    );
}
