mod validate;
use validate::validate;

mod generate;
use generate::*;

use chrono::{NaiveDate, Utc};
use repository::{
    ActivityLogType, InvoiceLineRowRepository, InvoiceRow, InvoiceRowRepository, InvoiceStatus,
    LocationMovementRowRepository, RepositoryError, StockLine, StockLineRowRepository, Stocktake,
    StocktakeLine, StocktakeLineRowRepository, StocktakeRowRepository,
    vvm_status::vvm_status_log_row::VVMStatusLogRowRepository,
};

use crate::{
    activity_log::activity_log_entry_with_diff,
    invoice_line::{
        stock_in_line::{InsertStockInLineError, insert_stock_in_line},
        stock_out_line::{InsertStockOutLineError, insert_stock_out_line},
    },
    service_provider::ServiceContext,
    stocktake::query::get_stocktake,
};

#[derive(Debug, Clone, Default)]
pub enum UpdateStocktakeStatus {
    #[default]
    Finalised,
}

#[derive(Default, Debug, Clone)]
pub struct UpdateStocktake {
    pub id: String,
    pub comment: Option<String>,
    pub description: Option<String>,
    pub status: Option<UpdateStocktakeStatus>,
    pub stocktake_date: Option<NaiveDate>,
    pub is_locked: Option<bool>,
    pub counted_by: Option<String>,
    pub verified_by: Option<String>,
}

#[derive(Debug, PartialEq)]
pub enum UpdateStocktakeError {
    DatabaseError(RepositoryError),
    InternalError(String),
    InvalidStore,
    StocktakeDoesNotExist,
    CannotEditFinalised,
    StocktakeIsLocked,
    InsertStockInLineError {
        line_id: String,
        error: InsertStockInLineError,
    },
    InsertStockOutLineError {
        line_id: String,
        error: InsertStockOutLineError,
    },
    /// Stocktakes doesn't contain any lines
    NoLines,
    /// Holds list of affected stock lines
    SnapshotCountCurrentCountMismatch(Vec<StocktakeLine>),
    StockLinesReducedBelowZero(Vec<StockLine>),
}

pub fn update_stocktake(
    ctx: &ServiceContext,
    input: UpdateStocktake,
) -> Result<Stocktake, UpdateStocktakeError> {
    let result = ctx
        .connection
        .transaction_sync(|connection| {
            let stocktake_id = input.id.clone();
            let (existing, stocktake_lines, status_changed) =
                validate(connection, &ctx.store_id, &input)?;
            let result = generate(
                ctx,
                input,
                existing.clone(),
                stocktake_lines,
                status_changed,
            )?;

            // write data to the DB
            let stock_line_repo = StockLineRowRepository::new(connection);
            let stocktake_line_repo = StocktakeLineRowRepository::new(connection);
            let invoice_row_repo = InvoiceRowRepository::new(connection);
            let invoice_line_repo = InvoiceLineRowRepository::new(connection);
            let vvm_status_log_repo = VVMStatusLogRowRepository::new(connection);

            // write updated stock lines (stock line info has changed, but no inventory adjustment)
            for stock_line in result.stock_lines {
                stock_line_repo.upsert_one(&stock_line)?;
            }
            // write inventory adjustment
            if let Some(inventory_addition) = result.inventory_addition.clone() {
                invoice_row_repo.upsert_one(&inventory_addition)?;
            }
            if let Some(inventory_reduction) = result.inventory_reduction.clone() {
                invoice_row_repo.upsert_one(&inventory_reduction)?;
            }
            // write inventory adjustment lines (and update/introduce stock)
            for line in result.inventory_addition_lines {
                let line_id = line.id.clone();
                insert_stock_in_line(ctx, line, None).map_err(|error| {
                    UpdateStocktakeError::InsertStockInLineError { line_id, error }
                })?;
            }
            for line in result.inventory_reduction_lines {
                let line_id = line.id.clone();
                insert_stock_out_line(ctx, line).map_err(|error| {
                    UpdateStocktakeError::InsertStockOutLineError { line_id, error }
                })?;
            }
            // Add inventory adjustment reasons to the invoice lines
            for update_reason in result.inventory_adjustment_reason_updates {
                invoice_line_repo.update_reason_option_id(
                    &update_reason.invoice_line_id,
                    update_reason.reason_option_id,
                )?;
            }
            // write updated stocktake lines (update with stock_line_ids for newly created stock lines)
            for stocktake_line in result.stocktake_lines {
                stocktake_line_repo.upsert_one(&stocktake_line)?;
            }

            // Set inventory adjustment invoices to Verified after all lines have been added
            if let Some(inventory_addition) = result.inventory_addition {
                let verified_addition = InvoiceRow {
                    status: InvoiceStatus::Verified,
                    verified_datetime: Some(Utc::now().naive_utc()),
                    ..inventory_addition
                };
                invoice_row_repo.upsert_one(&verified_addition)?;
            }
            if let Some(inventory_reduction) = result.inventory_reduction {
                let verified_reduction = InvoiceRow {
                    status: InvoiceStatus::Verified,
                    verified_datetime: Some(Utc::now().naive_utc()),
                    ..inventory_reduction
                };
                invoice_row_repo.upsert_one(&verified_reduction)?;
            }

            StocktakeRowRepository::new(connection).upsert_one(&result.stocktake)?;
            // trim uncounted stocktake lines
            if let Some(lines_to_trim) = result.stocktake_lines_to_trim {
                for line in lines_to_trim {
                    stocktake_line_repo.delete(&line.id)?;
                }
            }

            if let Some(location_movements) = result.location_movements {
                let location_movement_repo = LocationMovementRowRepository::new(connection);
                for location_movement in location_movements {
                    location_movement_repo.upsert_one(&location_movement)?;
                }
            }

            for vvm_status_log in result.vvm_status_logs {
                vvm_status_log_repo.upsert_one(&vvm_status_log)?;
            }

            activity_log_entry_with_diff(
                ctx,
                ActivityLogType::StocktakeEdited,
                Some(stocktake_id.to_string()),
                Some(&existing),
                &result.stocktake,
            )?;

            // return the updated stocktake
            let stocktake = get_stocktake(ctx, stocktake_id)?;
            stocktake.ok_or(UpdateStocktakeError::InternalError(
                "Failed to read the just updated stocktake!".to_string(),
            ))
        })
        .map_err(|error| error.to_inner_error())?;
    Ok(result)
}

#[cfg(test)]
mod test {
    use chrono::NaiveDate;
    use repository::{
        ActivityLogType, EqualFilter, InvoiceLineRepository, InvoiceLineRowRepository,
        InvoiceLineType, ItemRow, ItemStoreJoinRow, NameRow, PreferenceRow, StockLineRow,
        StockLineRowRepository, StocktakeLine, StocktakeLineFilter, StocktakeLineRepository,
        StocktakeLineRow, StocktakeLineRowRepository, StocktakeRepository, StocktakeRow,
        StocktakeStatus,
        activity_log::{ActivityLogFilter, ActivityLogRepository},
        mock::{
            MockData, MockDataInserts, mock_campaign_a, mock_donor_b, mock_item_a,
            mock_item_a_variant_1, mock_locked_stocktake, mock_stock_line_a, mock_stock_line_b,
            mock_stocktake_a, mock_stocktake_finalised_without_lines, mock_stocktake_full_edit,
            mock_stocktake_line_a, mock_stocktake_line_new_stock_line,
            mock_stocktake_line_stock_deficit, mock_stocktake_line_stock_surplus,
            mock_stocktake_new_stock_line, mock_stocktake_no_count_change, mock_stocktake_no_lines,
            mock_stocktake_stock_deficit, mock_stocktake_stock_surplus, mock_store_a,
            mock_user_account_a,
        },
        test_db::{setup_all, setup_all_with_data},
    };
    use util::constants::INVENTORY_ADJUSTMENT_NAME_CODE;

    use crate::{
        NullableUpdate,
        service_provider::ServiceProvider,
        stocktake::{
            UpdateStocktakeStatus,
            update::{UpdateStocktake, UpdateStocktakeError},
        },
        stocktake_line::UpdateStocktakeLine,
    };

    #[actix_rt::test]
    async fn update_stocktake() {
        fn mock_stocktake_existing_line() -> StocktakeRow {
            StocktakeRow {
                id: "mock_stocktake_existing_line".to_string(),
                store_id: "store_a".to_string(),
                stocktake_number: 10,
                created_datetime: NaiveDate::from_ymd_opt(2021, 12, 14)
                    .unwrap()
                    .and_hms_milli_opt(12, 33, 0, 0)
                    .unwrap(),
                status: StocktakeStatus::New,
                ..Default::default()
            }
        }

        fn mock_stocktake_line_existing_line() -> StocktakeLineRow {
            StocktakeLineRow {
                id: "mock_stocktake_line_existing_line".to_string(),
                stocktake_id: mock_stocktake_existing_line().id,
                stock_line_id: Some(mock_existing_stock_line().id),
                counted_number_of_packs: Some(20.0),
                snapshot_number_of_packs: 20.0,
                item_id: mock_item_a().id,
                cost_price_per_pack: Some(1.0),
                sell_price_per_pack: Some(2.0),
                ..Default::default()
            }
        }

        fn mock_existing_stock_line() -> StockLineRow {
            StockLineRow {
                id: "existing_stock_a".to_string(),
                item_id: "item_a".to_string(),
                store_id: "store_a".to_string(),
                available_number_of_packs: 20.0,
                pack_size: 1.0,
                cost_price_per_pack: 0.0,
                sell_price_per_pack: 0.0,
                total_number_of_packs: 20.0,
                on_hold: false,
                supplier_id: Some("name_store_b".to_string()),
                ..Default::default()
            }
        }

        fn mock_stocktake_no_counted_packs() -> StocktakeRow {
            StocktakeRow {
                id: "mock_stocktake_no_counted_packs".to_string(),
                store_id: "store_a".to_string(),
                stocktake_number: 20,
                created_datetime: NaiveDate::from_ymd_opt(2024, 12, 14)
                    .unwrap()
                    .and_hms_milli_opt(12, 33, 0, 0)
                    .unwrap(),
                status: StocktakeStatus::New,
                ..Default::default()
            }
        }

        fn mock_stocktake_line_no_counted_packs_line() -> StocktakeLineRow {
            StocktakeLineRow {
                id: "mock_stocktake_line_no_counted_packs_line".to_string(),
                stocktake_id: mock_stocktake_no_counted_packs().id,
                stock_line_id: Some(mock_existing_stock_line_b().id),
                snapshot_number_of_packs: 10.0,
                item_id: mock_item_a().id,
                batch: Some("updated batch name".to_string()),
                counted_number_of_packs: None,
                ..Default::default()
            }
        }

        fn mock_existing_stock_line_b() -> StockLineRow {
            // total_number_of_packs (5.0) deliberately differs from the linked
            // stocktake line's snapshot_number_of_packs (10.0) so finalisation
            // exercises the snapshot-mismatch path on an uncounted line.
            StockLineRow {
                id: "existing_stock_b".to_string(),
                item_id: "item_a".to_string(),
                store_id: "store_a".to_string(),
                available_number_of_packs: 5.0,
                pack_size: 2.0,
                total_number_of_packs: 5.0,
                batch: Some("initial batch name".to_string()),
                ..Default::default()
            }
        }

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_stocktake",
            MockDataInserts::all(),
            MockData {
                stocktakes: vec![
                    mock_stocktake_existing_line(),
                    mock_stocktake_no_counted_packs(),
                ],
                stocktake_lines: vec![
                    mock_stocktake_line_existing_line(),
                    mock_stocktake_line_no_counted_packs_line(),
                ],
                stock_lines: vec![mock_existing_stock_line(), mock_existing_stock_line_b()],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let mut context = service_provider
            .context("invalid".to_string(), "".to_string())
            .unwrap();
        let service = service_provider.stocktake_service;

        // error: InvalidStore
        let existing_stocktake = mock_stocktake_a();
        let error = service
            .update_stocktake(
                &context,
                UpdateStocktake {
                    id: existing_stocktake.id.clone(),
                    ..Default::default()
                },
            )
            .unwrap_err();
        assert_eq!(error, UpdateStocktakeError::InvalidStore);

        // error: StocktakeDoesNotExist
        context.store_id = mock_store_a().id;
        let error = service
            .update_stocktake(
                &context,
                UpdateStocktake {
                    id: "invalid".to_string(),
                    ..Default::default()
                },
            )
            .unwrap_err();
        assert_eq!(error, UpdateStocktakeError::StocktakeDoesNotExist);

        // error: CannotEditFinalised
        let stocktake = mock_stocktake_finalised_without_lines();
        let error = service
            .update_stocktake(
                &context,
                UpdateStocktake {
                    id: stocktake.id,
                    comment: Some("Comment".to_string()),
                    ..Default::default()
                },
            )
            .unwrap_err();
        assert_eq!(error, UpdateStocktakeError::CannotEditFinalised);

        // error: StocktakeIsLocked
        let stocktake = mock_locked_stocktake();
        let error = service
            .update_stocktake(
                &context,
                UpdateStocktake {
                    id: stocktake.id,
                    comment: Some("Comment".to_string()),
                    ..Default::default()
                },
            )
            .unwrap_err();
        assert_eq!(error, UpdateStocktakeError::StocktakeIsLocked);

        // error: SnapshotCountCurrentCountMismatch
        let mut stock_line = mock_stock_line_a();
        stock_line.total_number_of_packs = 5.0;
        StockLineRowRepository::new(&context.connection)
            .upsert_one(&stock_line)
            .unwrap();
        let stocktake = mock_stocktake_a();
        let error = service
            .update_stocktake(
                &context,
                UpdateStocktake {
                    id: stocktake.id,
                    comment: Some("Comment".to_string()),
                    status: Some(UpdateStocktakeStatus::Finalised),
                    ..Default::default()
                },
            )
            .unwrap_err();
        assert_eq!(
            error,
            UpdateStocktakeError::SnapshotCountCurrentCountMismatch(vec![StocktakeLine {
                line: mock_stocktake_line_a(),
                stock_line: Some(stock_line),
                location: None,
                item: mock_item_a(),
                donor: None,
                reason_option: None,
                campaign: None,
            }])
        );

        // error: NoLines
        let stocktake = mock_stocktake_no_lines();
        let error = service
            .update_stocktake(
                &context,
                UpdateStocktake {
                    id: stocktake.id,
                    comment: Some("Comment".to_string()),
                    status: Some(UpdateStocktakeStatus::Finalised),
                    ..Default::default()
                },
            )
            .unwrap_err();
        assert_eq!(error, UpdateStocktakeError::NoLines);

        // success surplus should result in StockIn shipment line
        let stocktake = mock_stocktake_stock_surplus();
        let stocktake_line = mock_stocktake_line_stock_surplus();
        let stock_line = mock_stock_line_b();
        let surplus_amount =
            stocktake_line.counted_number_of_packs.unwrap() - stock_line.total_number_of_packs;

        let result = service
            .update_stocktake(
                &context,
                UpdateStocktake {
                    id: stocktake.id,
                    status: Some(UpdateStocktakeStatus::Finalised),
                    ..Default::default()
                },
            )
            .unwrap();
        let invoice_line = InvoiceLineRowRepository::new(&context.connection)
            .find_many_by_invoice_id(&result.inventory_addition_id.unwrap())
            .unwrap()
            .pop()
            .unwrap();
        assert_eq!(invoice_line.r#type, InvoiceLineType::StockIn);
        assert_eq!(invoice_line.number_of_packs, surplus_amount);
        assert_eq!(result.inventory_reduction_id, None);

        // success deficit should result in StockOut shipment line
        let stocktake = mock_stocktake_stock_deficit();
        let stocktake_line = mock_stocktake_line_stock_deficit();
        let stock_line = mock_stock_line_b();
        let deficit_amount =
            stocktake_line.counted_number_of_packs.unwrap() - stock_line.total_number_of_packs;

        let result = service
            .update_stocktake(
                &context,
                UpdateStocktake {
                    id: stocktake.id,
                    status: Some(UpdateStocktakeStatus::Finalised),
                    ..Default::default()
                },
            )
            .unwrap();
        let invoice_line = InvoiceLineRowRepository::new(&context.connection)
            .find_many_by_invoice_id(&result.inventory_reduction_id.unwrap())
            .unwrap()
            .pop()
            .unwrap();
        assert_eq!(invoice_line.r#type, InvoiceLineType::StockOut);
        assert_eq!(invoice_line.number_of_packs, f64::abs(deficit_amount));
        assert_eq!(result.inventory_addition_id, None);

        // success: no count change should not generate shipment line
        let stocktake = mock_stocktake_no_count_change();
        let invoice_line_count = InvoiceLineRepository::new(&context.connection)
            .count(None)
            .unwrap();
        let result = service
            .update_stocktake(
                &context,
                UpdateStocktake {
                    id: stocktake.id,
                    status: Some(UpdateStocktakeStatus::Finalised),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(
            InvoiceLineRepository::new(&context.connection).count(None),
            Ok(invoice_line_count)
        );
        assert_eq!(result.inventory_addition_id, None);
        assert_eq!(result.inventory_reduction_id, None);

        // success: no changes (not finalised)
        let stocktake = mock_stocktake_a();
        let result = service
            .update_stocktake(
                &context,
                UpdateStocktake {
                    id: stocktake.id,
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(result, mock_stocktake_a());

        // success: Edit and lock
        let stocktake = mock_stocktake_a();
        service
            .update_stocktake(
                &context,
                UpdateStocktake {
                    id: stocktake.id.clone(),
                    is_locked: Some(true),
                    comment: Some("New comment".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();

        assert_eq!(
            StocktakeRepository::new(&connection)
                .find_one_by_id(&stocktake.id)
                .unwrap()
                .unwrap(),
            {
                let mut expected = stocktake.clone();
                expected.is_locked = true;
                expected.comment = Some("New comment".to_string());
                expected
            }
        );

        // success: Edit and un-lock
        let stocktake = mock_stocktake_a();
        service
            .update_stocktake(
                &context,
                UpdateStocktake {
                    id: stocktake.id.clone(),
                    is_locked: Some(false),
                    comment: Some("Comment".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();

        assert_eq!(
            StocktakeRepository::new(&connection)
                .find_one_by_id(&stocktake.id)
                .unwrap()
                .unwrap(),
            {
                let mut expected = stocktake.clone();
                expected.is_locked = false;
                expected.comment = Some("Comment".to_string());
                expected
            }
        );
        // success: all changes (not finalised)
        let stocktake = mock_stocktake_full_edit();
        let result = service
            .update_stocktake(
                &context,
                UpdateStocktake {
                    id: stocktake.id.clone(),
                    comment: Some("comment_1".to_string()),
                    description: Some("description_1".to_string()),
                    status: None,
                    stocktake_date: Some(NaiveDate::from_ymd_opt(2019, 3, 20).unwrap()),
                    is_locked: Some(false),
                    counted_by: Some("user_a".to_string()),
                    verified_by: Some("user_b".to_string()),
                },
            )
            .unwrap();

        assert_eq!(result, {
            let mut expected = stocktake.clone();
            expected.comment = Some("comment_1".to_string());
            expected.description = Some("description_1".to_string());
            expected.stocktake_date = Some(NaiveDate::from_ymd_opt(2019, 3, 20).unwrap());
            expected.is_locked = false;
            expected.counted_by = Some("user_a".to_string());
            expected.verified_by = Some("user_b".to_string());
            expected
        },);

        // success: new stock line
        let stocktake = mock_stocktake_new_stock_line();
        let result = service
            .update_stocktake(
                &context,
                UpdateStocktake {
                    id: stocktake.id.clone(),
                    status: Some(UpdateStocktakeStatus::Finalised),
                    ..Default::default()
                },
            )
            .unwrap();
        let shipment_line = InvoiceLineRowRepository::new(&context.connection)
            .find_many_by_invoice_id(&result.inventory_addition_id.unwrap())
            .unwrap()
            .pop()
            .unwrap();
        let stock_line = StockLineRowRepository::new(&context.connection)
            .find_one_by_id_any_store(&shipment_line.stock_line_id.unwrap())
            .unwrap()
            .unwrap();
        let stocktake_line = mock_stocktake_line_new_stock_line();
        assert_eq!(stock_line.expiry_date, stocktake_line.expiry_date);
        assert_eq!(stock_line.batch, stocktake_line.batch);
        assert_eq!(stock_line.pack_size, stocktake_line.pack_size.unwrap());
        assert_eq!(
            stock_line.cost_price_per_pack,
            stocktake_line.cost_price_per_pack.unwrap()
        );
        assert_eq!(
            stock_line.sell_price_per_pack,
            stocktake_line.sell_price_per_pack.unwrap()
        );
        assert_eq!(stock_line.note, stocktake_line.note);
        assert_eq!(
            stock_line.supplier_id.unwrap(),
            INVENTORY_ADJUSTMENT_NAME_CODE.to_string()
        );
        assert_eq!(stock_line.donor_id, stocktake_line.donor_id);

        // assert stocktake_line has been updated
        let updated_stocktake_line = StocktakeLineRowRepository::new(&context.connection)
            .find_one_by_id(&stocktake_line.id)
            .unwrap()
            .unwrap();
        assert_eq!(updated_stocktake_line.stock_line_id, Some(stock_line.id));

        // success same supplier id
        let result = service
            .update_stocktake(
                &context,
                UpdateStocktake {
                    id: mock_stocktake_existing_line().id.clone(),
                    status: Some(UpdateStocktakeStatus::Finalised),
                    ..Default::default()
                },
            )
            .unwrap();
        let stocktake_line = StocktakeLineRepository::new(&context.connection)
            .query_by_filter(
                StocktakeLineFilter::new()
                    .stocktake_id(EqualFilter::equal_to(result.id.to_string())),
                None,
            )
            .unwrap();
        let stock_line = stocktake_line[0].stock_line.clone().unwrap();
        assert_eq!(stock_line.supplier_id, mock_stock_line_b().supplier_id);

        // success - prunes uncounted lines, and a stale snapshot on an
        // uncounted line does not block finalisation (regression for #11408)
        let result = service
            .update_stocktake(
                &context,
                UpdateStocktake {
                    id: mock_stocktake_no_counted_packs().id.clone(),
                    status: Some(UpdateStocktakeStatus::Finalised),
                    ..Default::default()
                },
            )
            .unwrap();

        let stocktake_line = StocktakeLineRepository::new(&context.connection)
            .query_by_filter(
                StocktakeLineFilter::new()
                    .stocktake_id(EqualFilter::equal_to(result.id.to_string())),
                None,
            )
            .unwrap();

        // line has been pruned, as was counted_number_of_packs = None
        assert_eq!(stocktake_line.len(), 0);

        let stock_line = StockLineRowRepository::new(&context.connection)
            .find_one_by_id_any_store(&mock_existing_stock_line_b().id)
            .unwrap()
            .unwrap();

        // still has initial batch name (was not updated)
        assert_eq!(stock_line.batch, Some("initial batch name".to_string()),);
    }

    #[actix_rt::test]
    async fn update_stocktake_stock_lines_update() {
        let (_, connection, connection_manager, _) = setup_all(
            "update_stocktake_stock_lines_update",
            MockDataInserts::all(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let stocktake_service = service_provider.stocktake_service;
        let stocktake_line_service = service_provider.stocktake_line_service;

        // Donor & item variant updates
        stocktake_line_service
            .update_stocktake_line(
                &context,
                UpdateStocktakeLine {
                    id: mock_stocktake_line_stock_surplus().id.clone(),
                    item_variant_id: Some(NullableUpdate {
                        value: Some(mock_item_a_variant_1().id.clone()),
                    }),
                    donor_id: Some(NullableUpdate {
                        value: Some(mock_donor_b().id.clone()),
                    }),
                    ..Default::default()
                },
            )
            .unwrap();

        let result = stocktake_service
            .update_stocktake(
                &context,
                UpdateStocktake {
                    id: mock_stocktake_stock_surplus().id.clone(),
                    status: Some(UpdateStocktakeStatus::Finalised),
                    ..Default::default()
                },
            )
            .unwrap();

        let stocktake_line = StocktakeLineRepository::new(&connection)
            .query_by_filter(
                StocktakeLineFilter::new()
                    .id(EqualFilter::equal_to(
                        mock_stocktake_line_stock_surplus().id,
                    ))
                    .stocktake_id(EqualFilter::equal_to(result.id.to_string())),
                None,
            )
            .unwrap()
            .pop()
            .unwrap();
        assert_eq!(
            stocktake_line.stock_line.as_ref().unwrap().donor_id,
            Some(mock_donor_b().id.clone())
        );
        assert_eq!(
            stocktake_line.stock_line.as_ref().unwrap().item_variant_id,
            Some(mock_item_a_variant_1().id.clone())
        );
    }

    #[actix_rt::test]
    async fn finalise_stocktake_logs_a_campaign_change() {
        let (_, connection, connection_manager, _) = setup_all(
            "finalise_stocktake_logs_a_campaign_change",
            MockDataInserts::all(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, mock_user_account_a().id.to_string())
            .unwrap();

        service_provider
            .stocktake_line_service
            .update_stocktake_line(
                &context,
                UpdateStocktakeLine {
                    id: mock_stocktake_line_stock_surplus().id.clone(),
                    campaign_id: Some(NullableUpdate {
                        value: Some(mock_campaign_a().id.clone()),
                    }),
                    ..Default::default()
                },
            )
            .unwrap();

        service_provider
            .stocktake_service
            .update_stocktake(
                &context,
                UpdateStocktake {
                    id: mock_stocktake_stock_surplus().id.clone(),
                    status: Some(UpdateStocktakeStatus::Finalised),
                    ..Default::default()
                },
            )
            .unwrap();

        let stock_line_id = StocktakeLineRepository::new(&connection)
            .query_by_filter(
                StocktakeLineFilter::new().id(EqualFilter::equal_to(
                    mock_stocktake_line_stock_surplus().id,
                )),
                None,
            )
            .unwrap()
            .pop()
            .unwrap()
            .line
            .stock_line_id
            .expect("the surplus line counts existing stock");

        let logs = ActivityLogRepository::new(&connection)
            .query_by_filter(
                ActivityLogFilter::new().record_id(EqualFilter::equal_to(stock_line_id)),
            )
            .unwrap();

        let campaign_log = logs
            .iter()
            .find(|l| l.activity_log_row.r#type == ActivityLogType::StockCampaignChange)
            .expect("the campaign change is logged");
        // The trail names the activity, not its id — the entry is read by people
        assert_eq!(
            campaign_log.activity_log_row.changed_to,
            Some(mock_campaign_a().name)
        );
        // The line held no activity before, as the other stock logs write an absent value
        assert_eq!(
            campaign_log.activity_log_row.changed_from,
            Some("-".to_string())
        );
    }

    #[actix_rt::test]
    async fn stocktake_new_line_with_external_authorisation_preference() {
        // Regression test: when the ExternalInboundShipmentLinesMustBeAuthorised preference
        // is enabled, finalising a stocktake with a new stock line should still succeed.
        // Previously, the preference incorrectly blocked stock line creation for inventory
        // additions (not just external inbound shipments), causing a foreign key violation.
        let (_, _, connection_manager, _) = setup_all_with_data(
            "stocktake_new_line_with_external_auth_pref",
            MockDataInserts::all(),
            MockData {
                stocktakes: vec![StocktakeRow {
                    id: "stocktake_ext_auth_test".to_string(),
                    store_id: "store_a".to_string(),
                    stocktake_number: 99,
                    created_datetime: NaiveDate::from_ymd_opt(2021, 12, 14)
                        .unwrap()
                        .and_hms_milli_opt(12, 33, 0, 0)
                        .unwrap(),
                    status: StocktakeStatus::New,
                    ..Default::default()
                }],
                stocktake_lines: vec![StocktakeLineRow {
                    id: "stocktake_line_ext_auth_test".to_string(),
                    stocktake_id: "stocktake_ext_auth_test".to_string(),
                    counted_number_of_packs: Some(10.0),
                    item_id: mock_item_a().id,
                    batch: Some("new_batch".to_string()),
                    pack_size: Some(1.0),
                    cost_price_per_pack: Some(5.0),
                    sell_price_per_pack: Some(10.0),
                    ..Default::default()
                }],
                preferences: vec![PreferenceRow {
                    id: "ext_auth_pref_test".to_string(),
                    key: "external_inbound_shipment_lines_must_be_authorised".to_string(),
                    value: "true".to_string(),
                    store_id: Some("store_a".to_string()),
                }],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.stocktake_service;

        let result = service
            .update_stocktake(
                &context,
                UpdateStocktake {
                    id: "stocktake_ext_auth_test".to_string(),
                    status: Some(UpdateStocktakeStatus::Finalised),
                    ..Default::default()
                },
            )
            .unwrap();

        // Verify the stock line was created
        let shipment_line = InvoiceLineRowRepository::new(&context.connection)
            .find_many_by_invoice_id(&result.inventory_addition_id.unwrap())
            .unwrap()
            .pop()
            .unwrap();
        let stock_line = StockLineRowRepository::new(&context.connection)
            .find_one_by_id_any_store(&shipment_line.stock_line_id.unwrap())
            .unwrap();
        assert!(
            stock_line.is_some(),
            "Stock line should be created for new stocktake line even when ExternalInboundShipmentLinesMustBeAuthorised is enabled"
        );
    }

    #[actix_rt::test]
    async fn finalise_stocktake_with_program_not_visible_to_store() {
        // Regression test for #11600: finalising a stocktake must succeed even when the
        // adjusted stock line carries a program_id that is not visible to this store.
        // This happens in practice when stock was received via an upstream shipment whose
        // program the customer store doesn't have visible — the stocktake should not be
        // blocked by that.
        use repository::mock::mock_immunisation_program_a;

        let stock_line_with_invisible_program = StockLineRow {
            id: "stock_line_invisible_program".to_string(),
            item_id: mock_item_a().id,
            store_id: mock_store_a().id,
            pack_size: 1.0,
            available_number_of_packs: 5.0,
            total_number_of_packs: 5.0,
            program_id: Some(mock_immunisation_program_a().id),
            ..Default::default()
        };

        let stocktake = StocktakeRow {
            id: "stocktake_program_not_visible".to_string(),
            store_id: mock_store_a().id,
            stocktake_number: 100,
            created_datetime: NaiveDate::from_ymd_opt(2024, 1, 1)
                .unwrap()
                .and_hms_milli_opt(0, 0, 0, 0)
                .unwrap(),
            status: StocktakeStatus::New,
            ..Default::default()
        };

        let stocktake_line = StocktakeLineRow {
            id: "stocktake_line_program_not_visible".to_string(),
            stocktake_id: stocktake.id.clone(),
            stock_line_id: Some(stock_line_with_invisible_program.id.clone()),
            item_id: mock_item_a().id,
            // Force inventory addition path (counted > snapshot)
            snapshot_number_of_packs: 5.0,
            counted_number_of_packs: Some(10.0),
            program_id: Some(mock_immunisation_program_a().id),
            ..Default::default()
        };

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "finalise_stocktake_with_program_not_visible_to_store",
            MockDataInserts::all(),
            MockData {
                stock_lines: vec![stock_line_with_invisible_program.clone()],
                stocktakes: vec![stocktake.clone()],
                stocktake_lines: vec![stocktake_line],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();

        let result = service_provider
            .stocktake_service
            .update_stocktake(
                &context,
                UpdateStocktake {
                    id: stocktake.id.clone(),
                    status: Some(UpdateStocktakeStatus::Finalised),
                    ..Default::default()
                },
            )
            .unwrap();

        // The inventory adjustment line should have been created and the resulting stock
        // line should still carry the program_id (we don't strip it, just don't require
        // visibility).
        let inventory_addition_id = result.inventory_addition_id.unwrap();
        let inventory_addition_line = InvoiceLineRepository::new(&connection)
            .query_by_filter(
                repository::InvoiceLineFilter::new()
                    .invoice_id(EqualFilter::equal_to(inventory_addition_id)),
            )
            .unwrap()
            .pop()
            .unwrap();
        assert_eq!(
            inventory_addition_line.invoice_line_row.r#type,
            InvoiceLineType::StockIn
        );
        let updated_stock_line = StockLineRowRepository::new(&connection)
            .find_one_by_id_any_store(&stock_line_with_invisible_program.id)
            .unwrap()
            .unwrap();
        assert_eq!(updated_stock_line.total_number_of_packs, 10.0);
        assert_eq!(
            updated_stock_line.program_id,
            Some(mock_immunisation_program_a().id)
        );
    }

    #[actix_rt::test]
    async fn finalise_stocktake_with_manufacturer_not_visible_to_store() {
        // Regression test for #12672: finalising a stocktake must succeed even when the
        // adjusted stock line carries a manufacturer that is not visible to this store.
        // This happens in practice when the manufacturer is configured centrally (e.g. on
        // an item variant) or inherited from stock — the stocktake should not be blocked
        // by that.
        let invisible_manufacturer = NameRow {
            id: "invisible_manufacturer".to_string(),
            name: "Invisible manufacturer".to_string(),
            code: "invisible_manufacturer".to_string(),
            is_manufacturer: true,
            ..Default::default()
        };

        let stock_line_with_invisible_manufacturer = StockLineRow {
            id: "stock_line_invisible_manufacturer".to_string(),
            item_id: mock_item_a().id,
            store_id: mock_store_a().id,
            pack_size: 1.0,
            available_number_of_packs: 5.0,
            total_number_of_packs: 5.0,
            manufacturer_id: Some(invisible_manufacturer.id.clone()),
            ..Default::default()
        };

        let stocktake = StocktakeRow {
            id: "stocktake_manufacturer_not_visible".to_string(),
            store_id: mock_store_a().id,
            stocktake_number: 101,
            created_datetime: NaiveDate::from_ymd_opt(2024, 1, 1)
                .unwrap()
                .and_hms_milli_opt(0, 0, 0, 0)
                .unwrap(),
            status: StocktakeStatus::New,
            ..Default::default()
        };

        let stocktake_line = StocktakeLineRow {
            id: "stocktake_line_manufacturer_not_visible".to_string(),
            stocktake_id: stocktake.id.clone(),
            stock_line_id: Some(stock_line_with_invisible_manufacturer.id.clone()),
            item_id: mock_item_a().id,
            // Force inventory addition path (counted > snapshot)
            snapshot_number_of_packs: 5.0,
            counted_number_of_packs: Some(10.0),
            manufacturer_id: Some(invisible_manufacturer.id.clone()),
            ..Default::default()
        };

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "finalise_stocktake_with_manufacturer_not_visible_to_store",
            MockDataInserts::all(),
            MockData {
                names: vec![invisible_manufacturer.clone()],
                stock_lines: vec![stock_line_with_invisible_manufacturer.clone()],
                stocktakes: vec![stocktake.clone()],
                stocktake_lines: vec![stocktake_line],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();

        let result = service_provider
            .stocktake_service
            .update_stocktake(
                &context,
                UpdateStocktake {
                    id: stocktake.id.clone(),
                    status: Some(UpdateStocktakeStatus::Finalised),
                    ..Default::default()
                },
            )
            .unwrap();

        // The inventory adjustment line should have been created and the resulting stock
        // line should still carry the manufacturer (we don't strip it, just don't require
        // visibility).
        assert!(result.inventory_addition_id.is_some());
        let updated_stock_line = StockLineRowRepository::new(&connection)
            .find_one_by_id_any_store(&stock_line_with_invisible_manufacturer.id)
            .unwrap()
            .unwrap();
        assert_eq!(updated_stock_line.total_number_of_packs, 10.0);
        assert_eq!(
            updated_stock_line.manufacturer_id,
            Some(invisible_manufacturer.id)
        );
    }

    /// Regression test for the concurrent-finalisation race: two users in the same store
    /// finalising the same stocktake at the same time must result in exactly one success and one
    /// `CannotEditFinalised` error, with the inventory adjustment applied only once.
    ///
    /// Postgres-only: under Postgres' default READ COMMITTED isolation both transactions could
    /// otherwise read `status = New` and both commit. SQLite serialises writers via
    /// `BEGIN IMMEDIATE`, so the interleaving can't occur there and the test wouldn't exercise the
    /// race.
    #[cfg(feature = "postgres")]
    #[actix_rt::test]
    async fn finalise_stocktake_concurrent_only_one_succeeds() {
        use std::sync::{Arc, Barrier};

        let stock_line = StockLineRow {
            id: "stock_line_concurrent_finalise".to_string(),
            item_id: mock_item_a().id,
            store_id: mock_store_a().id,
            pack_size: 1.0,
            available_number_of_packs: 5.0,
            total_number_of_packs: 5.0,
            ..Default::default()
        };

        let stocktake = StocktakeRow {
            id: "stocktake_concurrent_finalise".to_string(),
            store_id: mock_store_a().id,
            stocktake_number: 200,
            created_datetime: NaiveDate::from_ymd_opt(2024, 1, 1)
                .unwrap()
                .and_hms_opt(0, 0, 0)
                .unwrap(),
            status: StocktakeStatus::New,
            ..Default::default()
        };

        // Counted (10) > snapshot (5) => inventory addition, bringing the stock line to 10 packs.
        let stocktake_line = StocktakeLineRow {
            id: "stocktake_line_concurrent_finalise".to_string(),
            stocktake_id: stocktake.id.clone(),
            stock_line_id: Some(stock_line.id.clone()),
            item_id: mock_item_a().id,
            snapshot_number_of_packs: 5.0,
            counted_number_of_packs: Some(10.0),
            ..Default::default()
        };

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "finalise_stocktake_concurrent_only_one_succeeds",
            MockDataInserts::all(),
            MockData {
                stock_lines: vec![stock_line.clone()],
                stocktakes: vec![stocktake.clone()],
                stocktake_lines: vec![stocktake_line],
                ..Default::default()
            },
        )
        .await;

        let service_provider = Arc::new(ServiceProvider::new(connection_manager));
        let barrier = Arc::new(Barrier::new(2));

        let handles: Vec<_> = (0..2)
            .map(|_| {
                let service_provider = service_provider.clone();
                let barrier = barrier.clone();
                let stocktake_id = stocktake.id.clone();
                std::thread::spawn(move || {
                    // Each thread gets its own DB connection (and therefore its own transaction).
                    let context = service_provider
                        .context(mock_store_a().id, "".to_string())
                        .unwrap();
                    // Release both threads as close together as possible to exercise the race.
                    barrier.wait();
                    service_provider.stocktake_service.update_stocktake(
                        &context,
                        UpdateStocktake {
                            id: stocktake_id,
                            status: Some(UpdateStocktakeStatus::Finalised),
                            ..Default::default()
                        },
                    )
                })
            })
            .collect();

        let results: Vec<_> = handles
            .into_iter()
            .map(|handle| handle.join().unwrap())
            .collect();

        let successes = results.iter().filter(|result| result.is_ok()).count();
        let already_finalised_errors = results
            .iter()
            .filter(|result| matches!(result, Err(UpdateStocktakeError::CannotEditFinalised)))
            .count();

        assert_eq!(
            successes, 1,
            "exactly one concurrent finalisation should succeed, got: {results:?}"
        );
        assert_eq!(
            already_finalised_errors, 1,
            "the losing finalisation should be rejected as already finalised, got: {results:?}"
        );

        // Stocktake finalised exactly once.
        let finalised = StocktakeRepository::new(&connection)
            .find_one_by_id(&stocktake.id)
            .unwrap()
            .unwrap();
        assert_eq!(finalised.status, StocktakeStatus::Finalised);

        // Inventory adjustment applied exactly once: 5 -> 10 packs (not 15).
        let adjusted_stock_line = StockLineRowRepository::new(&connection)
            .find_one_by_id_any_store(&stock_line.id)
            .unwrap()
            .unwrap();
        assert_eq!(adjusted_stock_line.total_number_of_packs, 10.0);
    }

    #[actix_rt::test]
    async fn finalise_stocktake_new_stock_takes_default_sell_price() {
        // The store's default sell price is 50.00 for a pack of 10
        let item = ItemRow {
            id: "stocktake_default_price_item".to_string(),
            name: "Stocktake default price item".to_string(),
            code: "stocktake_default_price_item".to_string(),
            default_pack_size: 10.0,
            ..Default::default()
        };
        let item_store_join = ItemStoreJoinRow {
            id: "stocktake_default_price_item_store_a".to_string(),
            item_id: item.id.clone(),
            store_id: mock_store_a().id,
            default_sell_price_per_pack: 50.0,
            ..Default::default()
        };

        let stocktake = StocktakeRow {
            id: "stocktake_default_sell_price".to_string(),
            store_id: mock_store_a().id,
            stocktake_number: 102,
            created_datetime: NaiveDate::from_ymd_opt(2024, 1, 1)
                .unwrap()
                .and_hms_milli_opt(0, 0, 0, 0)
                .unwrap(),
            status: StocktakeStatus::New,
            ..Default::default()
        };
        // No sell price given, as for a line from a master list
        let no_price_line = StocktakeLineRow {
            id: "stocktake_line_no_sell_price".to_string(),
            stocktake_id: stocktake.id.clone(),
            item_id: item.id.clone(),
            pack_size: Some(5.0),
            counted_number_of_packs: Some(2.0),
            sell_price_per_pack: None,
            ..Default::default()
        };
        // A price that was entered is kept, 0 included
        let zero_price_line = StocktakeLineRow {
            id: "stocktake_line_zero_sell_price".to_string(),
            stocktake_id: stocktake.id.clone(),
            item_id: item.id.clone(),
            pack_size: Some(10.0),
            counted_number_of_packs: Some(1.0),
            sell_price_per_pack: Some(0.0),
            ..Default::default()
        };
        let typed_price_line = StocktakeLineRow {
            id: "stocktake_line_typed_sell_price".to_string(),
            stocktake_id: stocktake.id.clone(),
            item_id: item.id.clone(),
            pack_size: Some(10.0),
            counted_number_of_packs: Some(1.0),
            sell_price_per_pack: Some(12.0),
            ..Default::default()
        };

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "finalise_stocktake_new_stock_takes_default_sell_price",
            MockDataInserts::all(),
            MockData {
                items: vec![item.clone()],
                item_store_joins: vec![item_store_join],
                stocktakes: vec![stocktake.clone()],
                stocktake_lines: vec![
                    no_price_line.clone(),
                    zero_price_line.clone(),
                    typed_price_line.clone(),
                ],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();

        service_provider
            .stocktake_service
            .update_stocktake(
                &context,
                UpdateStocktake {
                    id: stocktake.id.clone(),
                    status: Some(UpdateStocktakeStatus::Finalised),
                    ..Default::default()
                },
            )
            .unwrap();

        let sell_price_of = |stocktake_line_id: &str| {
            let stock_line_id = StocktakeLineRowRepository::new(&connection)
                .find_one_by_id(stocktake_line_id)
                .unwrap()
                .unwrap()
                .stock_line_id
                .unwrap();
            StockLineRowRepository::new(&connection)
                .find_one_by_id_any_store(&stock_line_id)
                .unwrap()
                .unwrap()
                .sell_price_per_pack
        };

        // 50.00 for a pack of 10 is 25.00 for a pack of 5
        assert_eq!(sell_price_of(&no_price_line.id), 25.0);
        assert_eq!(sell_price_of(&zero_price_line.id), 0.0);
        assert_eq!(sell_price_of(&typed_price_line.id), 12.0);
    }

    // covers: OMS-REG-INV-04.23
    #[actix_rt::test]
    async fn finalise_stocktake_adjusts_an_inactive_items_stock() {
        let item = ItemRow {
            id: "stocktake_inactive_item".to_string(),
            name: "Stocktake inactive item".to_string(),
            code: "stocktake_inactive_item".to_string(),
            default_pack_size: 1.0,
            is_active: false,
            ..Default::default()
        };
        let stock = |id: &str| StockLineRow {
            id: id.to_string(),
            item_id: item.id.clone(),
            store_id: mock_store_a().id,
            pack_size: 1.0,
            available_number_of_packs: 5.0,
            total_number_of_packs: 5.0,
            ..Default::default()
        };
        let stocktake = StocktakeRow {
            id: "stocktake_inactive_item".to_string(),
            store_id: mock_store_a().id,
            stocktake_number: 103,
            status: StocktakeStatus::New,
            ..Default::default()
        };
        let line =
            |id: &str, stock_line_id: Option<&str>, snapshot: f64, counted: f64| StocktakeLineRow {
                id: id.to_string(),
                stocktake_id: stocktake.id.clone(),
                stock_line_id: stock_line_id.map(str::to_string),
                item_id: item.id.clone(),
                item_name: item.name.clone(),
                pack_size: Some(1.0),
                snapshot_number_of_packs: snapshot,
                counted_number_of_packs: Some(counted),
                ..Default::default()
            };
        let (_, connection, connection_manager, _) = setup_all_with_data(
            "finalise_stocktake_adjusts_an_inactive_items_stock",
            MockDataInserts::all(),
            MockData {
                items: vec![item.clone()],
                stock_lines: vec![stock("inactive_surplus"), stock("inactive_deficit")],
                stocktakes: vec![stocktake.clone()],
                stocktake_lines: vec![
                    line("surplus_line", Some("inactive_surplus"), 5.0, 8.0),
                    line("deficit_line", Some("inactive_deficit"), 5.0, 3.0),
                    line("new_batch_line", None, 0.0, 2.0),
                ],
                ..Default::default()
            },
        )
        .await;
        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();

        service_provider
            .stocktake_service
            .update_stocktake(
                &context,
                UpdateStocktake {
                    id: stocktake.id.clone(),
                    status: Some(UpdateStocktakeStatus::Finalised),
                    ..Default::default()
                },
            )
            .unwrap();

        let packs = |stock_line_id: &str| {
            StockLineRowRepository::new(&connection)
                .find_one_by_id_any_store(stock_line_id)
                .unwrap()
                .unwrap()
                .total_number_of_packs
        };
        assert_eq!(packs("inactive_surplus"), 8.0);
        assert_eq!(packs("inactive_deficit"), 3.0);
        let new_batch = StocktakeLineRowRepository::new(&connection)
            .find_one_by_id("new_batch_line")
            .unwrap()
            .unwrap()
            .stock_line_id
            .unwrap();
        assert_eq!(packs(&new_batch), 2.0);
    }
}
