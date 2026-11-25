#[cfg(test)]
mod query {
    use repository::{
        asset_internal_location_row::AssetInternalLocationRowRepository,
        assets::asset_row::{AssetRow, AssetRowRepository},
        mock::{
            MockData, MockDataInserts,
            asset::{mock_asset_a, mock_asset_b},
            mock_store_a, mock_store_b,
        },
        test_db::{setup_all, setup_all_with_data},
    };

    use crate::{
        NullableUpdate,
        asset::{
            insert::InsertAsset,
            update::{UpdateAsset, UpdateAssetError},
        },
        service_provider::ServiceProvider,
        sync::test_util_set_is_central_server,
    };

    #[actix_rt::test]
    async fn asset_service_update() {
        let (_, connection, connection_manager, _) = setup_all(
            "asset_service_update",
            MockDataInserts::none().assets().locations(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let ctx = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.asset_service;
        let asset_location_repository = AssetInternalLocationRowRepository::new(&connection);

        // Create two assets to update
        let id = "test_id".to_string();
        let id2 = "test_id_2".to_string();
        let _asset = service
            .insert_asset(
                &ctx,
                InsertAsset {
                    id: id.clone(),
                    store_id: Some(mock_store_a().id),
                    notes: Some("test_note".to_string()),
                    asset_number: Some("test_asset_number".to_string()),
                    serial_number: Some("test_serial_number".to_string()),
                    catalogue_item_id: Some("189ef51c-d232-4da7-b090-ca3a53d31f58".to_string()), // 'GKS Healthsol LLP', 'FFVC 44SR'
                    ..Default::default()
                },
            )
            .unwrap();

        let _asset_2 = service
            .insert_asset(
                &ctx,
                InsertAsset {
                    id: id2.clone(),
                    store_id: Some(mock_store_a().id),
                    notes: None,
                    asset_number: Some("test_asset_number_2".to_string()),
                    serial_number: None,
                    catalogue_item_id: Some("189ef51c-d232-4da7-b090-ca3a53d31f58".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();

        // 2. Check we can't update the serial number to one that already exists on another asset
        assert_eq!(
            service.update_asset(
                &ctx,
                UpdateAsset {
                    id: id.clone(),
                    serial_number: Some(NullableUpdate {
                        value: mock_asset_a().serial_number.clone(),
                    }),
                    ..Default::default()
                },
            ),
            Err(UpdateAssetError::SerialNumberAlreadyExists)
        );

        // 3. Check we can update the asset to use a serial number that doesn't already exist
        let updated_asset = service
            .update_asset(
                &ctx,
                UpdateAsset {
                    id: id.clone(),
                    serial_number: Some(NullableUpdate {
                        value: Some("new_serial_number".to_string()),
                    }),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(
            updated_asset.serial_number,
            Some("new_serial_number".to_string())
        );

        // 4. Check if we update the notes, it doesn't remove the serial number
        let updated_asset = service
            .update_asset(
                &ctx,
                UpdateAsset {
                    id: id.clone(),
                    notes: Some("new_note".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(updated_asset.notes, Some("new_note".to_string()));
        assert_eq!(
            updated_asset.serial_number,
            Some("new_serial_number".to_string())
        );

        // 5. Check can add a location to the asset
        let location_ids_to_add = vec!["location_1".to_string(), "location_2".to_string()];
        let _updated_asset = service
            .update_asset(
                &ctx,
                UpdateAsset {
                    id: id.clone(),
                    location_ids: Some(location_ids_to_add.clone()),
                    ..Default::default()
                },
            )
            .unwrap();
        let asset_location_ids: Vec<String> = asset_location_repository
            .find_all_by_asset(&id)
            .unwrap()
            .into_iter()
            .map(|location| location.location_id)
            .collect();

        assert_eq!(asset_location_ids, location_ids_to_add);

        // 6. Check location remains after updating with no location ids

        let _updated_asset = service
            .update_asset(
                &ctx,
                UpdateAsset {
                    id: id.clone(),
                    notes: Some("new_note".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();

        let asset_location_ids: Vec<String> = asset_location_repository
            .find_all_by_asset(&id)
            .unwrap()
            .into_iter()
            .map(|location| location.location_id)
            .collect();

        assert_eq!(asset_location_ids, location_ids_to_add);

        // 7. Check fail on trying to add locations which are already assigned to other assets

        assert!(
            service
                .update_asset(
                    &ctx,
                    UpdateAsset {
                        id: id2.clone(),
                        location_ids: Some(location_ids_to_add.clone()),
                        ..Default::default()
                    },
                )
                .is_err()
        );
        // 8. Check that adding a new location array which includes locations already assigned won't prompt error

        let location_ids_to_add = vec![
            "location_1".to_string(),
            "location_2".to_string(),
            "location_3".to_string(),
        ];

        let _updated_asset = service
            .update_asset(
                &ctx,
                UpdateAsset {
                    id: id.clone(),
                    location_ids: Some(location_ids_to_add.clone()),
                    ..Default::default()
                },
            )
            .unwrap();
        let asset_location_ids: Vec<String> = asset_location_repository
            .find_all_by_asset(&id)
            .unwrap()
            .into_iter()
            .map(|location| location.location_id)
            .collect();

        assert_eq!(asset_location_ids, location_ids_to_add);

        // 9. Check locations are removed when passed empty string

        let _updated_asset = service
            .update_asset(
                &ctx,
                UpdateAsset {
                    id: id.clone(),
                    location_ids: Some([].to_vec()),
                    ..Default::default()
                },
            )
            .unwrap();

        let asset_location_ids: Vec<String> = asset_location_repository
            .find_all_by_asset(&id)
            .unwrap()
            .into_iter()
            .map(|location| location.location_id)
            .collect();
        let empty_vec: Vec<String> = [].to_vec();

        assert_eq!(asset_location_ids, empty_vec);

        // 10. Test scenario with duplicate serial numbers (simulating CSV import/sync)
        // Create two assets that will have duplicate serial numbers
        let asset_a_with_duplicate_serial_id = "test_id_3".to_string();
        let asset_b_with_duplicate_serial_id = "test_id_4".to_string();

        let _asset_a_with_duplicate_serial = service
            .insert_asset(
                &ctx,
                InsertAsset {
                    id: asset_a_with_duplicate_serial_id.clone(),
                    store_id: Some(mock_store_a().id),
                    notes: Some("asset A with duplicate serial".to_string()),
                    asset_number: Some("test_asset_number_3".to_string()),
                    serial_number: Some("unique_serial_3".to_string()),
                    catalogue_item_id: Some("189ef51c-d232-4da7-b090-ca3a53d31f58".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();

        let _asset_b_with_duplicate_serial = service
            .insert_asset(
                &ctx,
                InsertAsset {
                    id: asset_b_with_duplicate_serial_id.clone(),
                    store_id: Some(mock_store_a().id),
                    notes: Some("asset B with duplicate serial".to_string()),
                    asset_number: Some("test_asset_number_4".to_string()),
                    serial_number: Some("duplicate_test_serial".to_string()),
                    catalogue_item_id: Some("189ef51c-d232-4da7-b090-ca3a53d31f58".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();

        // Manually create a duplicate by updating both assets' serials in the database directly
        // This simulates duplicates that came via CSV import or sync
        let mut asset_a_row = repository::assets::asset_row::AssetRowRepository::new(&connection)
            .find_one_by_id_any_store(&asset_a_with_duplicate_serial_id)
            .unwrap()
            .unwrap();
        asset_a_row.serial_number = Some("duplicate_test_serial".to_string());
        repository::assets::asset_row::AssetRowRepository::new(&connection)
            .upsert_one(&asset_a_row, None)
            .unwrap();

        // 11. Check that we CAN update other fields when serial number is already duplicated
        // (not changing the serial number itself)
        let updated_asset_a = service
            .update_asset(
                &ctx,
                UpdateAsset {
                    id: asset_a_with_duplicate_serial_id.clone(),
                    notes: Some("updated notes for duplicate".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();

        assert_eq!(
            updated_asset_a.notes,
            Some("updated notes for duplicate".to_string())
        );
        assert_eq!(
            updated_asset_a.serial_number,
            Some("duplicate_test_serial".to_string())
        );

        // 12. Check that we CAN fix duplication by changing serial to a unique one
        let updated_asset_a = service
            .update_asset(
                &ctx,
                UpdateAsset {
                    id: asset_a_with_duplicate_serial_id.clone(),
                    serial_number: Some(NullableUpdate {
                        value: Some("fixed_unique_serial".to_string()),
                    }),
                    ..Default::default()
                },
            )
            .unwrap();

        assert_eq!(
            updated_asset_a.serial_number,
            Some("fixed_unique_serial".to_string())
        );
    }

    #[actix_rt::test]
    async fn asset_service_update_another_stores_asset() {
        let store_b_asset = AssetRow {
            id: "store_b_asset".to_string(),
            store_id: Some(mock_store_b().id),
            notes: Some("as it was".to_string()),
            ..Default::default()
        };
        let (_, connection, connection_manager, _) = setup_all_with_data(
            "asset_service_update_another_stores_asset",
            MockDataInserts::none().names().stores().assets(),
            MockData {
                assets: vec![store_b_asset.clone()],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let ctx = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.asset_service;
        let notes = |id: &str| UpdateAsset {
            id: id.to_string(),
            notes: Some("edited".to_string()),
            ..Default::default()
        };
        let move_to = |id: &str, store_id: Option<String>| UpdateAsset {
            id: id.to_string(),
            store_id: Some(NullableUpdate { value: store_id }),
            ..Default::default()
        };
        let stored = |id: &str| {
            AssetRowRepository::new(&connection)
                .find_one_by_id_any_store(id)
                .unwrap()
                .unwrap()
        };

        test_util_set_is_central_server(false);
        // Store B's asset can't be edited, nor moved, from store A
        assert_eq!(
            service.update_asset(&ctx, notes(&store_b_asset.id)),
            Err(UpdateAssetError::AssetDoesNotBelongToCurrentStore)
        );
        assert_eq!(
            service.update_asset(&ctx, move_to(&store_b_asset.id, Some(mock_store_a().id))),
            Err(UpdateAssetError::AssetDoesNotBelongToCurrentStore)
        );
        assert_eq!(stored(&store_b_asset.id), store_b_asset);
        // Nor can store A move its own asset into store B
        assert_eq!(
            service.update_asset(&ctx, move_to(&mock_asset_b().id, Some(mock_store_b().id))),
            Err(UpdateAssetError::AssetDoesNotBelongToCurrentStore)
        );
        assert_eq!(stored(&mock_asset_b().id).store_id, Some(mock_store_a().id));

        // Its own asset and an asset with no store can be edited
        service
            .update_asset(&ctx, notes(&mock_asset_b().id))
            .unwrap();
        service
            .update_asset(&ctx, notes(&mock_asset_a().id))
            .unwrap();
        // and an asset with no store taken into the store
        service
            .update_asset(&ctx, move_to(&mock_asset_a().id, Some(mock_store_a().id)))
            .unwrap();

        // The central server manages every store's equipment
        test_util_set_is_central_server(true);
        service
            .update_asset(&ctx, notes(&store_b_asset.id))
            .unwrap();
        service
            .update_asset(&ctx, move_to(&mock_asset_b().id, Some(mock_store_b().id)))
            .unwrap();
        assert_eq!(stored(&store_b_asset.id).notes, Some("edited".to_string()));
        assert_eq!(stored(&mock_asset_b().id).store_id, Some(mock_store_b().id));
    }
}
