#[cfg(test)]
mod test_sync_v7_client_api {
    use actix_web::{App, HttpRequest, HttpServer, http::header::AUTHORIZATION, web};
    use assert_json_diff::assert_json_include;
    use repository::mock::MockData;
    use repository::{
        ChangelogCondition, ChangelogRepository, ChangelogRow, ChangelogTableName, CurrencyRow,
        CursorAndLimit, FilterBuilder, ItemRow, ItemWarningJoinRow, KeyType,
        KeyValueStoreRepository, NameRow, RowActionType, StockLineRow, StorageConnection, StoreRow,
        SyncBufferRepository, UnitRow, Upsert, WarningRow, migrations::Version,
        mock::MockDataInserts,
    };
    use repository::{
        KeyValueStoreRow, SyncAction, SyncBufferRow, SyncLogV7Condition, SyncLogV7Repository,
        syncv7::SyncError,
    };
    use serde_json::json;
    use std::collections::VecDeque;
    use tokio::sync::Mutex;

    use crate::cursor_controller::CursorType;
    use crate::sync::settings::{BatchSize, SyncSettings};
    use crate::sync_v7::api::{APP_NAME_HEADER, APP_VERSION_HEADER, HARDWARE_ID_HEADER};
    use crate::sync_v7::sync::sync_v7;
    use crate::sync_v7::sync_request::{SyncRequest, SyncRequestStep};
    use crate::test_helpers::{ServiceTestContext, setup_all_with_data_and_service_provider};

    // ---- Test data: expected rows after integration ----

    fn unit() -> UnitRow {
        UnitRow {
            id: "unit_test_1".to_string(),
            name: "Each".to_string(),
            description: None,
            index: 1,
            is_active: true,
        }
    }

    fn currency() -> CurrencyRow {
        CurrencyRow {
            id: "currency_test_1".to_string(),
            rate: 1.0,
            code: "USD".to_string(),
            is_home_currency: true,
            date_updated: None,
            is_active: true,
        }
    }

    fn name() -> NameRow {
        NameRow {
            id: "name_test_1".to_string(),
            name: "Test Name".to_string(),
            code: "test_name".to_string(),
            ..Default::default()
        }
    }

    fn item() -> ItemRow {
        ItemRow {
            id: "item_test_1".to_string(),
            name: "Test Item".to_string(),
            code: "test_item".to_string(),
            ..Default::default()
        }
    }

    fn store() -> StoreRow {
        StoreRow {
            id: "store_test_1".to_string(),
            name_id: "name_test_1".to_string(),
            code: "test_store".to_string(),
            site_id: 1,
            ..Default::default()
        }
    }

    fn stock_line() -> StockLineRow {
        StockLineRow {
            id: "stock_line_test_1".to_string(),
            item_id: "item_test_1".to_string(),
            store_id: "store_test_1".to_string(),
            pack_size: 1.0,
            available_number_of_packs: 100.0,
            total_number_of_packs: 100.0,
            ..Default::default()
        }
    }

    fn test_records() -> Vec<Box<dyn Upsert>> {
        vec![
            Box::new(unit()),
            Box::new(currency()),
            Box::new(name()),
            Box::new(item()),
            Box::new(store()),
            Box::new(stock_line()),
        ]
    }

    fn fk_order_test_records() -> Vec<Box<dyn Upsert>> {
        vec![Box::new(unit()), Box::new(name()), Box::new(store())]
    }

    // ---- Mock pull responses ----

    fn pull_response_in_fk_order() -> serde_json::Value {
        json!({
            "Ok": {
                "siteId": 1,
                "maxCursor": 6,
                "lastCursorInBatch": 6,
                "remaining": 0,
                "records": [
                    { "cursor": 1, "recordId": "unit_test_1",       "tableName": "Unit",       "action": "Upsert", "data": unit(),       "storeId": null,            "transferStoreId": null, "patientId": null },
                    { "cursor": 2, "recordId": "currency_test_1",   "tableName": "Currency",   "action": "Upsert", "data": currency(),   "storeId": null,            "transferStoreId": null, "patientId": null },
                    { "cursor": 3, "recordId": "name_test_1",       "tableName": "Name",       "action": "Upsert", "data": name(),       "storeId": null,            "transferStoreId": null, "patientId": null },
                    { "cursor": 4, "recordId": "item_test_1",       "tableName": "Item",       "action": "Upsert", "data": item(),       "storeId": null,            "transferStoreId": null, "patientId": null },
                    { "cursor": 5, "recordId": "store_test_1",      "tableName": "Store",      "action": "Upsert", "data": store(),      "storeId": null,            "transferStoreId": null, "patientId": null },
                    { "cursor": 6, "recordId": "stock_line_test_1", "tableName": "StockLine",  "action": "Upsert", "data": stock_line(), "storeId": "store_test_1",  "transferStoreId": null, "patientId": null },
                ]
            }
        })
    }

    /// Children before parents. Store has an FK to Name (via name_link);
    /// integration must reorder or it hits a DB-level FK violation.
    fn pull_response_reversed() -> serde_json::Value {
        json!({
            "Ok": {
                "siteId": 1,
                "maxCursor": 3,
                "lastCursorInBatch": 3,
                "remaining": 0,
                "records": [
                    { "cursor": 1, "recordId": "store_test_1", "tableName": "Store", "action": "Upsert", "data": store(), "storeId": null, "transferStoreId": null, "patientId": null },
                    { "cursor": 2, "recordId": "name_test_1",  "tableName": "Name",  "action": "Upsert", "data": name(),  "storeId": null, "transferStoreId": null, "patientId": null },
                    { "cursor": 3, "recordId": "unit_test_1",  "tableName": "Unit",  "action": "Upsert", "data": unit(),  "storeId": null, "transferStoreId": null, "patientId": null },
                ]
            }
        })
    }

    // ---- Mock server handlers ----

    fn assert_auth_headers(req: &HttpRequest) {
        let headers = req.headers();
        assert_eq!(
            headers.get(AUTHORIZATION).and_then(|v| v.to_str().ok()),
            Some("Bearer test_token"),
        );
        assert_eq!(
            headers
                .get(APP_VERSION_HEADER)
                .and_then(|v| v.to_str().ok()),
            Some(Version::from_package_json().to_string().as_str()),
        );
        // The remote reports its app name on every request, like its version (#11784).
        assert_eq!(
            headers.get(APP_NAME_HEADER).and_then(|v| v.to_str().ok()),
            Some(crate::sync::api::APP_NAME),
        );
        assert!(headers.get(HARDWARE_ID_HEADER).is_some());
    }

    #[derive(Clone, Copy)]
    struct CentralStatus {
        is_multi_device: bool,
        is_sync_api_paused: bool,
    }

    async fn site_status(
        status: web::Data<CentralStatus>,
        req: HttpRequest,
    ) -> actix_web::HttpResponse {
        assert_auth_headers(&req);
        actix_web::HttpResponse::Ok().json(json!({
            "Ok": {
                "siteId": 1,
                "centralSiteId": 1,
                "isMultiDeviceSite": status.is_multi_device,
                "isSyncApiPaused": status.is_sync_api_paused,
            }
        }))
    }

    async fn push(
        captured: web::Data<Mutex<Vec<serde_json::Value>>>,
        req: HttpRequest,
        body: web::Json<serde_json::Value>,
    ) -> actix_web::HttpResponse {
        assert_auth_headers(&req);
        let input = body.into_inner();
        captured.lock().await.push(json!(input));
        actix_web::HttpResponse::Ok().json(json!({ "Ok": 0 }))
    }

    /// Serves the configured pull responses one per request, in order — so a
    /// test can model a batched pull. Falls back to an empty batch when the
    /// queue runs dry.
    async fn pull(
        data: web::Data<Mutex<VecDeque<serde_json::Value>>>,
        req: HttpRequest,
        _body: web::Json<serde_json::Value>,
    ) -> actix_web::HttpResponse {
        assert_auth_headers(&req);
        match data.lock().await.pop_front() {
            Some(value) => actix_web::HttpResponse::Ok().json(value),
            None => actix_web::HttpResponse::Ok().json(json!({
                "Ok": { "siteId": 1, "maxCursor": 0, "lastCursorInBatch": 0, "remaining": 0, "records": [] }
            })),
        }
    }

    // ---- Shared test setup ----

    #[derive(Default)]
    struct Test {
        db_name: &'static str,
        /// One response per pull request, served in order (empty batch once drained).
        pull_responses: Vec<serde_json::Value>,
        mock_data: Option<MockData>,
        batch_size: BatchSize,
        is_initialising: bool,
        is_multi_device: bool,
        is_sync_api_paused: bool,
        /// None expects the sync to succeed
        expected_error: Option<SyncError>,
    }

    /// Runs sync_v7 against a mock central with the given pull responses.
    /// Returns the connection for per-test assertions.
    async fn run_sync_v7_test(
        Test {
            db_name,
            pull_responses,
            mock_data,
            batch_size,
            is_initialising,
            is_multi_device,
            is_sync_api_paused,
            expected_error,
        }: Test,
    ) -> (
        StorageConnection,
        serde_json::Value, /* push response */
    ) {
        let mock_data = MockData {
            key_value_store_rows: vec![
                KeyValueStoreRow {
                    id: KeyType::SettingsSyncSiteId,
                    value_int: Some(1),
                    ..Default::default()
                },
                KeyValueStoreRow {
                    // Mock pull responses are stamped with `siteId: 1`; the
                    // integrate step filters sync_buffer rows by this site id.
                    id: KeyType::SettingsSyncCentralServerSiteId,
                    value_int: Some(1),
                    ..Default::default()
                },
                KeyValueStoreRow {
                    id: KeyType::SettingsSyncV7Token,
                    value_string: Some("test_token".to_string()),
                    ..Default::default()
                },
                // After initialisation cursor gets advanced and is persisted
                // across tests due to key value cache (its only disabled in repository tests)
                // Hence we reset the cursors back
                KeyValueStoreRow {
                    id: KeyType::SyncPushCursorV7,
                    value_int: Some(0),
                    ..Default::default()
                },
                KeyValueStoreRow {
                    id: KeyType::SyncPullCursorV7,
                    value_int: Some(0),
                    ..Default::default()
                },
            ],
            ..mock_data.unwrap_or_default()
        };

        let ServiceTestContext {
            service_provider,
            connection,
            ..
        } = setup_all_with_data_and_service_provider(db_name, MockDataInserts::none(), mock_data)
            .await;

        let pull_data = web::Data::new(Mutex::new(VecDeque::from(pull_responses)));
        let central_status = web::Data::new(CentralStatus {
            is_multi_device,
            is_sync_api_paused,
        });

        let captured_requests = web::Data::new(Mutex::new(Vec::<serde_json::Value>::new()));
        let server_captured_requests = captured_requests.clone();
        let server = HttpServer::new(move || {
            App::new()
                .app_data(server_captured_requests.clone())
                .app_data(pull_data.clone())
                .app_data(central_status.clone())
                .route("/central/sync_v7/site_status", web::post().to(site_status))
                .route("/central/sync_v7/push", web::post().to(push))
                .route("/central/sync_v7/pull", web::post().to(pull))
        })
        .bind("127.0.0.1:0")
        .unwrap();

        let addr = *server.addrs().first().unwrap();
        let server_handle = server.run();
        let handle = server_handle.handle();
        tokio::spawn(server_handle);

        let ctx = service_provider.basic_context().unwrap();
        let request = SyncRequest {
            push: (!is_initialising).then(|| SyncRequestStep {
                filter: ChangelogCondition::True(),
                cursor_type: CursorType::Standard(KeyType::SyncPushCursorV7),
            }),
            pull: Some(SyncRequestStep {
                filter: ChangelogCondition::True(),
                cursor_type: CursorType::Standard(KeyType::SyncPullCursorV7),
            }),
            reference_id: None,
            is_initialising,
        };
        let result = sync_v7(
            &service_provider,
            &ctx,
            SyncSettings {
                url: format!("http://{}/", addr),
                username: "test_user".to_string(),
                password_sha256: "test_pass".to_string(),
                interval_seconds: 0,
                batch_size,
                ..Default::default()
            },
            request,
        )
        .await;
        assert_eq!(result.err(), expected_error, "unexpected sync_v7 result");
        // Not graceful: every request has been answered by now, so there's nothing to drain,
        // and a graceful stop can hang forever. It stops the accept thread before the
        // workers; a worker that sees its connection channel close exits without replying,
        // and the stop message sent to it at that moment can be stranded in its channel,
        // so the stop waits on a reply that never comes (actix-server 2.6, tokio 1.50).
        handle.stop(false).await;
        let push_response = captured_requests.lock().await.clone();
        (connection, json!(push_response))
    }

    // ---- Test ----

    #[actix_rt::test]
    async fn test_sync_v7_api() {
        test_sync_v7_pull_and_integrate().await;
        test_sync_v7_integrates_records_out_of_fk_order().await;
        test_sync_v7_integrates_item_warnings().await;
        test_sync_v7_tolerates_unknown_table().await;
        test_sync_v7_delete_then_recreate_across_pull_batches().await;
        test_sync_v7_push().await;
        test_sync_v7_writes_multi_device_kvs().await;
        test_sync_v7_stops_before_push_when_central_paused().await;
    }

    /// Regression for issue #12610: a stale Delete arriving in an earlier pull
    /// batch than the record's re-create Upsert (as an unfixed central sends
    /// when the pair straddles a batch boundary) must not wipe the record —
    /// the latest-wins pre-pass supersedes the delete before integration.
    async fn test_sync_v7_delete_then_recreate_across_pull_batches() {
        let batch_1 = json!({
            "Ok": {
                "siteId": 1,
                "maxCursor": 3,
                "lastCursorInBatch": 2,
                "remaining": 1,
                "records": [
                    { "cursor": 1, "recordId": "unit_test_1",     "tableName": "Unit",     "action": "Delete", "data": null,       "storeId": null, "transferStoreId": null, "patientId": null },
                    { "cursor": 2, "recordId": "currency_test_1", "tableName": "Currency", "action": "Upsert", "data": currency(), "storeId": null, "transferStoreId": null, "patientId": null },
                ]
            }
        });
        let batch_2 = json!({
            "Ok": {
                "siteId": 1,
                "maxCursor": 3,
                "lastCursorInBatch": 3,
                "remaining": 0,
                "records": [
                    { "cursor": 3, "recordId": "unit_test_1", "tableName": "Unit", "action": "Upsert", "data": unit(), "storeId": null, "transferStoreId": null, "patientId": null },
                ]
            }
        });

        let (connection, _) = run_sync_v7_test(Test {
            db_name: "test_sync_v7_delete_then_recreate_across_pull_batches",
            pull_responses: vec![batch_1, batch_2],
            // Batch size 2 makes the first response a full batch, so the pull
            // loop requests the second one.
            batch_size: BatchSize {
                remote_pull: 2,
                ..Default::default()
            },
            is_initialising: true,
            ..Default::default()
        })
        .await;

        // The re-created record survives (pre-fix, the delete phase ran last
        // and removed it).
        unit().assert_upserted(&connection);
        currency().assert_upserted(&connection);

        let buffers = SyncBufferRepository::new(&connection).get_all().unwrap();
        assert_eq!(buffers.len(), 3);
        let stale_delete = buffers
            .iter()
            .find(|b| b.record_id == "unit_test_1" && b.action == SyncAction::Delete)
            .expect("stale delete should be in the sync buffer");
        assert!(
            stale_delete
                .integration_error
                .as_deref()
                .unwrap_or_default()
                .contains("Superseded"),
            "stale delete should be marked superseded, got {:?}",
            stale_delete.integration_error
        );
        let recreate = buffers
            .iter()
            .find(|b| b.record_id == "unit_test_1" && b.action == SyncAction::Upsert)
            .expect("re-create upsert should be in the sync buffer");
        assert_eq!(recreate.integration_error, None);
        assert!(recreate.integration_datetime.is_some());

        // Pull cursor advanced through both batches.
        let cursor = KeyValueStoreRepository::new(&connection)
            .get_i32(KeyType::SyncPullCursorV7)
            .unwrap();
        assert_eq!(cursor, Some(3));
    }

    /// Regression for issue #12361: a newer central pushing a table this remote has never
    /// heard of must not fail the whole pull. The unknown record deserializes to
    /// `ChangelogTableName::Other(..)`, lands in the sync buffer under its real name, and is
    /// left unintegrated; the known record alongside it still integrates.
    async fn test_sync_v7_tolerates_unknown_table() {
        let pull_response = json!({
            "Ok": {
                "siteId": 1,
                "maxCursor": 2,
                "lastCursorInBatch": 2,
                "remaining": 0,
                "records": [
                    // A table added on a newer central but unknown to this site.
                    { "cursor": 1, "recordId": "future_table_1", "tableName": "TableFromTheFuture", "action": "Upsert", "data": json!({ "id": "future_table_1" }), "storeId": null, "transferStoreId": null, "patientId": null },
                    // A known table in the same batch must still integrate.
                    { "cursor": 2, "recordId": "unit_test_1",    "tableName": "Unit",        "action": "Upsert", "data": unit(),                          "storeId": null, "transferStoreId": null, "patientId": null },
                ]
            }
        });

        let (connection, _) = run_sync_v7_test(Test {
            db_name: "test_sync_v7_tolerates_unknown_table",
            pull_responses: vec![pull_response],
            is_initialising: true,
            ..Default::default()
        })
        .await;

        // Known record integrated normally.
        unit().assert_upserted(&connection);

        let buffers = SyncBufferRepository::new(&connection).get_all().unwrap();
        assert_eq!(buffers.len(), 2);

        // Unknown record is buffered under its table name *normalized to the DB casing*
        // (`db_case = snake_case` on ChangelogTableName) and never integrated — it isn't
        // in INTEGRATION_ORDER. Because the buffered name matches the strum form the
        // per-table pending query selects by, the row integrates naturally once an
        // upgrade makes the table known.
        let unknown = buffers
            .iter()
            .find(|b| b.record_id == "future_table_1")
            .expect("unknown record should be in the sync buffer");
        assert_eq!(unknown.table_name, "table_from_the_future");
        assert!(
            unknown.integration_datetime.is_none(),
            "unknown table should be left unintegrated, not errored or integrated"
        );

        // The known record was integrated.
        let known = buffers
            .iter()
            .find(|b| b.record_id == "unit_test_1")
            .expect("known record should be in the sync buffer");
        assert_eq!(known.integration_error, None);
        assert!(known.integration_datetime.is_some());
    }

    async fn test_sync_v7_pull_and_integrate() {
        let (connection, _) = run_sync_v7_test(Test {
            db_name: "test_sync_v7_pull_and_integrate",
            pull_responses: vec![pull_response_in_fk_order()],
            is_initialising: true,
            ..Default::default()
        })
        .await;

        // Assert: all records were integrated into their tables
        for record in test_records() {
            record.assert_upserted(&connection);
        }

        // Assert: sync buffer rows
        let buffers = SyncBufferRepository::new(&connection).get_all().unwrap();
        assert_eq!(buffers.len(), 6);
        for buf in &buffers {
            assert!(buf.integration_datetime.is_some());
        }
        assert_eq!(
            buffers,
            vec![
                SyncBufferRow {
                    record_id: "unit_test_1".to_string(),
                    table_name: "unit".to_string(),
                    action: SyncAction::Upsert,
                    source_site_id: 1,
                    integration_error: None,
                    store_id: None,
                    transfer_store_id: None,
                    patient_id: None,
                    ..buffers[0].clone()
                },
                SyncBufferRow {
                    record_id: "currency_test_1".to_string(),
                    table_name: "currency".to_string(),
                    action: SyncAction::Upsert,
                    source_site_id: 1,
                    integration_error: None,
                    store_id: None,
                    transfer_store_id: None,
                    patient_id: None,
                    ..buffers[1].clone()
                },
                SyncBufferRow {
                    record_id: "name_test_1".to_string(),
                    table_name: "name".to_string(),
                    action: SyncAction::Upsert,
                    source_site_id: 1,
                    integration_error: None,
                    store_id: None,
                    transfer_store_id: None,
                    patient_id: None,
                    ..buffers[2].clone()
                },
                SyncBufferRow {
                    record_id: "item_test_1".to_string(),
                    table_name: "item".to_string(),
                    action: SyncAction::Upsert,
                    source_site_id: 1,
                    integration_error: None,
                    store_id: None,
                    transfer_store_id: None,
                    patient_id: None,
                    ..buffers[3].clone()
                },
                SyncBufferRow {
                    record_id: "store_test_1".to_string(),
                    table_name: "store".to_string(),
                    action: SyncAction::Upsert,
                    source_site_id: 1,
                    integration_error: None,
                    store_id: None,
                    transfer_store_id: None,
                    patient_id: None,
                    ..buffers[4].clone()
                },
                SyncBufferRow {
                    record_id: "stock_line_test_1".to_string(),
                    table_name: "stock_line".to_string(),
                    action: SyncAction::Upsert,
                    source_site_id: 1,
                    integration_error: None,
                    store_id: Some("store_test_1".to_string()),
                    transfer_store_id: None,
                    patient_id: None,
                    ..buffers[5].clone()
                },
            ]
        );

        // Assert: changelog entries
        let changelogs = ChangelogRepository::new(&connection)
            .query(
                ChangelogCondition::source_site_id::equal(1),
                CursorAndLimit {
                    cursor: -1,
                    limit: 100,
                },
            )
            .unwrap()
            .rows;
        assert_eq!(changelogs.len(), 6);
        // Changelog rows are written in INTEGRATION_ORDER (FK-dependency order),
        // not the order records arrived in the pull batch.
        assert_eq!(
            changelogs,
            vec![
                ChangelogRow {
                    table_name: ChangelogTableName::Currency,
                    record_id: "currency_test_1".to_string(),
                    row_action: RowActionType::Upsert,
                    source_site_id: Some(1),
                    ..changelogs[0].clone()
                },
                ChangelogRow {
                    table_name: ChangelogTableName::Unit,
                    record_id: "unit_test_1".to_string(),
                    row_action: RowActionType::Upsert,
                    source_site_id: Some(1),
                    ..changelogs[1].clone()
                },
                ChangelogRow {
                    table_name: ChangelogTableName::Item,
                    record_id: "item_test_1".to_string(),
                    row_action: RowActionType::Upsert,
                    source_site_id: Some(1),
                    ..changelogs[2].clone()
                },
                ChangelogRow {
                    table_name: ChangelogTableName::Name,
                    record_id: "name_test_1".to_string(),
                    row_action: RowActionType::Upsert,
                    source_site_id: Some(1),
                    ..changelogs[3].clone()
                },
                ChangelogRow {
                    table_name: ChangelogTableName::Store,
                    record_id: "store_test_1".to_string(),
                    row_action: RowActionType::Upsert,
                    source_site_id: Some(1),
                    ..changelogs[4].clone()
                },
                ChangelogRow {
                    table_name: ChangelogTableName::StockLine,
                    record_id: "stock_line_test_1".to_string(),
                    row_action: RowActionType::Upsert,
                    source_site_id: Some(1),
                    store_id: Some("store_test_1".to_string()),
                    ..changelogs[5].clone()
                },
            ]
        );

        // Assert: pull cursor advanced to the last record's cursor
        let cursor = KeyValueStoreRepository::new(&connection)
            .get_i32(KeyType::SyncPullCursorV7)
            .unwrap();
        assert_eq!(cursor, Some(6));
    }

    /// Records arriving children-before-parents still all integrate because
    /// the loop iterates INTEGRATION_ORDER, not sync_buffer arrival order.
    async fn test_sync_v7_integrates_records_out_of_fk_order() {
        let (connection, _) = run_sync_v7_test(Test {
            db_name: "test_sync_v7_integrates_records_out_of_fk_order",
            pull_responses: vec![pull_response_reversed()],
            is_initialising: true,
            ..Default::default()
        })
        .await;

        // FK violations would surface via integration_error.
        let buffers = SyncBufferRepository::new(&connection).get_all().unwrap();
        assert_eq!(buffers.len(), 3);
        for buf in &buffers {
            assert_eq!(
                buf.integration_error, None,
                "record {} ({}) failed to integrate",
                buf.record_id, buf.table_name,
            );
            assert!(
                buf.integration_datetime.is_some(),
                "record {} ({}) was never integrated",
                buf.record_id,
                buf.table_name,
            );
        }

        // Assert: all records were integrated into their tables
        for record in fk_order_test_records() {
            record.assert_upserted(&connection);
        }
    }

    /// Item warnings from central are saved, with each warning, even when the item's
    /// link to the warning arrives before the warning.
    async fn test_sync_v7_integrates_item_warnings() {
        let warning = WarningRow {
            id: "warning_test_1".to_string(),
            warning_text: "Avoid alcohol".to_string(),
            code: "ALC".to_string(),
        };
        let item_warning = ItemWarningJoinRow {
            id: "item_warning_test_1".to_string(),
            item_id: item().id,
            warning_id: warning.id.clone(),
            priority: true,
        };
        let pull_response = json!({
            "Ok": {
                "siteId": 1,
                "maxCursor": 3,
                "lastCursorInBatch": 3,
                "remaining": 0,
                "records": [
                    { "cursor": 1, "recordId": item_warning.id, "tableName": "ItemWarningJoin", "action": "Upsert", "data": item_warning, "storeId": null, "transferStoreId": null, "patientId": null },
                    { "cursor": 2, "recordId": warning.id,      "tableName": "Warning",         "action": "Upsert", "data": warning,      "storeId": null, "transferStoreId": null, "patientId": null },
                    { "cursor": 3, "recordId": item().id,       "tableName": "Item",            "action": "Upsert", "data": item(),       "storeId": null, "transferStoreId": null, "patientId": null },
                ]
            }
        });

        let (connection, _) = run_sync_v7_test(Test {
            db_name: "test_sync_v7_integrates_item_warnings",
            pull_responses: vec![pull_response],
            ..Default::default()
        })
        .await;

        for buf in SyncBufferRepository::new(&connection).get_all().unwrap() {
            assert_eq!(
                buf.integration_error, None,
                "record {} ({}) failed to integrate",
                buf.record_id, buf.table_name,
            );
        }
        warning.assert_upserted(&connection);
        item_warning.assert_upserted(&connection);
    }

    async fn test_sync_v7_push() {
        let batch_size: u32 = 2;

        let (_, push_response) = run_sync_v7_test(Test {
            db_name: "test_sync_v7_push",
            mock_data: Some(MockData {
                names: vec![
                    NameRow {
                        id: "a".into(),
                        ..Default::default()
                    },
                    NameRow {
                        id: "b".into(),
                        ..Default::default()
                    },
                    NameRow {
                        id: "c".into(),
                        ..Default::default()
                    },
                ],
                ..Default::default()
            }),
            batch_size: BatchSize {
                remote_push: batch_size,
                ..Default::default()
            },
            is_initialising: false,
            ..Default::default()
        })
        .await;

        // First batch: 2 records (stock_line_test_1, stock_line_test_2)
        assert_json_include!(
            actual: push_response,
            expected: json!([
                {
                "records": [
                    { "recordId": "a", "tableName": "Name", "action": "Upsert" },
                    { "recordId": "b", "tableName": "Name", "action": "Upsert" },
                ]},
                {
                "records": [
                    { "recordId": "c", "tableName": "Name", "action": "Upsert" },
                ]}
            ])
        );
    }

    /// check_site_status persists central's isMultiDeviceSite into the KVS on each sync.
    async fn test_sync_v7_writes_multi_device_kvs() {
        let (connection, _) = run_sync_v7_test(Test {
            db_name: "test_sync_v7_writes_multi_device_kvs",
            is_initialising: false,
            is_multi_device: true,
            ..Default::default()
        })
        .await;

        let stored = KeyValueStoreRepository::new(&connection)
            .get_bool(KeyType::SettingsSyncSiteIsMultiDevice)
            .unwrap();
        assert_eq!(stored, Some(true));
    }

    /// A paused central is caught at the site_status pre-check: nothing is pushed, and the
    /// run is logged with the typed error so the UI can show it as a paused state.
    async fn test_sync_v7_stops_before_push_when_central_paused() {
        let (connection, push_response) = run_sync_v7_test(Test {
            db_name: "test_sync_v7_stops_before_push_when_central_paused",
            is_initialising: false,
            is_sync_api_paused: true,
            expected_error: Some(SyncError::SyncApiPaused),
            ..Default::default()
        })
        .await;

        assert_eq!(push_response, json!([]));
        let latest = SyncLogV7Repository::new(&connection)
            .query_one(SyncLogV7Condition::TRUE)
            .unwrap()
            .expect("sync log row");
        assert_eq!(latest.error, Some(SyncError::SyncApiPaused));
    }
}
