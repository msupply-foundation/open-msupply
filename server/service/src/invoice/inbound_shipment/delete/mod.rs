use repository::{
    ActivityLogType, EqualFilter, InvoiceFilter, InvoiceRepository, InvoiceRow,
    InvoiceRowRepository, RepositoryError,
};

mod validate;

use validate::validate;

use super::InboundShipmentType;
use crate::{
    WithDBError,
    activity_log::activity_log_entry,
    invoice::{common::get_lines_for_invoice, is_deletable_self_transfer},
    invoice_line::stock_in_line::{
        DeleteStockInLine, DeleteStockInLineError, StockInType, delete_self_transfer_stock_in_line,
        delete_stock_in_line,
    },
    service_provider::ServiceContext,
};

#[derive(Clone, Debug, Default, PartialEq)]
pub struct DeleteInboundShipment {
    pub id: String,
}

type OutError = DeleteInboundShipmentError;

pub fn delete_inbound_shipment(
    ctx: &ServiceContext,
    input: DeleteInboundShipment,
    r#type: InboundShipmentType,
) -> Result<String, OutError> {
    let invoice_id = ctx
        .connection
        .transaction_sync(|connection| {
            let invoice = validate(connection, &input, &ctx.store_id, r#type)?;
            let deleting_self_transfer_shipment = is_deletable_self_transfer(&invoice);

            let lines = get_lines_for_invoice(connection, &input.id)?;
            for line in lines {
                let line_input = DeleteStockInLine {
                    id: line.invoice_line_row.id.clone(),
                    r#type: StockInType::InboundShipment,
                };
                let result = if deleting_self_transfer_shipment {
                    delete_self_transfer_stock_in_line(ctx, line_input)
                } else {
                    delete_stock_in_line(ctx, line_input, None)
                };
                result.map_err(|error| DeleteInboundShipmentError::LineDeleteError {
                    line_id: line.invoice_line_row.id,
                    error,
                })?;
            }
            // End TODO
            // The outbound it came from is in this store; unlink it so the transfer
            // processor doesn't look for the deleted shipment
            if deleting_self_transfer_shipment {
                let linked_outbounds = InvoiceRepository::new(connection).query_by_filter(
                    InvoiceFilter::new_match_linked_invoice_id(&input.id)
                        .store_id(EqualFilter::equal_to(ctx.store_id.to_string())),
                )?;
                for outbound in linked_outbounds {
                    InvoiceRowRepository::new(connection).upsert_one(&InvoiceRow {
                        linked_invoice_id: None,
                        ..outbound.invoice_row
                    })?;
                }
            }
            activity_log_entry(
                ctx,
                ActivityLogType::InvoiceDeleted,
                Some(input.id.to_string()),
                None,
                None,
            )?;

            match InvoiceRowRepository::new(connection).delete(&input.id.clone()) {
                Ok(_) => Ok(input.id.clone()),
                Err(error) => Err(OutError::DatabaseError(error)),
            }
        })
        .map_err(|error| error.to_inner_error())?;

    Ok(invoice_id)
}

#[derive(Debug, PartialEq)]
pub enum DeleteInboundShipmentError {
    InvoiceDoesNotExist,
    DatabaseError(RepositoryError),
    NotAnInboundShipment,
    WrongInboundShipmentType,
    NotThisStoreInvoice,
    CannotEditFinalised,
    OtherPartyStoreDisabled,
    LineDeleteError {
        line_id: String,
        error: DeleteStockInLineError,
    },
}

impl From<RepositoryError> for DeleteInboundShipmentError {
    fn from(error: RepositoryError) -> Self {
        DeleteInboundShipmentError::DatabaseError(error)
    }
}

impl<ERR> From<WithDBError<ERR>> for DeleteInboundShipmentError
where
    ERR: Into<DeleteInboundShipmentError>,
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
        InvoiceLineRow, InvoiceLineRowRepository, InvoiceLineType, InvoiceRow,
        InvoiceRowRepository, InvoiceStatus, InvoiceType, StockLineRow, StockLineRowRepository,
        mock::{
            MockData, MockDataInserts, mock_inbound_shipment_a, mock_inbound_shipment_b,
            mock_inbound_shipment_c, mock_inbound_shipment_e, mock_item_a, mock_name_store_a,
            mock_name_store_b, mock_outbound_shipment_e, mock_store_a, mock_store_b,
            mock_user_account_a,
        },
        test_db::{setup_all, setup_all_with_data},
    };

    use crate::{
        invoice::inbound_shipment::{
            DeleteInboundShipment, DeleteInboundShipmentError as ServiceError, InboundShipmentType,
        },
        invoice_line::stock_in_line::{
            DeleteStockInLine, DeleteStockInLineError, StockInType, delete_stock_in_line,
        },
        service_provider::ServiceProvider,
    };

    #[actix_rt::test]
    async fn delete_inbound_shipment_errors() {
        let (_, _, connection_manager, _) =
            setup_all("delete_inbound_shipment_errors", MockDataInserts::all()).await;

        let service_provider = ServiceProvider::new(connection_manager);
        let mut context = service_provider
            .context(mock_store_a().id, mock_user_account_a().id)
            .unwrap();
        let service = service_provider.invoice_service;

        // InvoiceDoesNotExist
        assert_eq!(
            service.delete_inbound_shipment(
                &context,
                DeleteInboundShipment {
                    id: "invalid".to_string(),
                },
                InboundShipmentType::InboundShipment,
            ),
            Err(ServiceError::InvoiceDoesNotExist)
        );

        // CannotEditFinalised
        assert_eq!(
            service.delete_inbound_shipment(
                &context,
                DeleteInboundShipment {
                    id: mock_inbound_shipment_b().id.clone(),
                },
                InboundShipmentType::InboundShipment,
            ),
            Err(ServiceError::CannotEditFinalised)
        );

        // NotAnInboundShipment
        assert_eq!(
            service.delete_inbound_shipment(
                &context,
                DeleteInboundShipment {
                    id: mock_outbound_shipment_e().id.clone(),
                },
                InboundShipmentType::InboundShipment,
            ),
            Err(ServiceError::NotAnInboundShipment)
        );

        // LineDeleteError
        assert_eq!(
            service.delete_inbound_shipment(
                &context,
                DeleteInboundShipment {
                    id: mock_inbound_shipment_a().id.clone(),
                },
                InboundShipmentType::InboundShipment,
            ),
            Err(ServiceError::LineDeleteError {
                line_id: "inbound_shipment_a_line_a".to_string(),
                error: DeleteStockInLineError::BatchIsReserved
            })
        );

        // NotThisStoreInvoice
        context.store_id = mock_store_b().id;
        assert_eq!(
            service.delete_inbound_shipment(
                &context,
                DeleteInboundShipment {
                    id: mock_inbound_shipment_c().id.clone(),
                },
                InboundShipmentType::InboundShipment,
            ),
            Err(ServiceError::NotThisStoreInvoice)
        );
    }

    #[actix_rt::test]
    async fn delete_inbound_shipment_success() {
        let (_, connection, connection_manager, _) =
            setup_all("delete_inbound_shipment_success", MockDataInserts::all()).await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, mock_user_account_a().id)
            .unwrap();
        let service = service_provider.invoice_service;

        let invoice_id = service
            .delete_inbound_shipment(
                &context,
                DeleteInboundShipment {
                    id: mock_inbound_shipment_e().id,
                },
                InboundShipmentType::InboundShipment,
            )
            .unwrap();

        //test entry has been deleted
        assert_eq!(
            InvoiceRowRepository::new(&connection)
                .find_one_by_id(&invoice_id)
                .unwrap(),
            None
        );
    }

    #[actix_rt::test]
    async fn delete_inbound_shipment_from_own_store() {
        fn from_own_store(id: &str, status: InvoiceStatus) -> InvoiceRow {
            InvoiceRow {
                id: id.to_string(),
                store_id: mock_store_a().id,
                name_id: mock_name_store_a().id,
                name_store_id: Some(mock_store_a().id),
                r#type: InvoiceType::InboundShipment,
                status,
                linked_invoice_id: Some(format!("{id}_outbound")),
                ..Default::default()
            }
        }

        fn transferred_line(invoice_id: &str) -> InvoiceLineRow {
            InvoiceLineRow {
                id: format!("{invoice_id}_line"),
                invoice_id: invoice_id.to_string(),
                item_id: mock_item_a().id,
                r#type: InvoiceLineType::StockIn,
                pack_size: 1.0,
                number_of_packs: 2.0,
                linked_invoice_id: Some(format!("{invoice_id}_outbound")),
                ..Default::default()
            }
        }

        let picked = from_own_store("own_store_picked", InvoiceStatus::Picked);
        let shipped = from_own_store("own_store_shipped", InvoiceStatus::Shipped);
        let delivered = from_own_store("own_store_delivered", InvoiceStatus::Delivered);
        let received = from_own_store("own_store_received", InvoiceStatus::Received);
        let verified = from_own_store("own_store_verified", InvoiceStatus::Verified);
        let other_store_picked = InvoiceRow {
            id: "other_store_picked".to_string(),
            name_id: mock_name_store_b().id,
            name_store_id: Some(mock_store_b().id),
            ..from_own_store("other_store_picked", InvoiceStatus::Picked)
        };
        // The outbound the Picked shipment came from, in the same store
        let picked_outbound = InvoiceRow {
            id: format!("{}_outbound", picked.id),
            r#type: InvoiceType::OutboundShipment,
            linked_invoice_id: Some(picked.id.clone()),
            ..from_own_store("", InvoiceStatus::Picked)
        };
        let invoices = vec![
            picked_outbound.clone(),
            picked.clone(),
            shipped.clone(),
            delivered.clone(),
            received.clone(),
            verified.clone(),
            other_store_picked.clone(),
        ];

        // The Received shipment's line has put its packs into stock, all still available
        let received_stock = StockLineRow {
            id: "own_store_received_stock".to_string(),
            store_id: mock_store_a().id,
            item_id: mock_item_a().id,
            pack_size: 1.0,
            available_number_of_packs: 2.0,
            total_number_of_packs: 2.0,
            ..Default::default()
        };
        let lines = invoices
            .iter()
            .filter(|i| i.id != picked_outbound.id)
            .map(|i| InvoiceLineRow {
                stock_line_id: (i.id == received.id).then(|| received_stock.id.clone()),
                ..transferred_line(&i.id)
            })
            .collect();

        let (_, connection, connection_manager, _) = setup_all_with_data(
            "delete_inbound_shipment_from_own_store",
            MockDataInserts::all(),
            MockData {
                stock_lines: vec![received_stock.clone()],
                invoice_lines: lines,
                invoices,
                ..Default::default()
            },
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, mock_user_account_a().id)
            .unwrap();
        let service = service_provider.invoice_service;
        let delete = |invoice: &InvoiceRow| {
            service.delete_inbound_shipment(
                &context,
                DeleteInboundShipment {
                    id: invoice.id.clone(),
                },
                InboundShipmentType::InboundShipment,
            )
        };

        // A transferred line cannot be deleted on its own
        assert_eq!(
            delete_stock_in_line(
                &context,
                DeleteStockInLine {
                    id: transferred_line(&delivered.id).id,
                    r#type: StockInType::InboundShipment,
                },
                None
            ),
            Err(DeleteStockInLineError::LineLinkedToTransferredInvoice)
        );

        // Picked from another store still cannot be deleted
        assert_eq!(
            delete(&other_store_picked),
            Err(ServiceError::CannotEditFinalised)
        );

        // Verified cannot be deleted
        assert_eq!(delete(&verified), Err(ServiceError::CannotEditFinalised));

        // Picked, Shipped, Delivered and Received are deleted whole, with their transferred lines
        for invoice in [&picked, &shipped, &delivered, &received] {
            assert_eq!(delete(invoice), Ok(invoice.id.clone()));
            assert_eq!(
                InvoiceRowRepository::new(&connection)
                    .find_one_by_id(&invoice.id)
                    .unwrap(),
                None
            );
            assert_eq!(
                InvoiceLineRowRepository::new(&connection)
                    .find_one_by_id(&transferred_line(&invoice.id).id)
                    .unwrap(),
                None
            );
        }

        // The outbound the Picked shipment came from is kept, with its link cleared
        assert_eq!(
            InvoiceRowRepository::new(&connection)
                .find_one_by_id(&picked_outbound.id)
                .unwrap()
                .map(|outbound| outbound.linked_invoice_id),
            Some(None)
        );

        // The stock the Received shipment's line put in went with it
        assert_eq!(
            StockLineRowRepository::new(&connection)
                .find_one_by_id_any_store(&received_stock.id)
                .unwrap(),
            None
        );
    }
}
