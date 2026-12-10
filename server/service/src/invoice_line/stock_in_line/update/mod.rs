use crate::{
    NullableUpdate, WithDBError,
    activity_log::activity_log_entry_with_diff,
    invoice_line::{ShipmentTaxUpdate, query::get_invoice_line},
    service_provider::ServiceContext,
};
use chrono::NaiveDate;
use repository::{
    ActivityLogType, InvoiceLine, InvoiceLineRowRepository, InvoiceLineStatus,
    InvoiceRowRepository, RepositoryError, StockLineRowRepository,
    vvm_status::vvm_status_log_row::VVMStatusLogRowRepository,
};

mod generate;
mod validate;

use generate::{GenerateResult, generate};
use validate::validate;

use crate::invoice::inbound_shipment::InboundShipmentType;

use super::StockInType;

#[derive(Clone, Debug, Default, PartialEq)]
pub struct UpdateStockInLine {
    pub id: String,
    pub item_id: Option<String>,
    pub location: Option<NullableUpdate<String>>,
    pub pack_size: Option<f64>,
    pub batch: Option<String>,
    pub note: Option<NullableUpdate<String>>,
    pub cost_price_per_pack: Option<f64>,
    pub sell_price_per_pack: Option<f64>,
    pub expiry_date: Option<NullableUpdate<NaiveDate>>,
    pub manufacture_date: Option<NullableUpdate<NaiveDate>>,
    pub number_of_packs: Option<f64>,
    pub total_before_tax: Option<f64>,
    pub tax_percentage: Option<ShipmentTaxUpdate>,
    pub r#type: StockInType,
    pub item_variant_id: Option<NullableUpdate<String>>,
    pub vvm_status_id: Option<NullableUpdate<String>>,
    pub donor_id: Option<NullableUpdate<String>>,
    pub manufacturer_id: Option<NullableUpdate<String>>,
    pub campaign_id: Option<NullableUpdate<String>>,
    pub program_id: Option<NullableUpdate<String>>,
    pub shipped_number_of_packs: Option<f64>,
    pub volume_per_pack: Option<f64>,
    pub shipped_pack_size: Option<f64>,
    pub status: Option<NullableUpdate<InvoiceLineStatus>>,
    pub reason_option_id: Option<NullableUpdate<String>>,
    /// A barcode a user scanned or typed for the line, recorded on the line and on
    /// the stock it goes into. An empty one clears it. Never proposes a barcode.
    pub barcode: Option<String>,
}

type OutError = UpdateStockInLineError;

pub fn update_stock_in_line(
    ctx: &ServiceContext,
    input: UpdateStockInLine,
    inbound_shipment_type: Option<InboundShipmentType>,
) -> Result<InvoiceLine, OutError> {
    let updated_line = ctx
        .connection
        .transaction_sync(|connection| {
            let (line, item, invoice) =
                validate(&input, &ctx.store_id, connection, inbound_shipment_type)?;

            let existing_stock_line = line.stock_line_option.clone();

            let GenerateResult {
                invoice_row_option,
                updated_line,
                upsert_batch_option,
                batch_to_delete_id,
                vvm_status_log_option,
            } = generate(connection, &ctx.user_id, input, line, item, invoice)?;

            let stock_line_repository = StockLineRowRepository::new(connection);
            if let Some(upsert_batch) = upsert_batch_option {
                stock_line_repository.upsert_one(&upsert_batch)?;
                activity_log_entry_with_diff(
                    ctx,
                    ActivityLogType::StockLineEdit,
                    Some(upsert_batch.id.clone()),
                    existing_stock_line.as_ref(),
                    &upsert_batch,
                )?;
            }

            InvoiceLineRowRepository::new(connection).upsert_one(&updated_line)?;

            if let Some(id) = batch_to_delete_id {
                stock_line_repository.delete(&id)?;
            }

            if let Some(invoice_row) = invoice_row_option {
                InvoiceRowRepository::new(connection).upsert_one(&invoice_row)?;
            }

            if let Some(vvm_status_log_row) = vvm_status_log_option {
                VVMStatusLogRowRepository::new(connection).upsert_one(&vvm_status_log_row)?;
            }

            get_invoice_line(ctx, &updated_line.id)
                .map_err(OutError::DatabaseError)?
                .ok_or(OutError::UpdatedLineDoesNotExist)
        })
        .map_err(|error| error.to_inner_error())?;

    Ok(updated_line)
}

#[derive(Debug, PartialEq)]
pub enum UpdateStockInLineError {
    LineDoesNotExist,
    DatabaseError(RepositoryError),
    InvoiceDoesNotExist,
    NotAStockIn,
    NotThisStoreInvoice,
    CannotEditFinalised,
    OtherPartyStoreDisabled,
    CannotChangeLineStatusOfReceivedInvoice,
    LocationDoesNotExist,
    ItemVariantDoesNotExist,
    ItemNotFound,
    PackSizeBelowOne,
    NumberOfPacksBelowZero,
    SellPricePerPackBelowZero,
    CostPricePerPackBelowZero,
    BatchIsReserved,
    /// The update changes the line's item, which deletes its stock line, and a
    /// stocktake counts that stock line
    LineUsedInStocktake,
    UpdatedLineDoesNotExist,
    NotThisInvoiceLine(String),
    ManufacturerDoesNotExist,
    ManufacturerIsNotAManufacturer,
    VVMStatusDoesNotExist,
    ProgramDoesNotExist,
    IncorrectLocationType,
    CampaignDoesNotExist,
    WrongInboundShipmentType,
    CannotEditCostPrice,
    ReasonOptionDoesNotExist,
    ReasonOptionTypeInvalid,
    CannotSetManufactureDateInFuture,
}

impl From<RepositoryError> for UpdateStockInLineError {
    fn from(error: RepositoryError) -> Self {
        UpdateStockInLineError::DatabaseError(error)
    }
}

impl<ERR> From<WithDBError<ERR>> for UpdateStockInLineError
where
    ERR: Into<UpdateStockInLineError>,
{
    fn from(result: WithDBError<ERR>) -> Self {
        match result {
            WithDBError::DatabaseError(error) => error.into(),
            WithDBError::Error(error) => error.into(),
        }
    }
}

#[cfg(test)]
mod test {
    use chrono::NaiveDate;
    use repository::{
        EqualFilter, InvoiceLineFilter, InvoiceLineRepository, InvoiceLineRow,
        InvoiceLineRowRepository, InvoiceLineStatus, InvoiceLineType, InvoiceRow, InvoiceStatus,
        InvoiceType, ItemRow, StockLineRow, StockLineRowRepository, StocktakeLineRow, StocktakeRow,
        StorePreferenceRow, StorePreferenceRowRepository,
        mock::{
            MockData, MockDataInserts, currency_b, mock_customer_return_a,
            mock_customer_return_a_invoice_line_a, mock_customer_return_a_invoice_line_b,
            mock_immunisation_program_a, mock_inbound_shipment_a, mock_item_a, mock_item_b,
            mock_item_restricted_location_type_b, mock_location_with_restricted_location_type_a,
            mock_name_a, mock_name_store_b, mock_outbound_shipment_a, mock_purchase_order_a,
            mock_reason_option, mock_shipment_variance_reason_option, mock_store_a, mock_store_b,
            mock_supplier_return_a_invoice_line_a, mock_transferred_inbound_shipment_a,
            mock_user_account_a, mock_vaccine_item_a, mock_vvm_status_a, mock_vvm_status_b,
        },
        test_db::{setup_all, setup_all_with_data},
        vvm_status::vvm_status_log::{VVMStatusLogFilter, VVMStatusLogRepository},
    };

    use crate::{
        NullableUpdate,
        invoice_line::stock_in_line::{
            InsertStockInLine, StockInType, UpdateStockInLineError as ServiceError,
            insert_stock_in_line, update::UpdateStockInLine, update_stock_in_line,
        },
        service_provider::ServiceProvider,
    };

    #[actix_rt::test]
    async fn update_stock_in_line_errors() {
        fn verified_return() -> InvoiceRow {
            InvoiceRow {
                id: "verified_return".to_string(),
                store_id: mock_store_b().id,
                name_id: mock_name_store_b().id,
                r#type: InvoiceType::CustomerReturn,
                status: InvoiceStatus::Verified,
                ..Default::default()
            }
        }

        fn verified_return_line() -> InvoiceLineRow {
            InvoiceLineRow {
                id: "verified_return_line".to_string(),
                invoice_id: verified_return().id,
                item_id: mock_item_a().id,
                r#type: InvoiceLineType::StockIn,
                ..Default::default()
            }
        }
        fn item_line_with_restricted_location_type_b() -> InvoiceLineRow {
            InvoiceLineRow {
                id: "item_line_with_restricted_location_type_b".to_string(),
                invoice_id: mock_inbound_shipment_a().id,
                item_id: mock_item_restricted_location_type_b().id,
                r#type: InvoiceLineType::StockIn,
                number_of_packs: 30.0,
                ..Default::default()
            }
        }
        let (_, _, connection_manager, _) = setup_all_with_data(
            "update_stock_in_line_errors",
            MockDataInserts::all(),
            MockData {
                invoices: vec![verified_return()],
                invoice_lines: vec![
                    verified_return_line(),
                    item_line_with_restricted_location_type_b(),
                ],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let mut context = service_provider
            .context(mock_store_b().id, mock_user_account_a().id)
            .unwrap();

        // LineDoesNotExist
        assert_eq!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: "invalid".to_string(),
                    ..Default::default()
                },
                None
            ),
            Err(ServiceError::LineDoesNotExist)
        );

        // LocationDoesNotExist
        assert_eq!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: mock_customer_return_a_invoice_line_a().id,
                    location: Some(NullableUpdate {
                        value: Some("invalid".to_string()),
                    }),
                    ..Default::default()
                },
                None
            ),
            Err(ServiceError::LocationDoesNotExist)
        );

        // ItemVariantDoesNotExist
        assert_eq!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: mock_customer_return_a_invoice_line_a().id,
                    item_variant_id: Some(NullableUpdate {
                        value: Some("invalid".to_string()),
                    }),
                    ..Default::default()
                },
                None
            ),
            Err(ServiceError::ItemVariantDoesNotExist)
        );

        // PackSizeBelowOne
        assert_eq!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: mock_customer_return_a_invoice_line_a().id,
                    pack_size: Some(0.0),
                    ..Default::default()
                },
                None
            ),
            Err(ServiceError::PackSizeBelowOne)
        );

        // NumberOfPacksBelowZero
        assert_eq!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: mock_customer_return_a_invoice_line_a().id,
                    pack_size: Some(1.0),
                    number_of_packs: Some(-1.0),
                    ..Default::default()
                },
                None
            ),
            Err(ServiceError::NumberOfPacksBelowZero)
        );

        // SellPricePerPackBelowZero
        assert_eq!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: mock_customer_return_a_invoice_line_a().id,
                    sell_price_per_pack: Some(-1.0),
                    ..Default::default()
                },
                None
            ),
            Err(ServiceError::SellPricePerPackBelowZero)
        );

        // CostPricePerPackBelowZero
        assert_eq!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: mock_customer_return_a_invoice_line_a().id,
                    cost_price_per_pack: Some(-1.0),
                    ..Default::default()
                },
                None
            ),
            Err(ServiceError::CostPricePerPackBelowZero)
        );

        // Zero is allowed, donated and free of charge stock has no price
        assert!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: mock_customer_return_a_invoice_line_a().id,
                    sell_price_per_pack: Some(0.0),
                    cost_price_per_pack: Some(0.0),
                    ..Default::default()
                },
                None
            )
            .is_ok()
        );

        // ItemNotFound
        assert_eq!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: mock_customer_return_a_invoice_line_a().id,
                    item_id: Some("invalid".to_string()),
                    pack_size: Some(1.0),
                    number_of_packs: Some(1.0),
                    ..Default::default()
                },
                None
            ),
            Err(ServiceError::ItemNotFound)
        );

        // NotAStockIn
        assert_eq!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: mock_supplier_return_a_invoice_line_a().id,
                    pack_size: Some(1.0),
                    number_of_packs: Some(1.0),
                    ..Default::default()
                },
                None
            ),
            Err(ServiceError::NotAStockIn)
        );

        // CannotEditFinalised
        assert_eq!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: verified_return_line().id,
                    item_id: Some(mock_item_a().id.clone()),
                    pack_size: Some(1.0),
                    number_of_packs: Some(1.0),
                    ..Default::default()
                },
                None
            ),
            Err(ServiceError::CannotEditFinalised)
        );

        // BatchIsReserved
        assert_eq!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: mock_customer_return_a_invoice_line_b().id, // line number_of_packs and stock_line available_number_of_packs are different
                    item_id: Some(mock_item_b().id),
                    pack_size: Some(1.0),
                    number_of_packs: Some(1.0),
                    ..Default::default()
                },
                None
            ),
            Err(ServiceError::BatchIsReserved)
        );

        // ProgramDoesNotExist
        assert_eq!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: mock_customer_return_a_invoice_line_a().id,
                    program_id: Some(NullableUpdate {
                        value: Some("does-not-exist".to_string()),
                    }),
                    ..Default::default()
                },
                None
            ),
            Err(ServiceError::ProgramDoesNotExist)
        );

        // Program exists but is not visible to this store — accepted (see #11600).
        update_stock_in_line(
            &context,
            UpdateStockInLine {
                id: mock_customer_return_a_invoice_line_a().id,
                program_id: Some(NullableUpdate {
                    value: Some(mock_immunisation_program_a().id),
                }),
                ..Default::default()
            },
            None,
        )
        .unwrap();

        // ManufacturerDoesNotExist
        assert_eq!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: mock_customer_return_a_invoice_line_a().id,
                    manufacturer_id: Some(NullableUpdate {
                        value: Some("invalid".to_string()),
                    }),
                    ..Default::default()
                },
                None
            ),
            Err(ServiceError::ManufacturerDoesNotExist)
        );

        // ReasonOptionDoesNotExist
        assert_eq!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: mock_customer_return_a_invoice_line_a().id,
                    reason_option_id: Some(NullableUpdate {
                        value: Some("does-not-exist".to_string()),
                    }),
                    ..Default::default()
                },
                None
            ),
            Err(ServiceError::ReasonOptionDoesNotExist)
        );

        assert_eq!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: mock_customer_return_a_invoice_line_a().id,
                    reason_option_id: Some(NullableUpdate {
                        value: Some(mock_reason_option().id),
                    }),
                    ..Default::default()
                },
                None
            ),
            Err(ServiceError::ReasonOptionTypeInvalid)
        );

        // NotThisStoreInvoice
        context.store_id = mock_store_a().id;
        assert_eq!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: mock_customer_return_a_invoice_line_a().id,
                    item_id: Some(mock_item_a().id),
                    pack_size: Some(1.0),
                    number_of_packs: Some(1.0),
                    ..Default::default()
                },
                None
            ),
            Err(ServiceError::NotThisStoreInvoice)
        );

        // IncorrectLocationType
        assert_eq!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: item_line_with_restricted_location_type_b().id,
                    r#type: StockInType::InboundShipment,
                    location: Some(NullableUpdate {
                        value: Some(mock_location_with_restricted_location_type_a().id),
                    }),
                    ..Default::default()
                },
                None
            ),
            Err(ServiceError::IncorrectLocationType)
        );
    }

    // covers: OMS-REG-DIST-07.60, OMS-REG-REPL-09.55, OMS-REG-REPL-09.54
    #[actix_rt::test]
    async fn an_inactive_items_return_line_can_be_edited_but_not_an_inbound_line() {
        let inactive = ItemRow {
            id: "inactive_item".to_string(),
            code: "inactive_item".to_string(),
            name: "Inactive item".to_string(),
            default_pack_size: 1.0,
            is_active: false,
            ..Default::default()
        };
        let return_line = InvoiceLineRow {
            id: "inactive_return_line".to_string(),
            invoice_id: mock_customer_return_a().id,
            item_id: inactive.id.clone(),
            item_code: inactive.code.clone(),
            pack_size: 1.0,
            number_of_packs: 1.0,
            r#type: InvoiceLineType::StockIn,
            ..Default::default()
        };
        let inbound_line = InvoiceLineRow {
            id: "inbound_line".to_string(),
            invoice_id: mock_inbound_shipment_a().id,
            item_id: mock_item_a().id,
            pack_size: 1.0,
            number_of_packs: 1.0,
            r#type: InvoiceLineType::StockIn,
            ..Default::default()
        };
        // A transfer received for an item made inactive while it was on its way
        let new_inbound = InvoiceRow {
            id: "new_inbound_inactive_item".to_string(),
            store_id: mock_store_b().id,
            name_id: mock_name_a().id,
            r#type: InvoiceType::InboundShipment,
            status: InvoiceStatus::New,
            ..Default::default()
        };
        let inactive_inbound_line = InvoiceLineRow {
            id: "inactive_inbound_line".to_string(),
            invoice_id: new_inbound.id.clone(),
            item_id: inactive.id.clone(),
            item_code: inactive.code.clone(),
            pack_size: 1.0,
            number_of_packs: 1.0,
            r#type: InvoiceLineType::StockIn,
            ..Default::default()
        };
        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_stock_in_line_inactive_item",
            MockDataInserts::all(),
            MockData {
                items: vec![inactive.clone()],
                invoices: vec![new_inbound],
                invoice_lines: vec![
                    return_line.clone(),
                    inbound_line.clone(),
                    inactive_inbound_line.clone(),
                ],
                ..Default::default()
            },
        )
        .await;
        let service_provider = ServiceProvider::new(connection_manager);

        // The return editor resends the item with every edit.
        let context = service_provider
            .context(mock_store_b().id, mock_user_account_a().id)
            .unwrap();
        update_stock_in_line(
            &context,
            UpdateStockInLine {
                id: return_line.id.clone(),
                item_id: Some(inactive.id.clone()),
                number_of_packs: Some(2.0),
                r#type: StockInType::CustomerReturn,
                ..Default::default()
            },
            None,
        )
        .unwrap();
        let saved = InvoiceLineRowRepository::new(&connection)
            .find_one_by_id(&return_line.id)
            .unwrap()
            .unwrap();
        assert_eq!(saved.number_of_packs, 2.0);

        // An inbound line keeps its own inactive item, which the old UI resends with every edit
        update_stock_in_line(
            &context,
            UpdateStockInLine {
                id: inactive_inbound_line.id.clone(),
                item_id: Some(inactive.id.clone()),
                number_of_packs: Some(3.0),
                r#type: StockInType::InboundShipment,
                ..Default::default()
            },
            None,
        )
        .unwrap();
        let saved = InvoiceLineRowRepository::new(&connection)
            .find_one_by_id(&inactive_inbound_line.id)
            .unwrap()
            .unwrap();
        assert_eq!(saved.number_of_packs, 3.0);

        let context = service_provider
            .context(mock_store_a().id, mock_user_account_a().id)
            .unwrap();
        assert_eq!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: inbound_line.id.clone(),
                    item_id: Some(inactive.id.clone()),
                    r#type: StockInType::InboundShipment,
                    ..Default::default()
                },
                None,
            ),
            Err(ServiceError::ItemNotFound)
        );
    }

    #[actix_rt::test]
    async fn update_stock_in_line_item_change_counted_in_a_stocktake() {
        fn shipment() -> InvoiceRow {
            InvoiceRow {
                id: "counted_shipment".to_string(),
                store_id: mock_store_b().id,
                name_id: mock_name_a().id,
                r#type: InvoiceType::InboundShipment,
                status: InvoiceStatus::New,
                ..Default::default()
            }
        }
        fn stock_line() -> StockLineRow {
            StockLineRow {
                id: "counted_stock_line".to_string(),
                store_id: mock_store_b().id,
                item_id: mock_item_a().id,
                ..Default::default()
            }
        }
        fn shipment_line() -> InvoiceLineRow {
            InvoiceLineRow {
                id: "counted_shipment_line".to_string(),
                invoice_id: shipment().id,
                stock_line_id: Some(stock_line().id),
                item_id: mock_item_a().id,
                r#type: InvoiceLineType::StockIn,
                ..Default::default()
            }
        }
        fn stocktake() -> StocktakeRow {
            StocktakeRow {
                id: "store_b_stocktake".to_string(),
                store_id: mock_store_b().id,
                stocktake_number: 100,
                ..Default::default()
            }
        }
        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_stock_in_line_item_change_counted_in_a_stocktake",
            MockDataInserts::all(),
            MockData {
                invoices: vec![shipment()],
                stock_lines: vec![stock_line()],
                invoice_lines: vec![shipment_line()],
                stocktakes: vec![stocktake()],
                stocktake_lines: vec![StocktakeLineRow {
                    id: "counted_stocktake_line".to_string(),
                    stocktake_id: stocktake().id,
                    stock_line_id: Some(stock_line().id),
                    item_id: mock_item_a().id,
                    ..Default::default()
                }],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_b().id, mock_user_account_a().id)
            .unwrap();

        // Changing the item would delete the stock line the stocktake counts
        assert_eq!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: shipment_line().id,
                    item_id: Some(mock_item_b().id),
                    r#type: StockInType::InboundShipment,
                    ..Default::default()
                },
                None,
            ),
            Err(ServiceError::LineUsedInStocktake)
        );
        assert!(
            StockLineRowRepository::new(&connection)
                .find_one_by_id_any_store(&stock_line().id)
                .unwrap()
                .is_some()
        );

        // Naming the line's own item keeps its stock line, so the stocktake doesn't block it
        assert!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: shipment_line().id,
                    item_id: Some(mock_item_a().id),
                    note: Some(NullableUpdate {
                        value: Some("counted".to_string()),
                    }),
                    r#type: StockInType::InboundShipment,
                    ..Default::default()
                },
                None,
            )
            .is_ok()
        );
    }

    #[actix_rt::test]
    async fn update_stock_in_line_success() {
        let (_, connection, connection_manager, _) =
            setup_all("update_stock_in_line_success", MockDataInserts::all()).await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_b().id, mock_user_account_a().id)
            .unwrap();

        let return_line_id = mock_customer_return_a_invoice_line_a().id;

        update_stock_in_line(
            &context,
            UpdateStockInLine {
                id: return_line_id.clone(),
                pack_size: Some(2.0),
                number_of_packs: Some(3.0),
                ..Default::default()
            },
            None,
        )
        .unwrap();

        let inbound_line_update = InvoiceLineRowRepository::new(&connection)
            .find_one_by_id(&return_line_id)
            .unwrap()
            .unwrap();

        assert_eq!(inbound_line_update.pack_size, 2.0);
        assert_eq!(inbound_line_update.number_of_packs, 3.0);

        // pack to one preference is set
        let pack_to_one = StorePreferenceRow {
            id: mock_store_b().id.clone(),
            pack_to_one: true,
            ..StorePreferenceRow::default()
        };
        StorePreferenceRowRepository::new(&connection)
            .upsert_one(&pack_to_one)
            .unwrap();

        update_stock_in_line(
            &context,
            UpdateStockInLine {
                id: return_line_id.clone(),
                pack_size: Some(20.0),
                number_of_packs: Some(20.0),
                sell_price_per_pack: Some(100.0),
                cost_price_per_pack: Some(60.0),
                ..Default::default()
            },
            None,
        )
        .unwrap();

        let inbound_line = InvoiceLineRowRepository::new(&connection)
            .find_one_by_id(&return_line_id)
            .unwrap()
            .unwrap();

        assert_eq!(inbound_line.pack_size, 1.0);
        assert_eq!(inbound_line.number_of_packs, 400.0);
        assert_eq!(inbound_line.sell_price_per_pack, 5.0);
        assert_eq!(inbound_line.cost_price_per_pack, 3.0);

        // Check vvm status id is updated on an inbound shipment with status: Delivered
        insert_stock_in_line(
            &context,
            InsertStockInLine {
                id: "delivered_invoice_line_with_vvm_status".to_string(),
                invoice_id: mock_transferred_inbound_shipment_a().id,
                item_id: mock_vaccine_item_a().id,
                pack_size: 1.0,
                number_of_packs: 1.0,
                r#type: StockInType::InboundShipment,
                vvm_status_id: Some(mock_vvm_status_a().id),
                ..Default::default()
            },
            None,
        )
        .unwrap();

        let vvm_log_filter = VVMStatusLogFilter::new().invoice_line_id(EqualFilter::equal_to(
            "delivered_invoice_line_with_vvm_status".to_string(),
        ));

        let vvm_status_logs = VVMStatusLogRepository::new(&connection)
            .query_by_filter(vvm_log_filter.clone())
            .unwrap();

        let latest_log = vvm_status_logs.first().map(|log| log.status_id.clone());

        assert_eq!(vvm_status_logs.len(), 1);
        assert_eq!(latest_log, Some(mock_vvm_status_a().id));

        // Update the invoice line with a new vvm status
        let result = update_stock_in_line(
            &context,
            UpdateStockInLine {
                id: "delivered_invoice_line_with_vvm_status".to_string(),
                vvm_status_id: Some(NullableUpdate {
                    value: Some(mock_vvm_status_b().id),
                }),
                r#type: StockInType::InboundShipment,
                ..Default::default()
            },
            None,
        )
        .unwrap();
        assert_eq!(
            result.invoice_line_row.vvm_status_id,
            Some(mock_vvm_status_b().id),
        );

        let vvm_status_logs = VVMStatusLogRepository::new(&connection)
            .query_by_filter(vvm_log_filter.clone())
            .unwrap();

        let vvm_log = vvm_status_logs.first().map(|log| log.status_id.clone());

        assert_eq!(vvm_status_logs.len(), 1);
        assert_eq!(vvm_log, Some(mock_vvm_status_b().id));

        // Volume per pack
        insert_stock_in_line(
            &context,
            InsertStockInLine {
                id: "volume_per_pack_invoice_line".to_string(),
                invoice_id: mock_transferred_inbound_shipment_a().id,
                item_id: mock_vaccine_item_a().id,
                pack_size: 1.0,
                number_of_packs: 1.0,
                r#type: StockInType::InboundShipment,
                expiry_date: NaiveDate::from_ymd_opt(2023, 10, 1),
                ..Default::default()
            },
            None,
        )
        .unwrap();
        let result = update_stock_in_line(
            &context,
            UpdateStockInLine {
                id: "volume_per_pack_invoice_line".to_string(),
                r#type: StockInType::InboundShipment,
                number_of_packs: Some(15.0),
                volume_per_pack: Some(10.0),
                expiry_date: Some(NullableUpdate { value: None }),
                ..Default::default()
            },
            None,
        )
        .unwrap();
        assert_eq!(result.invoice_line_row.volume_per_pack, 10.0);
        assert_eq!(result.invoice_line_row.expiry_date, None);

        let invoice_line = InvoiceLineRepository::new(&connection)
            .query_by_filter(InvoiceLineFilter::new().id(EqualFilter::equal_to(
                "volume_per_pack_invoice_line".to_string(),
            )))
            .unwrap()
            .pop()
            .unwrap();
        let stock_line = invoice_line.stock_line_option.clone().unwrap();
        assert_eq!(stock_line.volume_per_pack, 10.0);
        assert_eq!(stock_line.total_volume, 150.0);

        // Shipment variance reason: set, then clear
        let reason_id = mock_shipment_variance_reason_option().id;
        update_stock_in_line(
            &context,
            UpdateStockInLine {
                id: return_line_id.clone(),
                reason_option_id: Some(NullableUpdate {
                    value: Some(reason_id.clone()),
                }),
                ..Default::default()
            },
            None,
        )
        .unwrap();

        let line = InvoiceLineRowRepository::new(&connection)
            .find_one_by_id(&return_line_id)
            .unwrap()
            .unwrap();
        assert_eq!(line.reason_option_id, Some(reason_id));

        update_stock_in_line(
            &context,
            UpdateStockInLine {
                id: return_line_id.clone(),
                reason_option_id: Some(NullableUpdate { value: None }),
                ..Default::default()
            },
            None,
        )
        .unwrap();

        let line = InvoiceLineRowRepository::new(&connection)
            .find_one_by_id(&return_line_id)
            .unwrap()
            .unwrap();
        assert_eq!(line.reason_option_id, None);
    }

    #[actix_rt::test]
    async fn update_stock_in_line_cannot_change_status_of_received_invoice() {
        fn received_inbound() -> InvoiceRow {
            InvoiceRow {
                id: "received_inbound_for_line_status".to_string(),
                store_id: mock_store_b().id,
                name_id: mock_name_store_b().id,
                r#type: InvoiceType::InboundShipment,
                status: InvoiceStatus::Received,
                ..Default::default()
            }
        }

        fn passed_line() -> InvoiceLineRow {
            InvoiceLineRow {
                id: "received_inbound_passed_line".to_string(),
                invoice_id: received_inbound().id,
                item_id: mock_item_a().id,
                r#type: InvoiceLineType::StockIn,
                status: Some(InvoiceLineStatus::Passed),
                number_of_packs: 10.0,
                pack_size: 1.0,
                ..Default::default()
            }
        }

        let (_, _, connection_manager, _) = setup_all_with_data(
            "update_stock_in_line_status_errors",
            MockDataInserts::all(),
            MockData {
                invoices: vec![received_inbound()],
                invoice_lines: vec![passed_line()],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_b().id, mock_user_account_a().id)
            .unwrap();

        // Cannot change line status to Rejected once invoice is Received
        assert_eq!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: passed_line().id,
                    r#type: StockInType::InboundShipment,
                    status: Some(NullableUpdate {
                        value: Some(InvoiceLineStatus::Rejected),
                    }),
                    ..Default::default()
                },
                None
            ),
            Err(ServiceError::CannotChangeLineStatusOfReceivedInvoice)
        );

        // Cannot change line status to Pending once invoice is Received
        assert_eq!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: passed_line().id,
                    r#type: StockInType::InboundShipment,
                    status: Some(NullableUpdate {
                        value: Some(InvoiceLineStatus::Pending),
                    }),
                    ..Default::default()
                },
                None
            ),
            Err(ServiceError::CannotChangeLineStatusOfReceivedInvoice)
        );

        // Setting the same status should NOT trigger the error (no actual change)
        assert!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: passed_line().id,
                    r#type: StockInType::InboundShipment,
                    status: Some(NullableUpdate {
                        value: Some(InvoiceLineStatus::Passed),
                    }),
                    ..Default::default()
                },
                None
            )
            .is_ok()
        );
    }

    // Expected cost price editability by case:
    //
    // | Case                                       | Pack cost price enabled? |
    // |---------------------------------------------|---------------------------|
    // | External supplier + purchase order         | Disabled                 |
    // | Internal supplier + linked to outbound/IO  | Disabled                 |
    // | External supplier, created manually        | Enabled                  |
    // | Internal supplier, created manually        | Enabled                  |
    //

    fn cost_price_test_invoice(
        id: &str,
        purchase_order_id: Option<String>,
        linked_invoice_id: Option<String>,
        name_store_id: Option<String>,
    ) -> InvoiceRow {
        InvoiceRow {
            id: id.to_string(),
            store_id: mock_store_b().id,
            name_id: mock_name_store_b().id,
            purchase_order_id,
            linked_invoice_id,
            name_store_id,
            r#type: InvoiceType::InboundShipment,
            status: InvoiceStatus::New,
            ..Default::default()
        }
    }

    fn cost_price_test_line(id: &str, invoice_id: &str) -> InvoiceLineRow {
        InvoiceLineRow {
            id: id.to_string(),
            invoice_id: invoice_id.to_string(),
            item_id: mock_item_a().id,
            r#type: InvoiceLineType::StockIn,
            cost_price_per_pack: 100_000.0,
            number_of_packs: 1.0,
            pack_size: 1.0,
            ..Default::default()
        }
    }

    #[actix_rt::test]
    async fn update_stock_in_line_cannot_edit_cost_price() {
        let po_invoice = cost_price_test_invoice(
            "po_linked_inbound",
            Some(mock_purchase_order_a().id),
            None,
            None,
        );
        let line = cost_price_test_line("po_linked_line", &po_invoice.id);

        let linked_invoice = cost_price_test_invoice(
            "transfer_linked_inbound",
            None,
            Some(mock_outbound_shipment_a().id),
            None,
        );
        let linked_line = cost_price_test_line("transfer_linked_line", &linked_invoice.id);

        let (_, _, connection_manager, _) = setup_all_with_data(
            "update_stock_in_line_cannot_edit_cost_price",
            MockDataInserts::all(),
            MockData {
                invoices: vec![po_invoice, linked_invoice],
                invoice_lines: vec![line.clone(), linked_line.clone()],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_b().id, mock_user_account_a().id)
            .unwrap();

        // CannotEditCostPrice: changing cost price on a PO-linked invoice
        assert_eq!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: line.id.clone(),
                    r#type: StockInType::InboundShipment,
                    cost_price_per_pack: Some(999.0),
                    ..Default::default()
                },
                None
            ),
            Err(ServiceError::CannotEditCostPrice)
        );

        // CannotEditCostPrice: changing cost price on a transfer-linked invoice
        assert_eq!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: linked_line.id.clone(),
                    r#type: StockInType::InboundShipment,
                    cost_price_per_pack: Some(999.0),
                    ..Default::default()
                },
                None
            ),
            Err(ServiceError::CannotEditCostPrice)
        );

        // Submitting the same cost price should succeed (not a real change)
        assert!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: line.id.clone(),
                    r#type: StockInType::InboundShipment,
                    cost_price_per_pack: Some(100_000.0),
                    ..Default::default()
                },
                None
            )
            .is_ok()
        );

        // A value within floating-point tolerance of the original should also succeed
        // (simulates round-trip through JSON serialization)
        let nearly_same = 100_000.0 + (f64::EPSILON * 100_000.0 * 5.0);
        assert!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: line.id.clone(),
                    r#type: StockInType::InboundShipment,
                    cost_price_per_pack: Some(nearly_same),
                    ..Default::default()
                },
                None
            )
            .is_ok()
        );

        // No cost_price_per_pack in input should skip the check entirely
        assert!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: line.id.clone(),
                    r#type: StockInType::InboundShipment,
                    ..Default::default()
                },
                None
            )
            .is_ok()
        );
    }

    #[actix_rt::test]
    async fn update_stock_in_line_can_edit_cost_price() {
        // Plain manual inbound shipment (no purchase_order_id, no linked_invoice_id):
        // cost price must remain editable.
        let invoice = cost_price_test_invoice("manual_inbound", None, None, None);
        let line = cost_price_test_line("manual_line", &invoice.id);

        // Manual inbound shipment whose other party is an internal store, but with
        // no PO and no linked transfer invoice: still editable. `name_store_id` alone
        // is not a valid reason to lock cost price (#12496).
        let internal_supplier_invoice = cost_price_test_invoice(
            "manual_inbound_internal_supplier",
            None,
            None,
            Some(mock_store_b().id),
        );
        let internal_supplier_line = cost_price_test_line(
            "manual_line_internal_supplier",
            &internal_supplier_invoice.id,
        );

        let (_, _, connection_manager, _) = setup_all_with_data(
            "update_stock_in_line_can_edit_cost_price",
            MockDataInserts::all(),
            MockData {
                invoices: vec![invoice, internal_supplier_invoice],
                invoice_lines: vec![line.clone(), internal_supplier_line.clone()],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_b().id, mock_user_account_a().id)
            .unwrap();

        assert!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: line.id,
                    r#type: StockInType::InboundShipment,
                    cost_price_per_pack: Some(999.0),
                    ..Default::default()
                },
                None
            )
            .is_ok()
        );

        assert!(
            update_stock_in_line(
                &context,
                UpdateStockInLine {
                    id: internal_supplier_line.id,
                    r#type: StockInType::InboundShipment,
                    cost_price_per_pack: Some(999.0),
                    ..Default::default()
                },
                None
            )
            .is_ok()
        );
    }

    /// OMS-REG-ISH-01.17 — nothing on an inbound shipment can set, change or
    /// clear the supplier comment: `UpdateStockInLine` has no field for it, and
    /// an edit to the line around it leaves it exactly as it arrived.
    #[actix_rt::test]
    async fn update_stock_in_line_leaves_transfer_comment_untouched() {
        fn invoice() -> InvoiceRow {
            cost_price_test_invoice("transfer_comment_inbound", None, None, None)
        }
        fn line() -> InvoiceLineRow {
            InvoiceLineRow {
                transfer_comment: Some("Only 2 packs left in stock".to_string()),
                ..cost_price_test_line("transfer_comment_line", &invoice().id)
            }
        }

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_stock_in_line_leaves_transfer_comment_untouched",
            MockDataInserts::all(),
            MockData {
                invoices: vec![invoice()],
                invoice_lines: vec![line()],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_b().id, mock_user_account_a().id)
            .unwrap();

        // Edit everything around it that this vertical does offer.
        update_stock_in_line(
            &context,
            UpdateStockInLine {
                id: line().id,
                r#type: StockInType::InboundShipment,
                number_of_packs: Some(7.0),
                batch: Some("NEW-BATCH".to_string()),
                cost_price_per_pack: Some(12.0),
                note: Some(NullableUpdate {
                    value: Some("Received short".to_string()),
                }),
                ..Default::default()
            },
            None,
        )
        .unwrap();

        let updated = InvoiceLineRowRepository::new(&connection)
            .find_one_by_id(&line().id)
            .unwrap()
            .unwrap();

        assert_eq!(updated.number_of_packs, 7.0);
        assert_eq!(updated.note, Some("Received short".to_string()));
        // The line's own note is editable; the supplier's comment is not.
        assert_eq!(updated.transfer_comment, line().transfer_comment);
    }

    /// The figure in the shipment's currency is derived from the UPDATED local
    /// total, so after a packs edit it reflects the new packs rather than
    /// lagging one edit behind (it used to be computed from the pre-edit total).
    #[actix_rt::test]
    async fn update_stock_in_line_foreign_total_follows_the_edit() {
        let invoice = InvoiceRow {
            id: "foreign_currency_inbound_update".to_string(),
            store_id: mock_store_b().id,
            name_id: mock_name_store_b().id,
            r#type: InvoiceType::InboundShipment,
            status: InvoiceStatus::New,
            currency_id: Some(currency_b().id),
            currency_rate: 2.0,
            ..Default::default()
        };
        // 10 packs at 10.00 local: total 100.00, 50.00 in the shipment's currency.
        let line = InvoiceLineRow {
            id: "foreign_currency_line_update".to_string(),
            invoice_id: invoice.id.clone(),
            item_id: mock_item_a().id,
            r#type: InvoiceLineType::StockIn,
            pack_size: 1.0,
            number_of_packs: 10.0,
            cost_price_per_pack: 10.0,
            total_before_tax: 100.0,
            total_after_tax: 100.0,
            foreign_currency_price_before_tax: Some(50.0),
            ..Default::default()
        };

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_stock_in_line_foreign_total_follows_the_edit",
            MockDataInserts::all(),
            MockData {
                invoices: vec![invoice],
                invoice_lines: vec![line.clone()],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_b().id, mock_user_account_a().id)
            .unwrap();

        update_stock_in_line(
            &context,
            UpdateStockInLine {
                id: line.id.clone(),
                r#type: StockInType::InboundShipment,
                number_of_packs: Some(5.0),
                ..Default::default()
            },
            None,
        )
        .unwrap();

        let updated = InvoiceLineRowRepository::new(&connection)
            .find_one_by_id(&line.id)
            .unwrap()
            .unwrap();
        assert_eq!(updated.total_before_tax, 50.0);
        // Half the packs, half the total in the shipment's currency — not the
        // 50.00 the pre-edit total would have given.
        assert_eq!(updated.foreign_currency_price_before_tax, Some(25.0));
    }
}
