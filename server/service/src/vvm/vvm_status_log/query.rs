use repository::{
    RepositoryError, StockLineRowRepository, StorageConnection,
    vvm_status::vvm_status_log_row::{VVMStatusLogRow, VVMStatusLogRowRepository},
};

/// A stock line from another store is treated as having no history
pub fn get_vvm_status_logs_by_stock_line(
    connection: &StorageConnection,
    store_id: &str,
    stock_line_id: &str,
) -> Result<Vec<VVMStatusLogRow>, RepositoryError> {
    let stock_line =
        StockLineRowRepository::new(connection).find_one_by_id_any_store(stock_line_id)?;
    if stock_line.is_none_or(|stock_line| stock_line.store_id != store_id) {
        return Ok(Vec::new());
    }

    let result =
        VVMStatusLogRowRepository::new(connection).find_many_by_stock_line_id(stock_line_id)?;
    Ok(result)
}

#[cfg(test)]
mod test {
    use repository::{
        mock::{
            MockDataInserts, mock_item_b_stock_line_a, mock_stock_line_a, mock_store_a,
            mock_store_b, mock_user_account_a, mock_vvm_status_a,
        },
        test_db::setup_all,
    };

    use crate::{
        service_provider::ServiceProvider, vvm::vvm_status_log::insert::InsertVVMStatusLogInput,
    };

    #[actix_rt::test]
    async fn get_vvm_status_logs_by_stock_line_only_own_store() {
        let (_, _, connection_manager, _) = setup_all(
            "get_vvm_status_logs_by_stock_line_only_own_store",
            MockDataInserts::all(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let store_a_context = service_provider
            .context(mock_store_a().id, mock_user_account_a().id)
            .unwrap();
        let store_b_context = service_provider
            .context(mock_store_b().id, mock_user_account_a().id)
            .unwrap();
        let service = &service_provider.vvm_service;

        // One entry for each store's stock
        for (context, id, stock_line_id) in [
            (&store_a_context, "store_a_log", mock_stock_line_a().id),
            (
                &store_b_context,
                "store_b_log",
                mock_item_b_stock_line_a().id,
            ),
        ] {
            service
                .insert_vvm_status_log(
                    context,
                    &context.store_id,
                    InsertVVMStatusLogInput {
                        id: id.to_string(),
                        stock_line_id,
                        status_id: mock_vvm_status_a().id,
                        comment: None,
                    },
                )
                .unwrap();
        }

        // Store A sees its own stock line's history
        let own = service
            .get_vvm_status_logs_by_stock_line(
                &store_a_context.connection,
                &mock_store_a().id,
                &mock_stock_line_a().id,
            )
            .unwrap();
        assert_eq!(
            own.iter().map(|log| log.id.as_str()).collect::<Vec<_>>(),
            vec!["store_a_log"]
        );

        // but not store B's
        let other_store = service
            .get_vvm_status_logs_by_stock_line(
                &store_a_context.connection,
                &mock_store_a().id,
                &mock_item_b_stock_line_a().id,
            )
            .unwrap();
        assert_eq!(other_store, vec![]);
    }
}
