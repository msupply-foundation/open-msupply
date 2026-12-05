#[cfg(test)]

mod query {
    use repository::{
        EqualFilter, PaginationOption,
        asset_log_row::AssetLogRow,
        assets::{asset_log::AssetLogFilter, asset_row::AssetRow},
        mock::{
            MockData, MockDataInserts,
            asset_log::{mock_asset_log_a, mock_asset_logs},
            mock_store_a, mock_store_b, mock_user_account_a,
        },
        test_db::{setup_all, setup_all_with_data},
    };

    use crate::{
        ListError, SingleRecordError, service_provider::ServiceProvider,
        sync::test_util_set_is_central_server,
    };

    #[actix_rt::test]

    async fn asset_log_service_pagination() {
        let (_, connection, connection_manager, _) = setup_all(
            "test_asset_log_service_pagination",
            MockDataInserts::none().asset_logs(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let service = service_provider.asset_service;

        assert_eq!(
            service.get_asset_logs(
                &connection,
                &mock_store_a().id,
                Some(PaginationOption {
                    limit: Some(0),
                    offset: None
                }),
                None,
                None
            ),
            Err(ListError::LimitBelowMin(1))
        )
    }

    #[actix_rt::test]
    async fn asset_log_service_single_record() {
        let (_, _, connection_manager, _) = setup_all(
            "test_asset_log_single_record",
            MockDataInserts::none().asset_logs(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider.basic_context().unwrap();
        let service = service_provider.asset_service;

        assert_eq!(
            service.get_asset_log(&context, "invalid_id".to_string()),
            Err(SingleRecordError::NotFound("invalid_id".to_string()))
        );

        let result = service
            .get_asset_log(&context, mock_asset_log_a().id)
            .unwrap();

        assert_eq!(result.id, mock_asset_log_a().id);
    }

    #[actix_rt::test]
    async fn asset_log_service_lists_the_stores_own_equipment_logs() {
        let store_b_asset = AssetRow {
            id: "store_b_asset".to_string(),
            store_id: Some(mock_store_b().id),
            ..Default::default()
        };
        let store_b_asset_log = AssetLogRow {
            id: "store_b_asset_log".to_string(),
            asset_id: store_b_asset.id.clone(),
            user_id: mock_user_account_a().id,
            ..Default::default()
        };
        let (_, connection, connection_manager, _) = setup_all_with_data(
            "asset_log_service_lists_the_stores_own_equipment_logs",
            MockDataInserts::none()
                .names()
                .stores()
                .user_accounts()
                .asset_logs(),
            MockData {
                assets: vec![store_b_asset],
                asset_logs: vec![store_b_asset_log.clone()],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let service = service_provider.asset_service;
        let listed = |store_id: &str, filter: Option<AssetLogFilter>| {
            let result = service
                .get_asset_logs(&connection, store_id, None, filter, None)
                .unwrap();
            let mut ids: Vec<String> = result.rows.into_iter().map(|log| log.id).collect();
            ids.sort();
            assert_eq!(result.count as usize, ids.len());
            ids
        };
        // The mock logs are all on store A's asset
        let mut store_a_log_ids: Vec<String> =
            mock_asset_logs().into_iter().map(|log| log.id).collect();
        store_a_log_ids.sort();

        // Off central: only logs of the store's own equipment (or equipment with no store)
        test_util_set_is_central_server(false);
        assert_eq!(listed(&mock_store_a().id, None), store_a_log_ids);
        assert_eq!(
            listed(&mock_store_b().id, None),
            vec![store_b_asset_log.id.clone()]
        );
        assert!(
            listed(
                &mock_store_a().id,
                Some(
                    AssetLogFilter::new()
                        .asset_id(EqualFilter::equal_to(store_b_asset_log.asset_id.clone()))
                )
            )
            .is_empty()
        );

        // On central: every store's
        test_util_set_is_central_server(true);
        assert_eq!(
            listed(&mock_store_a().id, None).len(),
            store_a_log_ids.len() + 1
        );
    }
}
