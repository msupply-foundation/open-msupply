//! The REST routes that take a record from the caller, called by a user working in store A
//! with store B's records: each case in the table must be refused. The GraphQL API's table is
//! `server/graphql/tests/cross_store.rs`.
use std::sync::{Arc, RwLock};

use actix_web::{
    App,
    http::{StatusCode, header::CONTENT_TYPE},
    test::{self, TestRequest},
    web::Data,
};
use repository::{
    EqualFilter, KeyType, KeyValueStoreRepository, PermissionType, StoreRow, StoreRowRepository,
    SyncFileReferenceFilter, SyncFileReferenceRepository, UserPermissionRow,
    UserPermissionRowRepository,
    mock::{
        MockDataInserts, mock_cross_store_data, mock_outbound_shipment_a, mock_purchase_order_d,
        mock_sensor_1, mock_sensor_in_another_store, mock_stocktake_b, mock_store_a, mock_store_b,
        mock_store_b_asset, mock_store_b_response_requisition, mock_temperature_breach_2,
        mock_temperature_log_3a, mock_user_account_a, mock_user_account_b,
    },
    test_db::setup_all_with_data,
};
use serde_json::{Value, json};
use service::{
    auth_data::AuthData,
    service_provider::ServiceProvider,
    session_store::SessionStore,
    sync::{test_util_set_is_central_server, test_util_set_is_initialised},
};

use crate::{
    cold_chain::config_cold_chain, static_files::config_static_files,
    upload_fridge_tag::config_upload_fridge_tag,
};

/// Store B's records that have files, as (table in the `/sync_files` URL, record id)
fn store_b_records_with_files() -> Vec<(&'static str, String)> {
    vec![
        ("purchase_order", mock_purchase_order_d().id),
        ("requisition", mock_store_b_response_requisition().id),
        ("stocktake", mock_stocktake_b().id),
        ("invoice", mock_outbound_shipment_a().id),
        ("asset", mock_store_b_asset().id),
    ]
}

/// What each user may do in their own store: user A in store A, user B in store B
const PERMISSIONS: &[PermissionType] = &[
    PermissionType::StoreAccess,
    PermissionType::PurchaseOrderQuery,
    PermissionType::PurchaseOrderMutate,
    PermissionType::RequisitionQuery,
    PermissionType::RequisitionMutate,
    PermissionType::StocktakeQuery,
    PermissionType::StocktakeMutate,
    PermissionType::OutboundShipmentQuery,
    PermissionType::OutboundShipmentMutate,
    PermissionType::AssetQuery,
    PermissionType::AssetMutate,
    PermissionType::SensorMutate,
    PermissionType::ColdChainApi,
];

fn upload(uri: &str, cookie: &str, file_name: &str) -> TestRequest {
    let boundary = "test-boundary";
    let payload = format!(
        "--{boundary}\r\nContent-Disposition: form-data; name=\"files\"; filename=\"{file_name}\"\r\nContent-Type: text/plain\r\n\r\nfile\r\n--{boundary}--\r\n"
    );
    TestRequest::post()
        .uri(uri)
        .insert_header(("Cookie", cookie.to_string()))
        .insert_header((
            CONTENT_TYPE,
            format!("multipart/form-data; boundary={boundary}"),
        ))
        .set_payload(payload)
}

fn cold_chain_put(path: &str, token: &str, body: Value) -> TestRequest {
    TestRequest::put()
        .uri(&format!("/coldchain/v1/{path}"))
        .insert_header(("Cookie", format!("coldchain={token}")))
        .set_json(body)
}

fn temperature_log(id: &str, sensor_id: String, breach_id: Option<String>) -> Value {
    json!([{
        "id": id,
        "temperature": 5.0,
        "timestamp": 1_700_000_000,
        "sensorId": sensor_id,
        "temperatureBreachId": breach_id,
    }])
}

fn temperature_breach(id: &str, sensor_id: String) -> Value {
    json!([{
        "id": id,
        "sensorId": sensor_id,
        "startTimestamp": 1_700_000_000,
        "endTimestamp": 1_700_000_600,
        "thresholdDuration": 0,
        "thresholdMaximumTemperature": 8.0,
        "thresholdMinimumTemperature": 2.0,
        "type": "HOT_CONSECUTIVE",
    }])
}

#[actix_rt::test]
async fn store_b_records_are_refused_to_store_a() {
    let (_, connection, connection_manager, _) = setup_all_with_data(
        "cross_store_routes",
        MockDataInserts::all(),
        mock_cross_store_data(),
    )
    .await;
    // A remote site, where a store's records are only its own
    test_util_set_is_central_server(false);
    test_util_set_is_initialised(true);
    // Both stores on this site, which the cold chain API needs to sign user A in to store A
    KeyValueStoreRepository::new(&connection)
        .set_i32(KeyType::SettingsSyncSiteId, Some(mock_store_a().site_id))
        .unwrap();
    StoreRowRepository::new(&connection)
        .upsert_one(&StoreRow {
            site_id: mock_store_a().site_id,
            ..mock_store_b()
        })
        .unwrap();
    for (user_id, store_id) in [
        (mock_user_account_a().id, mock_store_a().id),
        (mock_user_account_b().id, mock_store_b().id),
    ] {
        for permission in PERMISSIONS {
            UserPermissionRowRepository::new(&connection)
                .upsert_one(&UserPermissionRow {
                    id: format!("cross_store_{user_id}_{permission:?}"),
                    user_id: user_id.clone(),
                    store_id: Some(store_id.clone()),
                    permission: permission.clone(),
                    context_id: None,
                })
                .unwrap();
        }
    }

    let base_dir = tempfile::tempdir().unwrap();
    let mut settings = service::settings::test_settings(
        repository::database_settings::DatabaseSettings {
            username: String::new(),
            password: String::new(),
            port: 0,
            host: String::new(),
            database_name: "test".to_string(),
            database_path: None,
            connection_pool_max_connections: None,
            connection_pool_min_idle: None,
            connection_pool_timeout_seconds: None,
            init_sql: None,
        },
        None,
    );
    settings.server.base_dir = base_dir.path().to_str().unwrap().to_string();
    let auth_data = AuthData {
        session_store: Arc::new(RwLock::new(SessionStore::new())),
        cookie_suffix: "8000".to_string(),
        no_ssl: true,
        debug_no_access_control: false,
    };
    let (token_a, token_b) = {
        let mut sessions = auth_data.session_store.write().unwrap();
        (
            sessions.create(&mock_user_account_a().id),
            sessions.create(&mock_user_account_b().id),
        )
    };
    let (cookie_a, cookie_b) = (
        format!("session_8000={token_a}"),
        format!("session_8000={token_b}"),
    );

    let app = test::init_service(
        App::new()
            .app_data(Data::new(ServiceProvider::new(connection_manager)))
            .app_data(Data::new(settings))
            .app_data(Data::new(auth_data))
            .configure(config_static_files)
            .configure(config_upload_fridge_tag)
            .configure(config_cold_chain),
    )
    .await;
    let files = |record_id: &str| -> Vec<String> {
        SyncFileReferenceRepository::new(&connection)
            .query_by_filter(
                SyncFileReferenceFilter::new()
                    .record_id(EqualFilter::equal_to(record_id.to_string()))
                    .is_deleted(false),
            )
            .unwrap()
            .into_iter()
            .map(|file| file.sync_file_reference_row.id)
            .collect()
    };

    // User B attaches a file to each of store B's records, so user A has one to name
    let mut cases: Vec<(String, TestRequest, StatusCode)> = Vec::new();
    for (table, record_id) in store_b_records_with_files() {
        let uri = format!("/sync_files/{table}/{record_id}");
        let response =
            test::call_service(&app, upload(&uri, &cookie_b, "b.txt").to_request()).await;
        assert_eq!(response.status(), StatusCode::OK, "user B uploads to {uri}");
        let file_id = files(&record_id).pop().unwrap();
        let file_uri = format!("{uri}/{file_id}");

        cases.extend([
            (
                format!("POST {uri}"),
                upload(&uri, &cookie_a, "a.txt"),
                StatusCode::FORBIDDEN,
            ),
            (
                format!("GET {file_uri}"),
                TestRequest::get()
                    .uri(&file_uri)
                    .insert_header(("Cookie", cookie_a.clone())),
                StatusCode::FORBIDDEN,
            ),
            (
                format!("DELETE {file_uri}"),
                TestRequest::delete()
                    .uri(&file_uri)
                    .insert_header(("Cookie", cookie_a.clone())),
                StatusCode::FORBIDDEN,
            ),
        ]);
    }

    let store_b = mock_store_b().id;
    let b_sensor = mock_sensor_in_another_store().id;
    let b_breach = mock_temperature_breach_2().id;
    let b_log = mock_temperature_log_3a().id;
    cases.extend([
        (
            format!("POST /fridge-tag?store-id={store_b}"),
            upload(
                &format!("/fridge-tag?store-id={store_b}"),
                &cookie_a,
                "tag.txt",
            ),
            StatusCode::FORBIDDEN,
        ),
        (
            "PUT temperature-log naming store B's sensor".to_string(),
            cold_chain_put(
                "temperature-log",
                &token_a,
                temperature_log("new_log", b_sensor.clone(), None),
            ),
            StatusCode::BAD_REQUEST,
        ),
        (
            "PUT temperature-log naming store B's breach".to_string(),
            cold_chain_put(
                "temperature-log",
                &token_a,
                temperature_log("new_log", mock_sensor_1().id, Some(b_breach.clone())),
            ),
            StatusCode::BAD_REQUEST,
        ),
        (
            "PUT temperature-log with store B's log's id".to_string(),
            cold_chain_put(
                "temperature-log",
                &token_a,
                temperature_log(&b_log, mock_sensor_1().id, None),
            ),
            StatusCode::BAD_REQUEST,
        ),
        (
            "PUT temperature-breach naming store B's sensor".to_string(),
            cold_chain_put(
                "temperature-breach",
                &token_a,
                temperature_breach("new_breach", b_sensor.clone()),
            ),
            StatusCode::BAD_REQUEST,
        ),
        (
            "PUT temperature-breach with store B's breach's id".to_string(),
            cold_chain_put(
                "temperature-breach",
                &token_a,
                temperature_breach(&b_breach, mock_sensor_1().id),
            ),
            StatusCode::BAD_REQUEST,
        ),
    ]);

    let mut failures = Vec::new();
    for (name, request, expected) in cases {
        let status = test::call_service(&app, request.to_request())
            .await
            .status();
        if status != expected {
            failures.push(format!("    {name}: {status}, expected {expected}"));
        }
    }
    assert!(
        failures.is_empty(),
        "Store A reached store B's record:\n{}",
        failures.join("\n")
    );

    // Store B's files are all still there
    for (table, record_id) in store_b_records_with_files() {
        assert_eq!(files(&record_id).len(), 1, "{table} {record_id}");
    }
    // and the cold chain API saved nothing
    let temperature_logs = repository::TemperatureLogRowRepository::new(&connection);
    assert!(
        temperature_logs
            .find_one_by_id("new_log")
            .unwrap()
            .is_none()
    );
}
