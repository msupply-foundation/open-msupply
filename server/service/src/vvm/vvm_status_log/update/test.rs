#[cfg(test)]
mod update {
    use repository::{
        mock::{
            MockDataInserts, mock_stock_line_a, mock_store_a, mock_store_b, mock_user_account_a,
            mock_vvm_status_a,
        },
        test_db::setup_all,
        vvm_status::vvm_status_log_row::VVMStatusLogRowRepository,
    };

    use crate::{
        service_provider::ServiceProvider,
        vvm::vvm_status_log::{
            insert::InsertVVMStatusLogInput,
            update::{UpdateVVMStatusLogError, UpdateVVMStatusLogInput},
        },
    };

    #[actix_rt::test]
    async fn update_vvm_status_log_errors() {
        let (_, _, connection_manager, _) =
            setup_all("update_vvm_status_log_errors", MockDataInserts::all()).await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, mock_user_account_a().id)
            .unwrap();

        assert_eq!(
            service_provider.vvm_service.update_vvm_status_log(
                &context,
                UpdateVVMStatusLogInput {
                    id: "vvm_status_log_id".to_string(),
                    comment: Some("comment".to_string()),
                }
            ),
            Err(UpdateVVMStatusLogError::VVMStatusLogDoesNotExist)
        );

        // VVMStatusLogDoesNotExist: an entry for store A's stock, edited as store B, reads as
        // not found
        service_provider
            .vvm_service
            .insert_vvm_status_log(
                &context,
                &mock_store_a().id,
                InsertVVMStatusLogInput {
                    id: "vvm_status_log_id".to_string(),
                    stock_line_id: mock_stock_line_a().id,
                    status_id: mock_vvm_status_a().id,
                    comment: Some("comment".to_string()),
                },
            )
            .unwrap();
        let store_b_context = service_provider
            .context(mock_store_b().id, mock_user_account_a().id)
            .unwrap();
        assert_eq!(
            service_provider.vvm_service.update_vvm_status_log(
                &store_b_context,
                UpdateVVMStatusLogInput {
                    id: "vvm_status_log_id".to_string(),
                    comment: Some("updated_comment".to_string()),
                }
            ),
            Err(UpdateVVMStatusLogError::VVMStatusLogDoesNotExist)
        );
        // The entry's comment is unchanged
        let vvm_status_log = VVMStatusLogRowRepository::new(&context.connection)
            .find_one_by_id("vvm_status_log_id")
            .unwrap()
            .unwrap();
        assert_eq!(vvm_status_log.comment, Some("comment".to_string()));
    }

    #[actix_rt::test]
    async fn update_vvm_status_log_success() {
        let (_, _, connection_manager, _) =
            setup_all("update_vvm_status_log_success", MockDataInserts::all()).await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, mock_user_account_a().id)
            .unwrap();
        let service = service_provider.vvm_service;
        let store_id = &mock_store_a().id;

        service
            .insert_vvm_status_log(
                &context,
                store_id,
                InsertVVMStatusLogInput {
                    id: "vvm_status_log_id".to_string(),
                    stock_line_id: mock_stock_line_a().id.clone(),
                    status_id: mock_vvm_status_a().id,
                    comment: Some("comment".to_string()),
                },
            )
            .unwrap();

        let result = service
            .update_vvm_status_log(
                &context,
                UpdateVVMStatusLogInput {
                    id: "vvm_status_log_id".to_string(),
                    comment: Some("updated_comment".to_string()),
                },
            )
            .unwrap();

        assert_eq!(result.id, "vvm_status_log_id");
    }
}
