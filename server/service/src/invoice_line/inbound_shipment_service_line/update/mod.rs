mod generate;
mod validate;

use crate::invoice_line::ShipmentTaxUpdate;
use generate::generate;
use repository::{InvoiceLine, InvoiceLineRowRepository, RepositoryError};
use validate::validate;

use crate::{
    WithDBError, invoice::inbound_shipment::InboundShipmentType,
    invoice_line::query::get_invoice_line, service_provider::ServiceContext,
};
#[derive(Debug, Clone, PartialEq, Default)]
pub struct UpdateInboundShipmentServiceLine {
    pub id: String,
    pub item_id: Option<String>,
    pub name: Option<String>,
    pub total_before_tax: Option<f64>,
    pub tax: Option<ShipmentTaxUpdate>,
    pub note: Option<String>,
}

type OutError = UpdateInboundShipmentServiceLineError;

pub fn update_inbound_shipment_service_line(
    ctx: &ServiceContext,
    input: UpdateInboundShipmentServiceLine,
    inbound_shipment_type: Option<InboundShipmentType>,
) -> Result<InvoiceLine, OutError> {
    let updated_line = ctx
        .connection
        .transaction_sync(|connection| {
            let (existing_line, invoice_row, item) =
                validate(&input, &ctx.store_id, connection, inbound_shipment_type)?;
            let updated_line = generate(
                connection,
                input,
                existing_line,
                item,
                invoice_row.currency_id,
                &invoice_row.currency_rate,
            )?;
            InvoiceLineRowRepository::new(connection).upsert_one(&updated_line)?;

            get_invoice_line(ctx, &updated_line.id)
                .map_err(OutError::DatabaseError)?
                .ok_or(OutError::UpdatedLineDoesNotExist)
        })
        .map_err(|error| error.to_inner_error())?;

    Ok(updated_line)
}

#[derive(Debug, PartialEq)]
pub enum UpdateInboundShipmentServiceLineError {
    LineDoesNotExist,
    InvoiceDoesNotExist,
    NotAnInboundShipment,
    NotThisStoreInvoice,
    NotThisInvoiceLine(String),
    CannotEditInvoice,
    ItemNotFound,
    NotAServiceItem,
    // Internal
    UpdatedLineDoesNotExist,
    DatabaseError(RepositoryError),
    WrongInboundShipmentType,
}

impl From<RepositoryError> for UpdateInboundShipmentServiceLineError {
    fn from(error: RepositoryError) -> Self {
        UpdateInboundShipmentServiceLineError::DatabaseError(error)
    }
}

impl<ERR> From<WithDBError<ERR>> for UpdateInboundShipmentServiceLineError
where
    ERR: Into<UpdateInboundShipmentServiceLineError>,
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
        InvoiceLineRowRepository, ItemRow, ItemRowRepository,
        mock::{
            MockDataInserts, mock_default_service_item, mock_draft_inbound_service_line,
            mock_draft_inbound_verified_service_line, mock_draft_outbound_service_line,
            mock_item_a, mock_item_service_item, mock_store_a, mock_store_b,
        },
        test_db::setup_all,
    };

    use crate::{
        invoice_line::{
            ShipmentTaxUpdate, inbound_shipment_service_line::UpdateInboundShipmentServiceLine,
        },
        service_provider::ServiceProvider,
    };

    use super::UpdateInboundShipmentServiceLineError;

    type ServiceError = UpdateInboundShipmentServiceLineError;

    #[actix_rt::test]
    async fn update_inbound_shipment_service_line_errors() {
        let (_, _, connection_manager, _) = setup_all(
            "update_inbound_shipment_service_line_errors",
            MockDataInserts::all(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let mut context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_line_service;

        // LineDoesNotExist
        assert_eq!(
            service.update_inbound_shipment_service_line(
                &context,
                UpdateInboundShipmentServiceLine {
                    id: "invalid".to_string(),
                    ..Default::default()
                },
                None
            ),
            Err(ServiceError::LineDoesNotExist)
        );

        // NotAnInboundShipment
        assert_eq!(
            service.update_inbound_shipment_service_line(
                &context,
                UpdateInboundShipmentServiceLine {
                    id: mock_draft_outbound_service_line().id,
                    ..Default::default()
                },
                None
            ),
            Err(ServiceError::NotAnInboundShipment)
        );

        // CannotEditInvoice
        assert_eq!(
            service.update_inbound_shipment_service_line(
                &context,
                UpdateInboundShipmentServiceLine {
                    id: mock_draft_inbound_verified_service_line().id,
                    ..Default::default()
                },
                None
            ),
            Err(ServiceError::CannotEditInvoice)
        );

        // ItemNotFound
        assert_eq!(
            service.update_inbound_shipment_service_line(
                &context,
                UpdateInboundShipmentServiceLine {
                    id: mock_draft_inbound_service_line().id,
                    item_id: Some("invalid".to_string()),
                    ..Default::default()
                },
                None
            ),
            Err(ServiceError::ItemNotFound)
        );

        // NotAServiceItem
        assert_eq!(
            service.update_inbound_shipment_service_line(
                &context,
                UpdateInboundShipmentServiceLine {
                    id: mock_draft_inbound_service_line().id,
                    item_id: Some(mock_item_a().id),
                    ..Default::default()
                },
                None
            ),
            Err(ServiceError::NotAServiceItem)
        );

        // NotThisStoreInvoice
        context.store_id = mock_store_b().id;
        assert_eq!(
            service.update_inbound_shipment_service_line(
                &context,
                UpdateInboundShipmentServiceLine {
                    id: mock_draft_inbound_service_line().id,
                    item_id: Some(mock_item_service_item().id),
                    ..Default::default()
                },
                None
            ),
            Err(ServiceError::NotThisStoreInvoice)
        );
    }

    #[actix_rt::test]
    async fn update_inbound_shipment_service_line_success() {
        let (_, connection, connection_manager, _) = setup_all(
            "update_inbound_shipment_service_line_service",
            MockDataInserts::all(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_line_service;

        // Service Item Changed
        service
            .update_inbound_shipment_service_line(
                &context,
                UpdateInboundShipmentServiceLine {
                    id: mock_draft_inbound_service_line().id,
                    item_id: Some(mock_item_service_item().id),
                    ..Default::default()
                },
                None,
            )
            .unwrap();

        let line = InvoiceLineRowRepository::new(&connection)
            .find_one_by_id(&mock_draft_inbound_service_line().id)
            .unwrap()
            .unwrap();

        assert_eq!(line.item_name, mock_item_service_item().name);

        // Service Item Changed And Name updated
        service
            .update_inbound_shipment_service_line(
                &context,
                UpdateInboundShipmentServiceLine {
                    id: mock_draft_inbound_service_line().id,
                    item_id: Some(mock_default_service_item().id),
                    name: Some("name".to_string()),
                    ..Default::default()
                },
                None,
            )
            .unwrap();

        let line = InvoiceLineRowRepository::new(&connection)
            .find_one_by_id(&mock_draft_inbound_service_line().id)
            .unwrap()
            .unwrap();

        assert_eq!(line.item_name, "name");

        // All fields

        service
            .update_inbound_shipment_service_line(
                &context,
                UpdateInboundShipmentServiceLine {
                    id: mock_draft_inbound_service_line().id,
                    item_id: Some(mock_item_service_item().id),
                    name: Some("modified name".to_string()),
                    total_before_tax: Some(1.0),
                    tax: Some(ShipmentTaxUpdate {
                        percentage: Some(10.0),
                    }),
                    note: Some("note".to_string()),
                },
                None,
            )
            .unwrap();

        let line = InvoiceLineRowRepository::new(&connection)
            .find_one_by_id(&mock_draft_inbound_service_line().id)
            .unwrap()
            .unwrap();

        let mut u = line.clone();
        u.item_id = mock_item_service_item().id;
        u.item_name = "modified name".to_string();
        u.total_before_tax = 1.0;
        u.tax_percentage = Some(10.0);
        u.note = Some("note".to_string());

        assert_eq!(line, u);
    }

    // covers: OMS-REG-REPL-02.51
    #[actix_rt::test]
    async fn an_inactive_service_items_line_stays_editable() {
        let (_, connection, connection_manager, _) = setup_all(
            "update_inbound_service_line_inactive_item",
            MockDataInserts::all(),
        )
        .await;
        let items = ItemRowRepository::new(&connection);
        for item in [mock_default_service_item(), mock_item_service_item()] {
            items
                .upsert_one(&ItemRow {
                    is_active: false,
                    ..items.find_one_by_id(&item.id).unwrap().unwrap()
                })
                .unwrap();
        }
        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_line_service;

        // The editor resends the line's own item with every save.
        service
            .update_inbound_shipment_service_line(
                &context,
                UpdateInboundShipmentServiceLine {
                    id: mock_draft_inbound_service_line().id,
                    item_id: Some(mock_default_service_item().id),
                    note: Some("edited".to_string()),
                    ..Default::default()
                },
                None,
            )
            .unwrap();

        assert_eq!(
            service.update_inbound_shipment_service_line(
                &context,
                UpdateInboundShipmentServiceLine {
                    id: mock_draft_inbound_service_line().id,
                    item_id: Some(mock_item_service_item().id),
                    ..Default::default()
                },
                None,
            ),
            Err(ServiceError::ItemNotFound)
        );
    }
}
