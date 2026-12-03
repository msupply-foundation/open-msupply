use crate::{
    WithDBError, invoice::common::generate_invoice_user_id_update, service_provider::ServiceContext,
};
use repository::{
    InvoiceLineRowRepository, InvoiceRowRepository, RepositoryError, StockLineRowRepository,
    vvm_status::vvm_status_log_row::VVMStatusLogRowRepository,
};

mod validate;

use validate::validate;

use crate::invoice::inbound_shipment::InboundShipmentType;

use super::{StockInType, get_existing_vvm_status_log_id};

#[derive(Clone, Debug, PartialEq, Default)]
pub struct DeleteStockInLine {
    pub id: String,
    pub r#type: StockInType,
}

type OutError = DeleteStockInLineError;

pub fn delete_stock_in_line(
    ctx: &ServiceContext,
    input: DeleteStockInLine,
    inbound_shipment_type: Option<InboundShipmentType>,
) -> Result<String, OutError> {
    delete_line(ctx, input, inbound_shipment_type, false)
}

/// Deletes one line while deleting a whole inbound shipment from this store to itself. Allows
/// any status before Verified and doesn't refuse the line for coming from a transfer; every
/// other line check still runs.
pub(crate) fn delete_self_transfer_stock_in_line(
    ctx: &ServiceContext,
    input: DeleteStockInLine,
) -> Result<String, OutError> {
    delete_line(ctx, input, None, true)
}

fn delete_line(
    ctx: &ServiceContext,
    input: DeleteStockInLine,
    inbound_shipment_type: Option<InboundShipmentType>,
    deleting_self_transfer_shipment: bool,
) -> Result<String, OutError> {
    let line_id = ctx
        .connection
        .transaction_sync(|connection| {
            let (invoice_row, line) = validate(
                &input,
                &ctx.store_id,
                connection,
                inbound_shipment_type,
                deleting_self_transfer_shipment,
            )?;
            let delete_batch_id_option = line.stock_line_id.clone();

            if let Some(batch_id) = &delete_batch_id_option
                && let Some(existing_log_id) =
                    get_existing_vvm_status_log_id(connection, batch_id, &line.id)?
            {
                VVMStatusLogRowRepository::new(connection).delete(&existing_log_id)?;
            }

            InvoiceLineRowRepository::new(connection).delete(&line.id)?;

            let delete_batch_id_option = line.stock_line_id.clone();
            if let Some(id) = delete_batch_id_option {
                StockLineRowRepository::new(connection).delete(&id)?;
            }

            if !deleting_self_transfer_shipment
                && let Some(invoice_row) =
                    generate_invoice_user_id_update(&ctx.user_id, invoice_row)
            {
                InvoiceRowRepository::new(connection).upsert_one(&invoice_row)?;
            }

            Ok(line.id) as Result<String, OutError>
        })
        .map_err(|error| error.to_inner_error())?;
    Ok(line_id)
}

#[derive(Debug, PartialEq, Clone)]
pub enum DeleteStockInLineError {
    LineDoesNotExist,
    DatabaseError(RepositoryError),
    InvoiceDoesNotExist,
    NotAStockIn,
    NotThisStoreInvoice,
    CannotEditFinalised,
    OtherPartyStoreDisabled,
    CannotDeleteLinesOfAuthorisedReceivedInvoice,
    BatchIsReserved,
    NotThisInvoiceLine(String),
    LineUsedInStocktake,
    LineLinkedToTransferredInvoice,
    WrongInboundShipmentType,
}

impl From<RepositoryError> for DeleteStockInLineError {
    fn from(error: RepositoryError) -> Self {
        DeleteStockInLineError::DatabaseError(error)
    }
}

impl<ERR> From<WithDBError<ERR>> for DeleteStockInLineError
where
    ERR: Into<DeleteStockInLineError>,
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
    use repository::{
        EqualFilter, InvoiceLineRow, InvoiceLineRowRepository, InvoiceLineType, InvoiceRow,
        InvoiceStatus, InvoiceType, PreferenceRow, StockLineRow, StockLineRowRepository,
        StocktakeLineRow, StocktakeRow,
        mock::{
            MockData, MockDataInserts, mock_customer_return_a,
            mock_customer_return_a_invoice_line_a, mock_customer_return_a_invoice_line_b,
            mock_item_a, mock_name_a, mock_name_store_b, mock_purchase_order_a, mock_store_a,
            mock_store_b, mock_supplier_return_b_invoice_line_a,
            mock_transferred_inbound_shipment_a, mock_transferred_inbound_shipment_a_line_b,
            mock_user_account_a, mock_vaccine_item_a, mock_vvm_status_a,
        },
        test_db::setup_all_with_data,
        vvm_status::vvm_status_log::{VVMStatusLogFilter, VVMStatusLogRepository},
    };

    use crate::{
        invoice_line::stock_in_line::{
            DeleteStockInLineError as ServiceError, InsertStockInLine, StockInType,
            delete::DeleteStockInLine, delete_stock_in_line, insert_stock_in_line,
        },
        service_provider::ServiceProvider,
    };

    #[actix_rt::test]
    async fn delete_stock_in_line_errors() {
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
        let (_, _, connection_manager, _) = setup_all_with_data(
            "delete_stock_in_line_errors",
            MockDataInserts::all(),
            MockData {
                invoices: vec![verified_return()],
                invoice_lines: vec![verified_return_line()],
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
            delete_stock_in_line(
                &context,
                DeleteStockInLine {
                    id: "invalid".to_string(),
                    r#type: StockInType::CustomerReturn,
                },
                None
            ),
            Err(ServiceError::LineDoesNotExist)
        );

        // NotAnStockIn
        assert_eq!(
            delete_stock_in_line(
                &context,
                DeleteStockInLine {
                    id: mock_supplier_return_b_invoice_line_a().id,
                    r#type: StockInType::CustomerReturn,
                },
                None
            ),
            Err(ServiceError::NotAStockIn)
        );

        // CannotEditFinalised
        assert_eq!(
            delete_stock_in_line(
                &context,
                DeleteStockInLine {
                    id: verified_return_line().id,
                    r#type: StockInType::CustomerReturn,
                },
                None
            ),
            Err(ServiceError::CannotEditFinalised)
        );

        // BatchIsReserved
        assert_eq!(
            delete_stock_in_line(
                &context,
                DeleteStockInLine {
                    id: mock_customer_return_a_invoice_line_b().id, // line number_of_packs and stock_line available_number_of_packs are different
                    r#type: StockInType::CustomerReturn,
                },
                None
            ),
            Err(ServiceError::BatchIsReserved)
        );

        // // TransferredShipment
        assert_eq!(
            delete_stock_in_line(
                &context,
                DeleteStockInLine {
                    id: mock_transferred_inbound_shipment_a_line_b().id,
                    r#type: StockInType::InboundShipment,
                },
                None
            ),
            Err(ServiceError::LineLinkedToTransferredInvoice)
        );

        // NotThisStoreInvoice
        context.store_id = mock_store_a().id;
        assert_eq!(
            delete_stock_in_line(
                &context,
                DeleteStockInLine {
                    id: mock_customer_return_a_invoice_line_a().id,
                    r#type: StockInType::CustomerReturn,
                },
                None
            ),
            Err(ServiceError::NotThisStoreInvoice)
        );
    }

    #[actix_rt::test]
    async fn delete_stock_in_line_authorised_received_invoice() {
        fn authorised_received_inbound() -> InvoiceRow {
            InvoiceRow {
                id: "authorised_received_inbound".to_string(),
                store_id: mock_store_a().id,
                name_id: mock_name_store_b().id,
                r#type: InvoiceType::InboundShipment,
                status: InvoiceStatus::Received,
                purchase_order_id: Some(mock_purchase_order_a().id),
                ..Default::default()
            }
        }

        fn line_to_delete() -> InvoiceLineRow {
            InvoiceLineRow {
                id: "authorised_received_inbound_line".to_string(),
                invoice_id: authorised_received_inbound().id,
                item_id: mock_item_a().id,
                r#type: InvoiceLineType::StockIn,
                number_of_packs: 10.0,
                pack_size: 1.0,
                ..Default::default()
            }
        }

        let (_, _, connection_manager, _) = setup_all_with_data(
            "delete_stock_in_line_authorised_received_invoice",
            MockDataInserts::all(),
            MockData {
                invoices: vec![authorised_received_inbound()],
                invoice_lines: vec![line_to_delete()],
                preferences: vec![PreferenceRow {
                    id: "ext_auth_pref_received_delete_test".to_string(),
                    key: "external_inbound_shipment_lines_must_be_authorised".to_string(),
                    value: "true".to_string(),
                    store_id: Some(mock_store_a().id),
                }],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, mock_user_account_a().id)
            .unwrap();

        // Lines cannot be deleted once an authorised shipment is received
        assert_eq!(
            delete_stock_in_line(
                &context,
                DeleteStockInLine {
                    id: line_to_delete().id,
                    r#type: StockInType::InboundShipment,
                },
                None
            ),
            Err(ServiceError::CannotDeleteLinesOfAuthorisedReceivedInvoice)
        );
    }

    #[actix_rt::test]
    async fn delete_stock_in_line_counted_in_a_stocktake() {
        fn stock_line() -> StockLineRow {
            StockLineRow {
                id: "counted_stock_line".to_string(),
                store_id: mock_store_b().id,
                item_id: mock_item_a().id,
                ..Default::default()
            }
        }
        fn return_line() -> InvoiceLineRow {
            InvoiceLineRow {
                id: "counted_return_line".to_string(),
                invoice_id: mock_customer_return_a().id,
                stock_line_id: Some(stock_line().id),
                item_id: mock_item_a().id,
                r#type: InvoiceLineType::StockIn,
                ..Default::default()
            }
        }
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
        // Same item as the counted stock, but a stock line no stocktake counts
        fn uncounted_stock_line() -> StockLineRow {
            StockLineRow {
                id: "uncounted_stock_line".to_string(),
                ..stock_line()
            }
        }
        fn uncounted_shipment_line() -> InvoiceLineRow {
            InvoiceLineRow {
                id: "uncounted_shipment_line".to_string(),
                stock_line_id: Some(uncounted_stock_line().id),
                ..shipment_line()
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
            "delete_stock_in_line_counted_in_a_stocktake",
            MockDataInserts::all(),
            MockData {
                invoices: vec![shipment()],
                stock_lines: vec![stock_line(), uncounted_stock_line()],
                invoice_lines: vec![return_line(), shipment_line(), uncounted_shipment_line()],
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

        // The stocktake counts the line's stock, so the line is refused with its own
        // error rather than failing on the stocktake line's reference to the stock
        assert_eq!(
            delete_stock_in_line(
                &context,
                DeleteStockInLine {
                    id: return_line().id,
                    r#type: StockInType::CustomerReturn,
                },
                None,
            ),
            Err(ServiceError::LineUsedInStocktake)
        );
        assert!(
            InvoiceLineRowRepository::new(&connection)
                .find_one_by_id(&return_line().id)
                .unwrap()
                .is_some()
        );

        // The same on an inbound shipment
        assert_eq!(
            delete_stock_in_line(
                &context,
                DeleteStockInLine {
                    id: shipment_line().id,
                    r#type: StockInType::InboundShipment,
                },
                None,
            ),
            Err(ServiceError::LineUsedInStocktake)
        );

        // A stocktake that counts another stock line of the same item doesn't block it
        assert_eq!(
            delete_stock_in_line(
                &context,
                DeleteStockInLine {
                    id: uncounted_shipment_line().id,
                    r#type: StockInType::InboundShipment,
                },
                None,
            ),
            Ok(uncounted_shipment_line().id)
        );
    }

    #[actix_rt::test]
    async fn delete_stock_in_line_success() {
        fn stock_line() -> StockLineRow {
            StockLineRow {
                id: "test_stock_line".to_string(),
                store_id: mock_store_b().id,
                item_id: mock_item_a().id,
                ..Default::default()
            }
        }
        fn return_line() -> InvoiceLineRow {
            InvoiceLineRow {
                id: "return_line".to_string(),
                invoice_id: mock_customer_return_a().id,
                stock_line_id: Some(stock_line().id),
                item_id: mock_item_a().id,
                r#type: InvoiceLineType::StockIn,
                ..Default::default()
            }
        }
        let (_, connection, connection_manager, _) = setup_all_with_data(
            "delete_stock_in_line_success",
            MockDataInserts::all(),
            MockData {
                stock_lines: vec![stock_line()],
                invoice_lines: vec![return_line()],
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_b().id, mock_user_account_a().id)
            .unwrap();

        let invoice_line_id = delete_stock_in_line(
            &context,
            DeleteStockInLine {
                id: return_line().id,
                r#type: StockInType::CustomerReturn,
            },
            None,
        )
        .unwrap();

        //test return line has been deleted
        assert_eq!(
            InvoiceLineRowRepository::new(&connection)
                .find_one_by_id(&invoice_line_id)
                .unwrap(),
            None
        );
        //test associated stock line has been deleted
        assert_eq!(
            StockLineRowRepository::new(&connection)
                .find_one_by_id_any_store(&stock_line().id)
                .unwrap(),
            None
        );

        // Check vvm status log is deleted when the associated inbound shipment line is deleted

        // Create a new inbound shipment line with vvm status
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

        let vvm_status_log = VVMStatusLogRepository::new(&connection)
            .query_by_filter(vvm_log_filter.clone())
            .unwrap()
            .first()
            .map(|log| log.status_id.clone());

        // Check the log exists
        assert_eq!(vvm_status_log, Some(mock_vvm_status_a().id));

        // delete the inbound shipment line
        delete_stock_in_line(
            &context,
            DeleteStockInLine {
                id: "delivered_invoice_line_with_vvm_status".to_string(),
                r#type: StockInType::InboundShipment,
                ..Default::default()
            },
            None,
        )
        .unwrap();

        // Check the shipment line no longer exists
        let deleted_line = InvoiceLineRowRepository::new(&connection)
            .find_one_by_id("delivered_invoice_line_with_vvm_status")
            .unwrap();
        assert_eq!(deleted_line, None);

        let vvm_status_log = VVMStatusLogRepository::new(&connection)
            .query_by_filter(vvm_log_filter)
            .unwrap()
            .first()
            .map(|log| log.status_id.clone());

        // Check the log no longer exists
        assert_eq!(vvm_status_log, None);
    }
}
