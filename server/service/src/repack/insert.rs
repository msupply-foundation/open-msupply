use super::{
    generate::{GenerateRepack, generate},
    validate,
};
use crate::{activity_log::activity_log_entry_with_diff, service_provider::ServiceContext};
use repository::{
    ActivityLogRowRepository, ActivityLogType, EqualFilter, Invoice, InvoiceFilter,
    InvoiceLineRowRepository, InvoiceRepository, InvoiceRowRepository,
    LocationMovementRowRepository, RepositoryError, StockLine, StockLineRow,
    StockLineRowRepository, StorageConnection,
};

#[derive(Default)]
pub struct InsertRepack {
    pub stock_line_id: String,
    pub number_of_packs: f64,
    pub new_pack_size: f64,
    pub new_location_id: Option<String>,
    pub comment: Option<String>,
}

#[derive(Debug, PartialEq)]
pub enum InsertRepackError {
    StockLineDoesNotExist,
    NotThisStoreStockLine,
    CannotHaveFractionalPack,
    LocationDoesNotExist,
    NewlyCreatedInvoiceDoesNotExist,
    StockLineReducedBelowZero(StockLine),
    DatabaseError(RepositoryError),
    InternalError(String),
}

pub fn insert_repack(
    ctx: &ServiceContext,
    input: InsertRepack,
) -> Result<Invoice, InsertRepackError> {
    let result = ctx
        .connection
        .transaction_sync(|connection| {
            let stock_line = validate(connection, &ctx.store_id, &input)?;
            insert_repack_from_stock_line(ctx, connection, stock_line, input)
        })
        .map_err(|error| error.to_inner_error())?;

    Ok(result.invoice)
}

pub(crate) struct RepackStockLineResult {
    pub invoice: Invoice,
    pub new_stock_line_id: String,
}

/// Persists a repack: updated source + new stock line, repack invoice + lines,
/// optional location movement and activity logs.
/// Validation is the caller's responsibility: insert_repack runs repack validation,
/// while stock relocation runs its own line validation (which allows fractional packs).
/// Must be called within a transaction.
pub(crate) fn insert_repack_from_stock_line(
    ctx: &ServiceContext,
    connection: &StorageConnection,
    stock_line: StockLine,
    input: InsertRepack,
) -> Result<RepackStockLineResult, InsertRepackError> {
    let GenerateRepack {
        repack_invoice,
        repack_invoice_lines,
        stock_lines,
        location_movement,
        activity_log,
    } = generate(ctx, stock_line, input)?;

    // generate() contract: stock_lines[0] = updated source, stock_lines[1] = new line
    let new_stock_line_id = stock_lines[1].id.clone();

    let stock_line_repo = StockLineRowRepository::new(connection);

    for line in stock_lines.clone() {
        stock_line_repo.upsert_one(&line)?;
    }

    let invoice_repo = InvoiceRowRepository::new(connection);
    invoice_repo.upsert_one(&repack_invoice)?;

    let invoice_line_repo = InvoiceLineRowRepository::new(connection);
    for line in repack_invoice_lines {
        invoice_line_repo.upsert_one(&line)?;
    }

    if let Some(movement) = location_movement {
        LocationMovementRowRepository::new(connection).upsert_one(&movement)?;
    }

    ActivityLogRowRepository::new(connection).insert_one(&activity_log)?;
    // log changes to old stock line too
    activity_log_entry_with_diff(
        ctx,
        ActivityLogType::Repack,
        Some(stock_lines[0].id.clone()),
        None::<&StockLineRow>,
        &stock_lines[1],
    )?;

    let invoice = InvoiceRepository::new(connection)
        .query_by_filter(
            InvoiceFilter::new()
                .id(EqualFilter::equal_to(repack_invoice.id.to_string()))
                .store_id(EqualFilter::equal_to(ctx.store_id.to_string())),
        )?
        .pop()
        .ok_or(InsertRepackError::NewlyCreatedInvoiceDoesNotExist)?;

    Ok(RepackStockLineResult {
        invoice,
        new_stock_line_id,
    })
}

impl From<RepositoryError> for InsertRepackError {
    fn from(error: RepositoryError) -> Self {
        InsertRepackError::DatabaseError(error)
    }
}

#[cfg(test)]
mod test {
    use crate::service_provider::ServiceProvider;
    use repository::{
        ActivityLogRow, ActivityLogType, EqualFilter, InvoiceFilter, InvoiceLineFilter,
        InvoiceLineRepository, InvoiceLineRow, InvoiceLineType, InvoiceRepository,
        InvoiceRowRepository, InvoiceType, ItemRow, LocationMovementRow, StockLineFilter,
        StockLineRepository, StockLineRow, StorageConnection,
        activity_log::{ActivityLog, ActivityLogFilter, ActivityLogRepository},
        location_movement::{LocationMovement, LocationMovementFilter, LocationMovementRepository},
        mock::{
            MockData, MockDataInserts, mock_campaign_a, mock_item_b_lines, mock_location_1,
            mock_location_in_another_store, mock_stock_line_a, mock_stock_line_b,
            mock_stock_line_ci_c, mock_stock_line_si_d, mock_store_a, mock_store_c,
            mock_user_account_a, stock_line_with_volume,
        },
        test_db::{setup_all, setup_all_with_data},
    };

    use super::{InsertRepack, InsertRepackError};
    type ServiceError = InsertRepackError;

    #[actix_rt::test]
    async fn insert_repack_errors() {
        let (_, connection, connection_manager, _) =
            setup_all("insert_repack_errors", MockDataInserts::all()).await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, mock_user_account_a().id.to_string())
            .unwrap();
        let service = service_provider.repack_service;

        // StockLineDoesNotExist
        assert_eq!(
            service.insert_repack(
                &context,
                InsertRepack {
                    stock_line_id: "invalid".to_string(),
                    ..Default::default()
                }
            ),
            Err(ServiceError::StockLineDoesNotExist)
        );

        // NotThisStoreStockLine
        assert_eq!(
            service.insert_repack(
                &context,
                InsertRepack {
                    stock_line_id: mock_item_b_lines()[0].id.clone(),
                    ..Default::default()
                }
            ),
            Err(ServiceError::NotThisStoreStockLine)
        );

        // CannotHaveFractionalPack
        assert_eq!(
            service.insert_repack(
                &context,
                InsertRepack {
                    stock_line_id: mock_stock_line_a().id.clone(),
                    number_of_packs: 9.0,
                    new_pack_size: 2.0,
                    ..Default::default()
                }
            ),
            Err(ServiceError::CannotHaveFractionalPack)
        );

        // StockLineReducedBelowZero
        let stock_line = StockLineRepository::new(&connection)
            .query_by_filter(
                StockLineFilter::new().id(EqualFilter::equal_to(mock_stock_line_b().id)),
                None,
            )
            .unwrap()
            .pop()
            .unwrap();
        assert_eq!(
            service.insert_repack(
                &context,
                InsertRepack {
                    stock_line_id: mock_stock_line_b().id.clone(),
                    number_of_packs: 40.0,
                    new_pack_size: 2.0,
                    ..Default::default()
                }
            ),
            Err(ServiceError::StockLineReducedBelowZero(stock_line))
        );
    }

    #[actix_rt::test]
    async fn insert_repack_into_another_store_location() {
        let (_, connection, connection_manager, _) = setup_all(
            "insert_repack_into_another_store_location",
            MockDataInserts::all(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, mock_user_account_a().id.to_string())
            .unwrap();
        let repack_count = || {
            InvoiceRepository::new(&connection)
                .count(Some(
                    InvoiceFilter::new()
                        .store_id(EqualFilter::equal_to(mock_store_a().id))
                        .r#type(InvoiceType::Repack.equal_to()),
                ))
                .unwrap()
        };
        let repacks_before = repack_count();
        let store_stock_lines = || {
            StockLineRepository::new(&connection)
                .query_by_filter(
                    StockLineFilter::new().store_id(EqualFilter::equal_to(mock_store_a().id)),
                    None,
                )
                .unwrap()
        };
        let stock_lines_before = store_stock_lines();

        // LocationDoesNotExist: store B's location
        assert_eq!(
            service_provider.repack_service.insert_repack(
                &context,
                InsertRepack {
                    stock_line_id: mock_stock_line_a().id,
                    number_of_packs: 2.0,
                    new_pack_size: 2.0,
                    new_location_id: Some(mock_location_in_another_store().id),
                    ..Default::default()
                }
            ),
            Err(ServiceError::LocationDoesNotExist)
        );

        // No stock was moved or added
        assert_eq!(store_stock_lines(), stock_lines_before);
        assert!(
            StockLineRepository::new(&connection)
                .query_by_filter(
                    StockLineFilter::new()
                        .location_id(EqualFilter::equal_to(mock_location_in_another_store().id)),
                    None,
                )
                .unwrap()
                .is_empty()
        );
        assert_eq!(repack_count(), repacks_before);
    }

    #[actix_rt::test]
    async fn insert_repack_carries_campaign_and_program() {
        let tagged = StockLineRow {
            id: "tagged_stock_line".to_string(),
            item_id: "item_a".to_string(),
            store_id: mock_store_a().id.clone(),
            pack_size: 10.0,
            available_number_of_packs: 50.0,
            total_number_of_packs: 50.0,
            campaign_id: Some(mock_campaign_a().id.clone()),
            program_id: Some("missing_program".to_string()),
            ..Default::default()
        };

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "insert_repack_carries_campaign_and_program",
            MockDataInserts::all(),
            MockData {
                stock_lines: vec![tagged.clone()],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, mock_user_account_a().id.to_string())
            .unwrap();

        let repack = service_provider
            .repack_service
            .insert_repack(
                &context,
                InsertRepack {
                    stock_line_id: tagged.id.clone(),
                    number_of_packs: 10.0,
                    new_pack_size: 5.0,
                    ..Default::default()
                },
            )
            .unwrap();

        let new_line = InvoiceLineRepository::new(&connection)
            .query_by_filter(
                InvoiceLineFilter::new()
                    .invoice_id(EqualFilter::equal_to(repack.invoice_row.id.clone())),
            )
            .unwrap()
            .into_iter()
            .find(|l| l.invoice_line_row.r#type == InvoiceLineType::StockIn)
            .and_then(|l| l.stock_line_option)
            .expect("the repack creates a new stock line");

        assert_ne!(new_line.id, tagged.id);
        assert_eq!(new_line.campaign_id, tagged.campaign_id);
        assert_eq!(new_line.program_id, tagged.program_id);
    }

    // covers: OMS-REG-SMV-08.32
    #[actix_rt::test]
    async fn insert_repack_of_an_inactive_items_stock() {
        let inactive = ItemRow {
            id: "repack_inactive_item".to_string(),
            code: "repack_inactive_item".to_string(),
            name: "Repack inactive item".to_string(),
            default_pack_size: 1.0,
            is_active: false,
            ..Default::default()
        };
        let stock = StockLineRow {
            id: "repack_inactive_stock".to_string(),
            item_id: inactive.id.clone(),
            store_id: mock_store_a().id,
            pack_size: 10.0,
            available_number_of_packs: 5.0,
            total_number_of_packs: 5.0,
            ..Default::default()
        };
        let (_, connection, connection_manager, _) = setup_all_with_data(
            "insert_repack_of_an_inactive_items_stock",
            MockDataInserts::all(),
            MockData {
                items: vec![inactive],
                stock_lines: vec![stock.clone()],
                ..Default::default()
            },
        )
        .await;
        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, mock_user_account_a().id)
            .unwrap();

        service_provider
            .repack_service
            .insert_repack(
                &context,
                InsertRepack {
                    stock_line_id: stock.id.clone(),
                    number_of_packs: 2.0,
                    new_pack_size: 5.0,
                    ..Default::default()
                },
            )
            .unwrap();

        let repacked = StockLineRepository::new(&connection)
            .query_by_filter(
                StockLineFilter::new().id(EqualFilter::equal_to(stock.id.clone())),
                None,
            )
            .unwrap()
            .pop()
            .unwrap();
        assert_eq!(repacked.stock_line_row.total_number_of_packs, 3.0);
    }

    #[actix_rt::test]
    async fn insert_repack_success() {
        struct SortedInvoiceAndStock {
            in_line: InvoiceLineRow,
            out_line: InvoiceLineRow,
            updated_stock: StockLineRow,
            new_stock: StockLineRow,
        }

        let stock_line_a = StockLineRow {
            id: "stock_line_a".to_string(),
            item_id: "item_a".to_string(),
            store_id: mock_store_a().id.clone(),
            pack_size: 5.0,
            cost_price_per_pack: 0.20,
            sell_price_per_pack: 0.50,
            available_number_of_packs: 100.0,
            total_number_of_packs: 100.0,
            ..Default::default()
        };

        fn sort_invoice_lines(
            connection: &StorageConnection,
            invoice_id: &str,
        ) -> SortedInvoiceAndStock {
            let invoice_lines = InvoiceLineRepository::new(connection)
                .query_by_filter(
                    InvoiceLineFilter::new()
                        .invoice_id(EqualFilter::equal_to(invoice_id.to_string())),
                )
                .unwrap();

            let (in_line, out_line) =
                if invoice_lines[0].invoice_line_row.r#type == InvoiceLineType::StockIn {
                    (invoice_lines[0].clone(), invoice_lines[1].clone())
                } else {
                    (invoice_lines[1].clone(), invoice_lines[0].clone())
                };

            let (new_stock, updated_stock) = (
                in_line.stock_line_option.clone().unwrap(),
                out_line.stock_line_option.clone().unwrap(),
            );

            SortedInvoiceAndStock {
                in_line: in_line.invoice_line_row,
                out_line: out_line.invoice_line_row,
                updated_stock,
                new_stock,
            }
        }

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "insert_repack_success",
            MockDataInserts::all(),
            MockData {
                stock_lines: vec![stock_line_a.clone()],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let mut context = service_provider
            .context(mock_store_a().id, mock_user_account_a().id.to_string())
            .unwrap();
        let service = service_provider.repack_service;

        let invoice_repo = InvoiceRowRepository::new(&connection);

        // Repack increase where stock pack size == one
        let increased_pack_size = service
            .insert_repack(
                &context,
                InsertRepack {
                    stock_line_id: mock_stock_line_a().id.clone(),
                    number_of_packs: 8.0,
                    new_pack_size: 2.0,
                    ..Default::default()
                },
            )
            .unwrap();

        let invoice = invoice_repo
            .find_one_by_id(&increased_pack_size.invoice_row.id)
            .unwrap()
            .unwrap();

        let SortedInvoiceAndStock {
            in_line,
            out_line,
            updated_stock,
            new_stock,
        } = sort_invoice_lines(&connection, &invoice.id);

        // Check invoice lines have been generated correctly
        assert_eq!(
            in_line,
            InvoiceLineRow {
                id: in_line.id.clone(),
                invoice_id: invoice.id.clone(),
                item_id: "item_a".to_string(),
                item_name: "Item A".to_string(),
                item_code: "item_a_code".to_string(),
                stock_line_id: Some(new_stock.id.clone()),
                location_id: mock_stock_line_a().location_id,
                batch: mock_stock_line_a().batch,
                expiry_date: mock_stock_line_a().expiry_date,
                pack_size: 2.0,
                cost_price_per_pack: mock_stock_line_a().cost_price_per_pack * 2.0,
                sell_price_per_pack: mock_stock_line_a().sell_price_per_pack * 2.0,
                total_before_tax: (mock_stock_line_a().cost_price_per_pack * 2.0) * 4.0,
                total_after_tax: (mock_stock_line_a().cost_price_per_pack * 2.0) * 4.0,
                r#type: InvoiceLineType::StockIn,
                number_of_packs: 4.0,
                ..Default::default()
            }
        );
        assert_eq!(
            out_line,
            InvoiceLineRow {
                id: out_line.id.clone(),
                invoice_id: invoice.id.clone(),
                item_id: mock_stock_line_a().item_id,
                item_name: "Item A".to_string(),
                item_code: "item_a_code".to_string(),
                stock_line_id: Some(mock_stock_line_a().id),
                location_id: mock_stock_line_a().location_id,
                batch: mock_stock_line_a().batch,
                expiry_date: mock_stock_line_a().expiry_date,
                pack_size: mock_stock_line_a().pack_size,
                cost_price_per_pack: mock_stock_line_a().cost_price_per_pack,
                sell_price_per_pack: mock_stock_line_a().sell_price_per_pack,
                total_after_tax: mock_stock_line_a().cost_price_per_pack * 8.0,
                total_before_tax: mock_stock_line_a().cost_price_per_pack * 8.0,
                r#type: InvoiceLineType::StockOut,
                number_of_packs: 8.0,
                ..Default::default()
            }
        );

        // Check stock lines have been generated correctly
        assert_eq!(
            new_stock,
            StockLineRow {
                id: new_stock.id.clone(),
                item_id: mock_stock_line_a().item_id,
                store_id: mock_stock_line_a().store_id,
                supplier_id: mock_stock_line_a().supplier_id,
                available_number_of_packs: 4.0,
                total_number_of_packs: 4.0,
                pack_size: 2.0,
                cost_price_per_pack: mock_stock_line_a().cost_price_per_pack * 2.0,
                sell_price_per_pack: mock_stock_line_a().sell_price_per_pack * 2.0,
                ..Default::default()
            }
        );
        assert_eq!(
            updated_stock,
            StockLineRow {
                available_number_of_packs: mock_stock_line_a().available_number_of_packs - 8.0,
                total_number_of_packs: mock_stock_line_a().total_number_of_packs - 8.0,
                ..mock_stock_line_a()
            }
        );

        // Repack increase where size != 1
        let increased_pack_size = service
            .insert_repack(
                &context,
                InsertRepack {
                    stock_line_id: stock_line_a.id.clone(),
                    number_of_packs: 6.0,
                    new_pack_size: 6.0,
                    ..Default::default()
                },
            )
            .unwrap();

        let invoice = invoice_repo
            .find_one_by_id(&increased_pack_size.invoice_row.id)
            .unwrap()
            .unwrap();

        let SortedInvoiceAndStock {
            in_line: _,
            out_line: _,
            updated_stock,
            new_stock,
        } = sort_invoice_lines(&connection, &invoice.id);

        let difference = 6.0 / stock_line_a.pack_size as f64;

        assert_eq!(
            new_stock,
            StockLineRow {
                id: new_stock.id.clone(),
                available_number_of_packs: 5.0,
                total_number_of_packs: 5.0,
                pack_size: 6.0,
                cost_price_per_pack: stock_line_a.cost_price_per_pack * difference,
                sell_price_per_pack: stock_line_a.sell_price_per_pack * difference,
                ..stock_line_a.clone()
            }
        );
        assert_eq!(
            updated_stock,
            StockLineRow {
                available_number_of_packs: 94.0,
                total_number_of_packs: 94.0,
                ..stock_line_a
            }
        );

        // Repack all
        let repack_all = service
            .insert_repack(
                &context,
                InsertRepack {
                    stock_line_id: mock_stock_line_a().id.clone(),
                    number_of_packs: 22.0,
                    new_pack_size: 11.0,
                    ..Default::default()
                },
            )
            .unwrap();

        let invoice = invoice_repo
            .find_one_by_id(&repack_all.invoice_row.id)
            .unwrap()
            .unwrap();

        let SortedInvoiceAndStock {
            in_line: _,
            out_line: _,
            updated_stock,
            new_stock,
        } = sort_invoice_lines(&connection, &invoice.id);

        let difference = 11.0 / mock_stock_line_a().pack_size as f64;

        assert_eq!(
            new_stock,
            StockLineRow {
                id: new_stock.id.clone(),
                available_number_of_packs: 2.0,
                total_number_of_packs: 2.0,
                pack_size: 11.0,
                cost_price_per_pack: mock_stock_line_a().cost_price_per_pack * difference,
                sell_price_per_pack: mock_stock_line_a().sell_price_per_pack * difference,
                ..mock_stock_line_a()
            }
        );
        assert_eq!(
            updated_stock,
            StockLineRow {
                available_number_of_packs: 0.0,
                total_number_of_packs: 10.0,
                ..mock_stock_line_a()
            }
        );

        // Repack stock line to one
        let decreased_pack_size_to_one = service
            .insert_repack(
                &context,
                InsertRepack {
                    stock_line_id: mock_stock_line_si_d()[1].id.clone(),
                    number_of_packs: 1.0,
                    new_pack_size: 1.0,
                    ..Default::default()
                },
            )
            .unwrap();

        let invoice = invoice_repo
            .find_one_by_id(&decreased_pack_size_to_one.invoice_row.id)
            .unwrap()
            .unwrap();

        let SortedInvoiceAndStock {
            in_line: _,
            out_line: _,
            updated_stock,
            new_stock,
        } = sort_invoice_lines(&connection, &invoice.id);

        assert_eq!(
            {
                let mut s = new_stock.clone();
                s.sell_price_per_pack =
                    (mock_stock_line_si_d()[1].sell_price_per_pack / 3.0).round();
                s
            },
            StockLineRow {
                id: new_stock.id.clone(),
                available_number_of_packs: 3.0,
                total_number_of_packs: 3.0,
                pack_size: 1.0,
                cost_price_per_pack: mock_stock_line_si_d()[1].cost_price_per_pack / 3.0,
                sell_price_per_pack: (mock_stock_line_si_d()[1].sell_price_per_pack / 3.0).round(),
                ..mock_stock_line_si_d()[1].clone()
            }
        );
        assert_eq!(
            updated_stock,
            StockLineRow {
                available_number_of_packs: 1.0,
                total_number_of_packs: 1.0,
                ..mock_stock_line_si_d()[1].clone()
            }
        );

        // Repack stock line with location
        let decreased_pack_size = service
            .insert_repack(
                &context,
                InsertRepack {
                    stock_line_id: mock_stock_line_ci_c()[1].id.clone(),
                    number_of_packs: 3.0,
                    new_pack_size: 3.0,
                    new_location_id: Some(mock_location_1().id),
                    ..Default::default()
                },
            )
            .unwrap();

        let invoice = invoice_repo
            .find_one_by_id(&decreased_pack_size.invoice_row.id)
            .unwrap()
            .unwrap();

        let SortedInvoiceAndStock {
            in_line: _,
            out_line: _,
            updated_stock,
            new_stock,
        } = sort_invoice_lines(&connection, &invoice.id);
        let difference = 3.0 / mock_stock_line_ci_c()[1].pack_size as f64;

        assert_eq!(
            new_stock,
            StockLineRow {
                id: new_stock.id.clone(),
                location_id: Some(mock_location_1().id),
                available_number_of_packs: 7.0,
                total_number_of_packs: 7.0,
                pack_size: 3.0,
                cost_price_per_pack: mock_stock_line_ci_c()[1].cost_price_per_pack * difference,
                sell_price_per_pack: mock_stock_line_ci_c()[1].sell_price_per_pack * difference,
                ..mock_stock_line_ci_c()[1].clone()
            }
        );
        assert_eq!(
            updated_stock,
            StockLineRow {
                available_number_of_packs: 17.0,
                total_number_of_packs: 18.0,
                ..mock_stock_line_ci_c()[1].clone()
            }
        );

        let enter_location_movement = LocationMovementRepository::new(&connection)
            .query_by_filter(
                LocationMovementFilter::new()
                    .stock_line_id(EqualFilter::equal_to(new_stock.id.to_string())),
            )
            .unwrap()
            .pop()
            .unwrap();
        assert_eq!(
            enter_location_movement,
            LocationMovement {
                location_movement_row: LocationMovementRow {
                    id: enter_location_movement.location_movement_row.id.clone(),
                    store_id: mock_store_a().id.clone(),
                    stock_line_id: new_stock.id.clone(),
                    location_id: Some(mock_location_1().id.clone()),
                    enter_datetime: enter_location_movement.location_movement_row.enter_datetime,
                    ..Default::default()
                }
            }
        );

        let activity_log = ActivityLogRepository::new(&connection)
            .query_by_filter(
                ActivityLogFilter::new().record_id(EqualFilter::equal_to(new_stock.id.to_string())),
            )
            .unwrap()
            .pop()
            .unwrap();
        assert_eq!(
            activity_log,
            ActivityLog {
                activity_log_row: ActivityLogRow {
                    id: activity_log.activity_log_row.id.clone(),
                    store_id: Some(mock_store_a().id.clone()),
                    user_id: Some(mock_user_account_a().id.clone()),
                    r#type: ActivityLogType::Repack,
                    record_id: Some(new_stock.id.clone()),
                    datetime: activity_log.activity_log_row.datetime,
                    changed_from: Some(updated_stock.id),
                    changed_to: None
                }
            }
        );

        // Repack with volume
        context.store_id = mock_store_c().id.clone();
        let volume_stock_line = service
            .insert_repack(
                &context,
                InsertRepack {
                    stock_line_id: stock_line_with_volume().id,
                    number_of_packs: 12.0,
                    new_pack_size: 4.0,
                    ..Default::default()
                },
            )
            .unwrap();

        let invoice = invoice_repo
            .find_one_by_id(&volume_stock_line.invoice_row.id)
            .unwrap()
            .unwrap();
        let SortedInvoiceAndStock {
            in_line: _,
            out_line: _,
            updated_stock,
            new_stock,
        } = sort_invoice_lines(&connection, &invoice.id);

        assert_eq!(
            new_stock,
            StockLineRow {
                id: new_stock.id.clone(),
                item_id: stock_line_with_volume().item_id,
                store_id: stock_line_with_volume().store_id,
                batch: Some("batch".to_string()),
                pack_size: 4.0,
                available_number_of_packs: 30.0,
                total_number_of_packs: 30.0,
                volume_per_pack: 20.0,
                total_volume: 600.0,
                ..Default::default()
            }
        );
        assert_eq!(
            updated_stock,
            StockLineRow {
                available_number_of_packs: 8.0,
                total_number_of_packs: 8.0,
                total_volume: 400.0,
                ..stock_line_with_volume()
            }
        );
    }
}
