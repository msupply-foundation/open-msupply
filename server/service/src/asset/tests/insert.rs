#[cfg(test)]
mod query {
    use chrono::{Duration, Utc};
    use repository::{
        EqualFilter, LocationRowRepository, LocationTypeRow, LocationTypeRowRepository,
        asset_internal_location_row::AssetInternalLocationRowRepository,
        asset_log_row::AssetLogType,
        assets::{
            asset_log::{AssetLogFilter, AssetLogRepository},
            asset_row::AssetRowRepository,
        },
        mock::{MockDataInserts, mock_store_a, mock_store_b, mock_user_account_a},
        test_db::setup_all,
    };

    use crate::{
        asset::{
            insert::{InsertAsset, InsertAssetError},
            insert_log::InsertAssetLog,
        },
        service_provider::ServiceProvider,
        sync::test_util_set_is_central_server,
    };

    #[actix_rt::test]
    async fn asset_service_insert() {
        let (_, connection, connection_manager, _) =
            setup_all("asset_service_insert", MockDataInserts::none().stores()).await;

        let location_type_repo = LocationTypeRowRepository::new(&connection);
        location_type_repo
            .upsert_one(&LocationTypeRow {
                id: "fridge_type".to_string(),
                name: "Fridge 2-8°C".to_string(),
                min_temperature: 2.0,
                max_temperature: 8.0,
                code: "Fridge 2-8°C".to_string(),
            })
            .unwrap();
        location_type_repo
            .upsert_one(&LocationTypeRow {
                id: "freezer_type".to_string(),
                name: "Freezer".to_string(),
                min_temperature: -25.0,
                max_temperature: -15.0,
                code: "Freezer".to_string(),
            })
            .unwrap();

        let service_provider = ServiceProvider::new(connection_manager);
        let ctx = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.asset_service;

        let id = "test_id".to_string();
        let catalogue_item_id = "783da0b3-f157-46a2-9b78-1430b8680753".to_string();
        let properties = serde_json::json!({
            "storage_capacity_5c": 99.0,
            "storage_capacity_20c": 42.0,
            "storage_capacity_70c": 0.0,
        })
        .to_string();
        let asset = service
            .insert_asset(
                &ctx,
                InsertAsset {
                    id: id.clone(),
                    store_id: Some(mock_store_a().id),
                    notes: Some("test_note".to_string()),
                    asset_number: Some("test_code".to_string()),
                    serial_number: Some("test_serial_number".to_string()),
                    catalogue_item_id: Some(catalogue_item_id.clone()),
                    properties: Some(properties),
                    ..Default::default()
                },
            )
            .unwrap();

        assert_eq!(asset.id, id);
        // Check the created and modified date times are set
        assert!(
            asset.created_datetime >= chrono::Utc::now().naive_utc() - chrono::Duration::seconds(5)
        );
        assert!(
            asset.modified_datetime
                >= chrono::Utc::now().naive_utc() - chrono::Duration::seconds(5)
        );

        let asset_locations = AssetInternalLocationRowRepository::new(&connection)
            .find_all_by_asset(&id)
            .unwrap();
        assert_eq!(asset_locations.len(), 2);

        let location_repo = LocationRowRepository::new(&connection);
        let mut locations: Vec<_> = asset_locations
            .iter()
            .map(|il| {
                location_repo
                    .find_one_by_id_any_store(&il.location_id)
                    .unwrap()
                    .unwrap()
            })
            .collect();
        locations.sort_by(|a, b| b.volume.partial_cmp(&a.volume).unwrap());

        // +5°C zone -> fridge type, 99 L -> 0.099 m³
        assert_eq!(locations[0].volume, 0.099);
        assert_eq!(
            locations[0].location_type_id.as_deref(),
            Some("fridge_type")
        );
        assert_eq!(locations[0].name, "test_code +5°C");
        // -20°C zone -> freezer type, 42 L -> 0.042 m³
        assert_eq!(locations[1].volume, 0.042);
        assert_eq!(
            locations[1].location_type_id.as_deref(),
            Some("freezer_type")
        );
        assert_eq!(locations[1].name, "test_code -20°C");

        // 2. Check we can't create an asset with the same id
        assert_eq!(
            service.insert_asset(
                &ctx,
                InsertAsset {
                    id: id.clone(),
                    store_id: Some(mock_store_a().id),
                    notes: Some("test_note".to_string()),
                    asset_number: Some("test_code".to_string()),
                    serial_number: Some("test_serial_number".to_string()),
                    catalogue_item_id: Some(catalogue_item_id.clone()),
                    ..Default::default()
                },
            ),
            Err(InsertAssetError::AssetAlreadyExists)
        );

        // 3. Check we can't create an asset with the same asset number
        assert_eq!(
            service.insert_asset(
                &ctx,
                InsertAsset {
                    id: "new_id".to_string(),
                    store_id: Some(mock_store_a().id),
                    notes: Some("test_note".to_string()),
                    asset_number: Some("test_code".to_string()),
                    serial_number: Some("test_serial_number_2".to_string()),
                    catalogue_item_id: Some(catalogue_item_id.clone()),
                    ..Default::default()
                },
            ),
            Err(InsertAssetError::AssetNumberAlreadyExists)
        );

        // 4. Check we can't create an asset with the same serial number
        assert_eq!(
            service.insert_asset(
                &ctx,
                InsertAsset {
                    id: "new_id".to_string(),
                    store_id: Some(mock_store_a().id),
                    notes: Some("test_note".to_string()),
                    asset_number: Some("test_code_2".to_string()),
                    serial_number: Some("test_serial_number".to_string()),
                    catalogue_item_id: Some(catalogue_item_id.clone()),
                    ..Default::default()
                },
            ),
            Err(InsertAssetError::SerialNumberAlreadyExists)
        );
    }

    /// Regression test for #11413: CSV-imported mapping dates were stored only as static
    /// properties on the asset. When a UI mapping was later recorded, `recalculate_mapping_dates`
    /// would overwrite both dates from the (single) new log, losing the imported initial date.
    /// The fix creates synthetic `TemperatureMapping` logs at insert time so the imported dates
    /// survive future recalcs.
    #[actix_rt::test]
    async fn asset_service_insert_with_csv_mapping_dates_preserves_initial_date() {
        let (_, connection, connection_manager, _) = setup_all(
            "asset_service_insert_with_csv_mapping_dates",
            MockDataInserts::none().stores().user_accounts(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let ctx = service_provider
            .context(mock_store_a().id, mock_user_account_a().id)
            .unwrap();
        let service = service_provider.asset_service;

        let asset_id = "csv_imported_asset".to_string();
        let csv_initial = "2024-01-15";
        let csv_recent = "2024-03-10";

        let properties = serde_json::json!({
            "initial_mapping_date": csv_initial,
            "most_recent_mapping_date": csv_recent,
        })
        .to_string();

        service
            .insert_asset(
                &ctx,
                InsertAsset {
                    id: asset_id.clone(),
                    store_id: Some(mock_store_a().id),
                    asset_number: Some("csv_asset_1".to_string()),
                    serial_number: Some("csv_serial_1".to_string()),
                    catalogue_item_id: Some("189ef51c-d232-4da7-b090-ca3a53d31f58".to_string()),
                    properties: Some(properties),
                    ..Default::default()
                },
            )
            .unwrap();

        // Synthetic TemperatureMapping logs should exist for both CSV dates
        let logs = AssetLogRepository::new(&connection)
            .query_by_filter(
                AssetLogFilter::new()
                    .asset_id(EqualFilter::equal_to(asset_id.clone()))
                    .r#type(AssetLogType::TemperatureMapping.equal_to()),
            )
            .unwrap();
        assert_eq!(logs.len(), 2);

        let log_dates: Vec<String> = logs
            .iter()
            .map(|l| l.log_datetime.format("%Y-%m-%d").to_string())
            .collect();
        assert!(log_dates.contains(&csv_initial.to_string()));
        assert!(log_dates.contains(&csv_recent.to_string()));

        // Now record a UI mapping with a new (later) date - the bug scenario
        let new_mapping_date = Utc::now() - Duration::days(1);
        service
            .insert_asset_log(
                &ctx,
                InsertAssetLog {
                    id: "ui_mapping_log".to_string(),
                    asset_id: asset_id.clone(),
                    status: None,
                    comment: None,
                    r#type: Some(AssetLogType::TemperatureMapping),
                    reason_id: None,
                    log_datetime: Some(new_mapping_date),
                },
            )
            .unwrap();

        // Initial date should still be the CSV one - the bug would have replaced it.
        let asset_row = AssetRowRepository::new(&connection)
            .find_one_by_id_any_store(&asset_id)
            .unwrap()
            .unwrap();
        let props: serde_json::Map<String, serde_json::Value> =
            serde_json::from_str(asset_row.properties.as_deref().unwrap()).unwrap();

        assert_eq!(
            props.get("initial_mapping_date").unwrap(),
            &serde_json::Value::String(csv_initial.to_string()),
            "initial_mapping_date should be preserved from CSV import"
        );
        assert_eq!(
            props.get("most_recent_mapping_date").unwrap(),
            &serde_json::Value::String(new_mapping_date.naive_utc().format("%Y-%m-%d").to_string()),
            "most_recent_mapping_date should be the latest mapping (the new UI one)"
        );
    }

    #[actix_rt::test]
    async fn asset_service_insert_with_only_initial_mapping_date() {
        let (_, connection, connection_manager, _) = setup_all(
            "asset_service_insert_with_only_initial_mapping_date",
            MockDataInserts::none().stores().user_accounts(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let ctx = service_provider
            .context(mock_store_a().id, mock_user_account_a().id)
            .unwrap();
        let service = service_provider.asset_service;

        let asset_id = "asset_initial_only".to_string();
        let properties = serde_json::json!({
            "initial_mapping_date": "2024-02-01",
        })
        .to_string();

        service
            .insert_asset(
                &ctx,
                InsertAsset {
                    id: asset_id.clone(),
                    store_id: Some(mock_store_a().id),
                    asset_number: Some("init_only_1".to_string()),
                    serial_number: Some("init_only_serial".to_string()),
                    catalogue_item_id: Some("189ef51c-d232-4da7-b090-ca3a53d31f58".to_string()),
                    properties: Some(properties),
                    ..Default::default()
                },
            )
            .unwrap();

        let logs = AssetLogRepository::new(&connection)
            .query_by_filter(
                AssetLogFilter::new()
                    .asset_id(EqualFilter::equal_to(asset_id))
                    .r#type(AssetLogType::TemperatureMapping.equal_to()),
            )
            .unwrap();
        assert_eq!(logs.len(), 1);
        assert_eq!(
            logs[0].log_datetime.format("%Y-%m-%d").to_string(),
            "2024-02-01"
        );
    }

    #[actix_rt::test]
    async fn asset_service_insert_into_another_store() {
        let (_, connection, connection_manager, _) = setup_all(
            "asset_service_insert_into_another_store",
            MockDataInserts::none().names().stores().user_accounts(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let ctx = service_provider
            .context(mock_store_a().id, mock_user_account_a().id)
            .unwrap();
        let service = service_provider.asset_service;
        let insert = |id: &str, store_id: Option<String>| {
            service.insert_asset(
                &ctx,
                InsertAsset {
                    id: id.to_string(),
                    store_id,
                    asset_number: Some(id.to_string()),
                    catalogue_item_id: Some("189ef51c-d232-4da7-b090-ca3a53d31f58".to_string()),
                    ..Default::default()
                },
            )
        };
        let exists = |id: &str| {
            AssetRowRepository::new(&connection)
                .find_one_by_id_any_store(id)
                .unwrap()
                .is_some()
        };

        // Off central, store A can't create equipment in store B
        test_util_set_is_central_server(false);
        assert_eq!(
            insert("store_b_asset", Some(mock_store_b().id)),
            Err(InsertAssetError::AssetDoesNotBelongToCurrentStore)
        );
        assert!(!exists("store_b_asset"));

        // Its own store, or no store, is fine
        insert("store_a_asset", Some(mock_store_a().id)).unwrap();
        insert("no_store_asset", None).unwrap();

        // The central server creates equipment for any store
        test_util_set_is_central_server(true);
        insert("store_b_asset", Some(mock_store_b().id)).unwrap();
        assert!(exists("store_b_asset"));
    }
}
