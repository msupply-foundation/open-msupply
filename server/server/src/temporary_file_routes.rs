//! Files the server makes through GraphQL, downloaded from `/files` as the front end does: the
//! server's own schema with access control on, and signed-in session cookies. Two users with the
//! same permissions, so the only difference between them is who asked for the file.

use std::sync::{Arc, Mutex, RwLock};

use actix_web::{
    App,
    http::StatusCode,
    test::{TestRequest, call_and_read_body_json, call_service, init_service, read_body},
    web::Data,
};
use chrono::{Timelike, Utc};
use graphql::{GraphSchemaData, GraphqlSchema, OperationalStatus, attach_graphql_schema};
use graphql_core::loader::{LoaderRegistry, get_loaders};
use repository::{
    PermissionType, ReportFilter, ReportRepository, StringFilter, TenderRow, TenderRowRepository,
    TenderSourcingType, TenderStatus, UserAccountRow, UserPermissionRow,
    mock::{MockData, MockDataInserts, mock_store_a, mock_user_account_a},
    test_db::setup_all_with_data,
};
use serde_json::{Value, json};
use service::{
    auth_data::AuthData, plugin::validation::ValidatedPluginBucket,
    service_provider::ServiceProvider, session_store::SessionStore,
    standard_reports::StandardReports, sync::CentralServerConfig,
};

use crate::{
    static_files::config_static_files,
    upload::{config_upload, get_default_directory},
};

const OWNER: &str = "temporary_files_owner";
const OTHER: &str = "temporary_files_other";
const TENDER: &str = "temporary_files_tender";

fn user(id: &str) -> UserAccountRow {
    UserAccountRow {
        id: id.to_string(),
        username: id.to_string(),
        ..Default::default()
    }
}

/// Enough to print a tender report, convert a CSV, and export and import central data
fn grants(user_id: &str) -> Vec<UserPermissionRow> {
    use PermissionType::*;
    [
        StoreAccess,
        Report,
        TenderQuery,
        TenderQuoteQuery,
        EditCentralData,
    ]
    .into_iter()
    .map(|permission| UserPermissionRow {
        id: format!("{user_id}_{permission:?}"),
        user_id: user_id.to_string(),
        store_id: Some(mock_store_a().id),
        permission,
        context_id: None,
    })
    .collect()
}

// covers: OMS-REG-RPT-09.21, OMS-REG-CDIO-01.225

#[test]
fn a_file_made_through_graphql_downloads_only_for_the_user_who_asked_for_it() {
    // The server's whole schema, unoptimised, runs deeper than a test thread's default stack
    std::thread::Builder::new()
        .stack_size(64 * 1024 * 1024)
        .spawn(|| actix_rt::System::new().block_on(files_download_only_for_who_asked()))
        .unwrap()
        .join()
        .unwrap();
}

async fn files_download_only_for_who_asked() {
    let (_, connection, connection_manager, database_settings) = setup_all_with_data(
        "temporary_files_download_only_for_who_asked",
        MockDataInserts::all(),
        MockData {
            user_accounts: vec![user(OWNER), user(OTHER)],
            user_permissions: [grants(OWNER), grants(OTHER)].concat(),
            ..Default::default()
        },
    )
    .await;
    CentralServerConfig::set_standalone_central();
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
    let report_id = ReportRepository::new(&connection)
        .query_by_filter(
            ReportFilter::new().code(StringFilter::equal_to("tender-lines-with-supplier-quote")),
        )
        .unwrap()
        .pop()
        .unwrap()
        .report_row
        .id;

    let base_dir = tempfile::tempdir().unwrap();
    let mut settings = service::settings::test_settings(database_settings, None);
    settings.server.base_dir = base_dir.path().to_string_lossy().to_string();
    let settings = Data::new(settings);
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
            service_provider: service_provider.clone(),
            auth: auth.clone(),
            settings: settings.clone(),
            validated_plugins: Data::new(Mutex::new(
                ValidatedPluginBucket::new(&settings.server.base_dir).unwrap(),
            )),
            subscription_broadcast: tokio::sync::broadcast::channel(1).0,
        },
        OperationalStatus::Operational,
    ));
    let app = init_service(
        App::new()
            .app_data(service_provider)
            .app_data(settings.clone())
            .app_data(auth.clone())
            .app_data(get_default_directory(&settings))
            .configure(attach_graphql_schema(schema))
            .configure(config_static_files)
            .configure(config_upload),
    )
    .await;

    let cookie = |user_id: &str| {
        let token = auth.session_store.write().unwrap().create(user_id);
        format!("session_test={token}")
    };
    let (owner, other) = (cookie(OWNER), cookie(OTHER));

    let graphql = async |cookie: &str, query: &str, variables: Value| -> Value {
        let request = TestRequest::post()
            .uri("/graphql")
            .insert_header(("cookie", cookie.to_string()))
            .set_json(json!({ "query": query, "variables": variables }))
            .to_request();
        let response: Value = call_and_read_body_json(&app, request).await;
        assert!(response.get("errors").is_none(), "{response:#}");
        response["data"].clone()
    };
    let download = async |cookie: &str, file_id: &str| {
        let request = TestRequest::get()
            .uri(&format!("/files?id={file_id}"))
            .insert_header(("cookie", cookie.to_string()))
            .to_request();
        call_service(&app, request).await
    };
    // The owner gets the file; the other user gets 404, as if it didn't exist
    let downloads_only_for_owner = async |made: &Value| -> Vec<u8> {
        let file_id = made["fileId"]
            .as_str()
            .unwrap_or_else(|| panic!("{made:#}"));
        assert_eq!(
            download(&other, file_id).await.status(),
            StatusCode::NOT_FOUND
        );
        let response = download(&owner, file_id).await;
        assert_eq!(response.status(), StatusCode::OK, "{made:#}");
        read_body(response).await.to_vec()
    };
    let store_id = mock_store_a().id;

    // A printed report
    let printed = graphql(
        &owner,
        "query($storeId: String!, $reportId: String!, $dataId: String) {
            generateReport(storeId: $storeId, reportId: $reportId, dataId: $dataId, format: HTML) {
                ... on PrintReportNode { fileId }
            }
        }",
        json!({ "storeId": store_id, "reportId": report_id, "dataId": TENDER }),
    )
    .await;
    downloads_only_for_owner(&printed["generateReport"]).await;

    // A list exported to a workbook
    let converted = graphql(
        &owner,
        "query($storeId: String!) {
            csvToExcel(storeId: $storeId, csvData: \"Code\\n030063\", filename: \"items\") {
                ... on PrintReportNode { fileId }
            }
        }",
        json!({ "storeId": store_id }),
    )
    .await;
    downloads_only_for_owner(&converted["csvToExcel"]).await;

    // A central data export
    let exported = graphql(
        &owner,
        "mutation {
            centralServer {
                centralData {
                    export(tables: [{ table: UNIT }]) { ... on CentralDataExportNode { fileId } }
                }
            }
        }",
        json!({}),
    )
    .await;
    let workbook =
        downloads_only_for_owner(&exported["centralServer"]["centralData"]["export"]).await;

    // The owner uploads it again. To the other user that upload has expired, so they can't
    // turn it into an errors file; the owner's errors file downloads only for the owner.
    let boundary = "test-boundary";
    let mut body = format!(
        "--{boundary}\r\nContent-Disposition: form-data; name=\"files\"; filename=\"units.xlsx\"\r\nContent-Type: application/octet-stream\r\n\r\n"
    )
    .into_bytes();
    body.extend(workbook);
    body.extend(format!("\r\n--{boundary}--\r\n").into_bytes());
    let request = TestRequest::post()
        .uri("/upload")
        .insert_header(("cookie", owner.clone()))
        .insert_header((
            "content-type",
            format!("multipart/form-data; boundary={boundary}"),
        ))
        .set_payload(body)
        .to_request();
    let uploaded: Value = call_and_read_body_json(&app, request).await;
    let upload_id = uploaded["file-id"].as_str().unwrap();

    let errors_file = "mutation($fileId: String!) {
        centralServer {
            centralData {
                errorsFile(fileId: $fileId) {
                    __typename
                    ... on CentralDataExportNode { fileId }
                    ... on CentralDataImportError { error { __typename } }
                }
            }
        }
    }";
    let refused = graphql(&other, errors_file, json!({ "fileId": upload_id })).await;
    let refused = &refused["centralServer"]["centralData"]["errorsFile"];
    assert_eq!(
        refused["error"]["__typename"], "CentralDataUploadExpired",
        "{refused:#}"
    );
    let made = graphql(&owner, errors_file, json!({ "fileId": upload_id })).await;
    downloads_only_for_owner(&made["centralServer"]["centralData"]["errorsFile"]).await;
}
