#[cfg(test)]
mod query {
    use repository::{EqualFilter, PaginationOption, assets::asset_row::AssetRow, mock::MockData};
    use repository::{
        assets::asset::{AssetFilter, AssetSort, AssetSortField},
        mock::{
            MockDataInserts,
            asset::{mock_asset_a, mock_asset_b},
            mock_store_a, mock_store_b,
        },
        test_db::{setup_all, setup_all_with_data},
    };

    use crate::{
        ListError, SingleRecordError, service_provider::ServiceProvider,
        sync::test_util_set_is_central_server,
    };

    #[actix_rt::test]
    async fn asset_service_pagination() {
        let (_, connection, connection_manager, _) = setup_all(
            "test_asset_service_pagination",
            MockDataInserts::none().assets(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let service = service_provider.asset_service;

        assert_eq!(
            service.get_assets(
                &connection,
                &mock_store_a().id,
                Some(PaginationOption {
                    limit: Some(0),
                    offset: None,
                }),
                None,
                None,
            ),
            Err(ListError::LimitBelowMin(1))
        );
    }

    #[actix_rt::test]
    async fn asset_service_single_record() {
        let (_, _, connection_manager, _) =
            setup_all("test_asset_single_record", MockDataInserts::none().assets()).await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider.basic_context().unwrap();
        let service = service_provider.asset_service;

        assert_eq!(
            service.get_asset(&context, "invalid_id".to_string()),
            Err(SingleRecordError::NotFound("invalid_id".to_string()))
        );

        let result = service.get_asset(&context, mock_asset_a().id).unwrap();

        assert_eq!(result.id, mock_asset_a().id);
    }

    #[actix_rt::test]
    async fn asset_service_filter() {
        let (_, connection, connection_manager, _) =
            setup_all("test_asset_filter", MockDataInserts::none().assets()).await;

        let service_provider = ServiceProvider::new(connection_manager);
        let service = service_provider.asset_service;

        // In mock data we have
        // asset_a - Class:Cold Chain Equipment Category:Refrigerators and freezers	Type:Vaccine/Waterpacks freezer
        // asset_b - Class:Cold Chain Equipment Category:Insulated Containers	Type:Vaccine Carrier LR 3L

        // 0. Check id filter
        let result = service
            .get_assets(
                &connection,
                &mock_store_a().id,
                None,
                Some(AssetFilter::new().id(EqualFilter::equal_to(mock_asset_a().id))),
                None,
            )
            .unwrap();

        assert_eq!(result.count, 1);
        assert_eq!(result.rows[0].id, mock_asset_a().id);

        // 1. Get assets with category = Refrigerators and freezers
        // We expect just 1 result

        let result = service
            .get_assets(
                &connection,
                &mock_store_a().id,
                None,
                Some(AssetFilter::new().category_id(EqualFilter::equal_to(
                    "02cbea92-d5bf-4832-863b-c04e093a7760".to_string(),
                ))),
                None,
            )
            .unwrap();

        assert_eq!(result.count, 1);
        assert_eq!(result.rows[0].id, mock_asset_a().id);

        // 2. Get assets with type = Vaccine/Waterpacks freezer
        // We expect just 1 result
        let result = service
            .get_assets(
                &connection,
                &mock_store_a().id,
                None,
                Some(AssetFilter::new().category_id(EqualFilter::equal_to(
                    "b7eea921-5a14-44cc-b5e0-ea59f2e9cb8d".to_string(),
                ))),
                None,
            )
            .unwrap();

        assert_eq!(result.count, 1);
        assert_eq!(result.rows[0].id, mock_asset_b().id);

        // 3. Get assets with category = Cold Chain Equipment
        // We expect 2 results
        let result = service
            .get_assets(
                &connection,
                &mock_store_a().id,
                None,
                Some(AssetFilter::new().class_id(EqualFilter::equal_to(
                    "fad280b6-8384-41af-84cf-c7b6b4526ef0".to_string(),
                ))),
                Some(AssetSort {
                    key: AssetSortField::Notes,
                    desc: Some(false),
                }),
            )
            .unwrap();

        assert_eq!(result.count, 2);
        assert_eq!(result.rows[0].id, mock_asset_a().id);
        assert_eq!(result.rows[1].id, mock_asset_b().id);
    }

    #[actix_rt::test]
    async fn asset_service_lists_the_stores_own_equipment() {
        let store_b_asset = AssetRow {
            id: "store_b_asset".to_string(),
            store_id: Some(mock_store_b().id),
            ..Default::default()
        };
        let (_, connection, connection_manager, _) = setup_all_with_data(
            "asset_service_lists_the_stores_own_equipment",
            MockDataInserts::none().names().stores().assets(),
            MockData {
                assets: vec![store_b_asset.clone()],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let service = service_provider.asset_service;
        let listed = |store_id: &str, filter: Option<AssetFilter>| {
            let result = service
                .get_assets(&connection, store_id, None, filter, None)
                .unwrap();
            let mut ids: Vec<String> = result.rows.into_iter().map(|asset| asset.id).collect();
            ids.sort();
            assert_eq!(result.count as usize, ids.len());
            ids
        };

        // Off central: the store's own equipment and equipment with no store
        test_util_set_is_central_server(false);
        assert_eq!(
            listed(&mock_store_a().id, None),
            vec![mock_asset_a().id, mock_asset_b().id]
        );
        assert_eq!(
            listed(&mock_store_b().id, None),
            vec![mock_asset_a().id, store_b_asset.id.clone()]
        );
        // Asking for another store's equipment by id finds nothing
        assert!(
            listed(
                &mock_store_a().id,
                Some(AssetFilter::new().id(EqualFilter::equal_to(store_b_asset.id.clone())))
            )
            .is_empty()
        );

        // On central: every store's
        test_util_set_is_central_server(true);
        assert_eq!(
            listed(&mock_store_a().id, None),
            vec![mock_asset_a().id, mock_asset_b().id, store_b_asset.id]
        );
    }
}
