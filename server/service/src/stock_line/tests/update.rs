#[cfg(test)]
mod test {
    use chrono::NaiveDate;
    use repository::{
        StockLineRow, StockLineRowRepository,
        mock::{
            MockDataInserts, mock_location_with_restricted_location_type_a, mock_name_b,
            mock_name_customer_a, mock_stock_line_a, mock_stock_line_restricted_location_type_b,
            mock_store_a, mock_user_account_a,
        },
        test_db::setup_all,
    };

    use crate::{NullableUpdate, service_provider::ServiceProvider, stock_line::UpdateStockLine};

    type ServiceError = crate::stock_line::UpdateStockLineError;

    #[actix_rt::test]
    async fn update_stock_line_errors() {
        let (_, _, connection_manager, _) =
            setup_all("update_stock_line_errors", MockDataInserts::all()).await;

        let service_provider = ServiceProvider::new(connection_manager);
        let mut context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.stock_line_service;

        // InvoiceDoesNotExist
        assert_eq!(
            service.update_stock_line(
                &context,
                UpdateStockLine {
                    id: "invalid".to_string(),
                    ..Default::default()
                }
            ),
            Err(ServiceError::StockDoesNotExist)
        );

        // LocationDoesNotExist: location id does not exist in DB
        assert_eq!(
            service.update_stock_line(
                &context,
                UpdateStockLine {
                    id: mock_stock_line_a().id,
                    location: Some(NullableUpdate {
                        value: Some("invalid".to_string()),
                    }),
                    ..Default::default()
                }
            ),
            Err(ServiceError::LocationDoesNotExist)
        );

        // IncorrectLocationType
        assert_eq!(
            service.update_stock_line(
                &context,
                UpdateStockLine {
                    id: mock_stock_line_restricted_location_type_b().id.clone(),
                    location: Some(NullableUpdate {
                        value: Some(mock_location_with_restricted_location_type_a().id),
                    }),
                    ..Default::default()
                }
            ),
            Err(ServiceError::IncorrectLocationType)
        );

        // ItemVariantDoesNotExist
        assert_eq!(
            service.update_stock_line(
                &context,
                UpdateStockLine {
                    id: mock_stock_line_a().id.clone(),
                    item_variant_id: Some(NullableUpdate {
                        value: Some("invalid".to_string()),
                    }),
                    ..Default::default()
                }
            ),
            Err(ServiceError::ItemVariantDoesNotExist)
        );

        // DonorDoesNotExist
        assert_eq!(
            service.update_stock_line(
                &context,
                UpdateStockLine {
                    id: mock_stock_line_a().id,
                    donor_id: Some(NullableUpdate {
                        value: Some("invalid".to_string()),
                    }),
                    ..Default::default()
                }
            ),
            Err(ServiceError::DonorDoesNotExist)
        );

        // ItemVariantDoesNotExist
        assert_eq!(
            service.update_stock_line(
                &context,
                UpdateStockLine {
                    id: mock_stock_line_a().id,
                    item_variant_id: Some(NullableUpdate {
                        value: Some("invalid".to_string()),
                    }),
                    ..Default::default()
                }
            ),
            Err(ServiceError::ItemVariantDoesNotExist)
        );

        // Invisible name which is also not a donor: the type check runs before the
        // visibility check (it only needs name_row), so DonorIsNotADonor wins
        assert_eq!(
            service.update_stock_line(
                &context,
                UpdateStockLine {
                    id: mock_stock_line_a().id,
                    donor_id: Some(NullableUpdate {
                        value: Some(mock_name_b().id), // Not visible in store_a, not a donor
                    }),
                    ..Default::default()
                }
            ),
            Err(ServiceError::DonorIsNotADonor)
        );

        // DonorIsNotADonor
        assert_eq!(
            service.update_stock_line(
                &context,
                UpdateStockLine {
                    id: mock_stock_line_a().id,
                    donor_id: Some(NullableUpdate {
                        value: Some(mock_name_customer_a().id), // Not a donor
                    }),
                    ..Default::default()
                }
            ),
            Err(ServiceError::DonorIsNotADonor)
        );

        // ManufacturerDoesNotExist
        assert_eq!(
            service.update_stock_line(
                &context,
                UpdateStockLine {
                    id: mock_stock_line_a().id,
                    manufacturer_id: Some(NullableUpdate {
                        value: Some("invalid".to_string()),
                    }),
                    ..Default::default()
                }
            ),
            Err(ServiceError::ManufacturerDoesNotExist)
        );

        // ManufacturerIsNotAManufacturer
        assert_eq!(
            service.update_stock_line(
                &context,
                UpdateStockLine {
                    id: mock_stock_line_a().id,
                    manufacturer_id: Some(NullableUpdate {
                        value: Some(mock_name_customer_a().id), // Not a manufacturer
                    }),
                    ..Default::default()
                }
            ),
            Err(ServiceError::ManufacturerIsNotAManufacturer)
        );

        // StockDoesNotBelongToStore
        context.store_id = "store_b".to_string();
        assert_eq!(
            service.update_stock_line(
                &context,
                UpdateStockLine {
                    id: mock_stock_line_a().id,
                    location: Some(NullableUpdate {
                        value: Some("invalid".to_string()),
                    }),
                    ..Default::default()
                }
            ),
            Err(ServiceError::StockDoesNotBelongToStore)
        );
    }

    #[actix_rt::test]
    async fn update_stock_line_success() {
        let (_, connection, connection_manager, _) =
            setup_all("update_stock_line_success", MockDataInserts::all()).await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, mock_user_account_a().id)
            .unwrap();
        let service = service_provider.stock_line_service;

        // Success
        service
            .update_stock_line(
                &context,
                UpdateStockLine {
                    id: mock_stock_line_a().id,
                    location: Some(NullableUpdate {
                        value: Some("location_1".to_string()),
                    }),
                    program_id: Some(NullableUpdate {
                        value: Some("program_a".to_string()),
                    }),
                    expiry_date: Some(NullableUpdate {
                        value: NaiveDate::from_ymd_opt(2025, 12, 31),
                    }),
                    ..Default::default()
                },
            )
            .unwrap();

        let stock_line = StockLineRowRepository::new(&connection)
            .find_one_by_id_any_store(&mock_stock_line_a().id)
            .unwrap()
            .unwrap();

        assert_eq!(
            stock_line,
            StockLineRow {
                location_id: Some("location_1".to_string()),
                program_id: Some("program_a".to_string()),
                expiry_date: Some(NaiveDate::from_ymd_opt(2025, 12, 31).unwrap()),
                ..stock_line.clone()
            }
        );

        // None values respect existing values
        service
            .update_stock_line(
                &context,
                UpdateStockLine {
                    id: mock_stock_line_a().id,
                    expiry_date: None,
                    ..Default::default()
                },
            )
            .unwrap();

        let stock_line = StockLineRowRepository::new(&connection)
            .find_one_by_id_any_store(&mock_stock_line_a().id)
            .unwrap()
            .unwrap();

        assert_eq!(
            stock_line.expiry_date,
            Some(NaiveDate::from_ymd_opt(2025, 12, 31).unwrap())
        );

        // NullableUpdate with None clears the value
        service
            .update_stock_line(
                &context,
                UpdateStockLine {
                    id: mock_stock_line_a().id,
                    expiry_date: Some(NullableUpdate { value: None }),
                    ..Default::default()
                },
            )
            .unwrap();

        let stock_line = StockLineRowRepository::new(&connection)
            .find_one_by_id_any_store(&mock_stock_line_a().id)
            .unwrap()
            .unwrap();

        assert_eq!(stock_line.expiry_date, None);
    }
}
