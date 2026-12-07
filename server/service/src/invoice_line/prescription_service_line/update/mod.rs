mod generate;
mod validate;

use generate::generate;
use repository::{InvoiceLine, InvoiceLineRowRepository, RepositoryError};
use validate::validate;

use crate::{
    WithDBError,
    invoice_line::{ShipmentTaxUpdate, query::get_invoice_line},
    service_provider::ServiceContext,
};

#[derive(Debug, Clone, PartialEq, Default)]
pub struct UpdatePrescriptionServiceLine {
    pub id: String,
    pub item_id: Option<String>,
    pub name: Option<String>,
    pub total_before_tax: Option<f64>,
    pub tax: Option<ShipmentTaxUpdate>,
    pub note: Option<String>,
}

type OutError = UpdatePrescriptionServiceLineError;

pub fn update_prescription_service_line(
    ctx: &ServiceContext,
    input: UpdatePrescriptionServiceLine,
) -> Result<InvoiceLine, OutError> {
    let updated_line = ctx
        .connection
        .transaction_sync(|connection| {
            let (existing_line, invoice_row, item) = validate(&input, &ctx.store_id, connection)?;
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
pub enum UpdatePrescriptionServiceLineError {
    LineDoesNotExist,
    InvoiceDoesNotExist,
    NotAPrescription,
    NotAServiceLine,
    NotThisStoreInvoice,
    NotThisInvoiceLine(String),
    CannotEditInvoice,
    ItemNotFound,
    NotAServiceItem,
    TotalBeforeTaxBelowZero,
    // Internal
    UpdatedLineDoesNotExist,
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for UpdatePrescriptionServiceLineError {
    fn from(error: RepositoryError) -> Self {
        UpdatePrescriptionServiceLineError::DatabaseError(error)
    }
}

impl<ERR> From<WithDBError<ERR>> for UpdatePrescriptionServiceLineError
where
    ERR: Into<UpdatePrescriptionServiceLineError>,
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
        InvoiceLineRow, InvoiceLineRowRepository, ItemRow, ItemRowRepository,
        mock::{
            MockDataInserts, mock_default_service_item, mock_draft_outbound_service_line,
            mock_item_a, mock_item_service_item, mock_prescription_a_invoice_line_a, mock_store_a,
            mock_store_c,
        },
        test_db::setup_all_with_data,
    };

    use crate::{
        invoice_line::{
            ShipmentTaxUpdate,
            prescription_service_line::{
                UpdatePrescriptionServiceLine, UpdatePrescriptionServiceLineError,
                test_data::{
                    extra_data, new_service_line, picked_service_line, verified_service_line,
                },
            },
        },
        service_provider::ServiceProvider,
    };

    type ServiceError = UpdatePrescriptionServiceLineError;

    #[actix_rt::test]
    async fn update_prescription_service_line_errors() {
        let (_, _, connection_manager, _) = setup_all_with_data(
            "update_prescription_service_line_errors",
            MockDataInserts::all(),
            extra_data(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let mut context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_line_service;

        // LineDoesNotExist
        assert_eq!(
            service.update_prescription_service_line(
                &context,
                UpdatePrescriptionServiceLine {
                    id: "invalid".to_string(),
                    ..Default::default()
                },
            ),
            Err(ServiceError::LineDoesNotExist)
        );

        // NotAPrescription
        assert_eq!(
            service.update_prescription_service_line(
                &context,
                UpdatePrescriptionServiceLine {
                    id: mock_draft_outbound_service_line().id,
                    ..Default::default()
                },
            ),
            Err(ServiceError::NotAPrescription)
        );

        // NotAServiceLine: a prescription's stock line, even given a service item
        assert_eq!(
            service.update_prescription_service_line(
                &context,
                UpdatePrescriptionServiceLine {
                    id: mock_prescription_a_invoice_line_a().id,
                    item_id: Some(mock_item_service_item().id),
                    ..Default::default()
                },
            ),
            Err(ServiceError::NotAServiceLine)
        );

        // CannotEditInvoice
        assert_eq!(
            service.update_prescription_service_line(
                &context,
                UpdatePrescriptionServiceLine {
                    id: verified_service_line().id,
                    ..Default::default()
                },
            ),
            Err(ServiceError::CannotEditInvoice)
        );

        // ItemNotFound
        assert_eq!(
            service.update_prescription_service_line(
                &context,
                UpdatePrescriptionServiceLine {
                    id: new_service_line().id,
                    item_id: Some("invalid".to_string()),
                    ..Default::default()
                },
            ),
            Err(ServiceError::ItemNotFound)
        );

        // NotAServiceItem
        assert_eq!(
            service.update_prescription_service_line(
                &context,
                UpdatePrescriptionServiceLine {
                    id: new_service_line().id,
                    item_id: Some(mock_item_a().id),
                    ..Default::default()
                },
            ),
            Err(ServiceError::NotAServiceItem)
        );

        // TotalBeforeTaxBelowZero
        assert_eq!(
            service.update_prescription_service_line(
                &context,
                UpdatePrescriptionServiceLine {
                    id: new_service_line().id,
                    total_before_tax: Some(-0.01),
                    ..Default::default()
                },
            ),
            Err(ServiceError::TotalBeforeTaxBelowZero)
        );

        // NotThisStoreInvoice
        context.store_id = mock_store_c().id;
        assert_eq!(
            service.update_prescription_service_line(
                &context,
                UpdatePrescriptionServiceLine {
                    id: new_service_line().id,
                    ..Default::default()
                },
            ),
            Err(ServiceError::NotThisStoreInvoice)
        );
    }

    #[actix_rt::test]
    async fn update_prescription_service_line_success() {
        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_prescription_service_line_success",
            MockDataInserts::all(),
            extra_data(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_line_service;
        let repo = InvoiceLineRowRepository::new(&connection);

        // Service item changed: name and code follow the item
        service
            .update_prescription_service_line(
                &context,
                UpdatePrescriptionServiceLine {
                    id: new_service_line().id,
                    item_id: Some(mock_item_service_item().id),
                    ..Default::default()
                },
            )
            .unwrap();
        let line = repo
            .find_one_by_id(&new_service_line().id)
            .unwrap()
            .unwrap();
        assert_eq!(line.item_id, mock_item_service_item().id);
        assert_eq!(line.item_name, mock_item_service_item().name);
        assert_eq!(line.item_code, mock_item_service_item().code);

        // Service item changed and name given: the name wins
        service
            .update_prescription_service_line(
                &context,
                UpdatePrescriptionServiceLine {
                    id: new_service_line().id,
                    item_id: Some(mock_default_service_item().id),
                    name: Some("name".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        let line = repo
            .find_one_by_id(&new_service_line().id)
            .unwrap()
            .unwrap();
        assert_eq!(line.item_name, "name");
        assert_eq!(line.item_code, mock_default_service_item().code);

        // All fields, on a Picked prescription
        service
            .update_prescription_service_line(
                &context,
                UpdatePrescriptionServiceLine {
                    id: picked_service_line().id,
                    item_id: Some(mock_item_service_item().id),
                    name: Some("modified name".to_string()),
                    total_before_tax: Some(8.0),
                    tax: Some(ShipmentTaxUpdate {
                        percentage: Some(25.0),
                    }),
                    note: Some("note".to_string()),
                },
            )
            .unwrap();
        let line = repo
            .find_one_by_id(&picked_service_line().id)
            .unwrap()
            .unwrap();
        assert_eq!(
            line,
            InvoiceLineRow {
                item_id: mock_item_service_item().id,
                item_code: mock_item_service_item().code,
                item_name: "modified name".to_string(),
                total_before_tax: 8.0,
                total_after_tax: 10.0,
                tax_percentage: Some(25.0),
                note: Some("note".to_string()),
                foreign_currency_price_before_tax: None,
                ..picked_service_line()
            }
        );
    }

    // covers: OMS-REG-DIS-12.430
    #[actix_rt::test]
    async fn an_inactive_service_items_line_stays_editable() {
        let (_, connection, connection_manager, _) = setup_all_with_data(
            "update_prescription_service_line_inactive_item",
            MockDataInserts::all(),
            extra_data(),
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
            .update_prescription_service_line(
                &context,
                UpdatePrescriptionServiceLine {
                    id: new_service_line().id,
                    item_id: Some(mock_default_service_item().id),
                    note: Some("edited".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();

        assert_eq!(
            service.update_prescription_service_line(
                &context,
                UpdatePrescriptionServiceLine {
                    id: new_service_line().id,
                    item_id: Some(mock_item_service_item().id),
                    ..Default::default()
                },
            ),
            Err(ServiceError::ItemNotFound)
        );
    }
}
