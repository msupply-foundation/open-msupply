mod generate;
mod validate;

use generate::generate;
use repository::{InvoiceLine, InvoiceLineRowRepository, RepositoryError};
use validate::validate;

use crate::{WithDBError, invoice_line::query::get_invoice_line, service_provider::ServiceContext};

#[derive(Debug, Clone, PartialEq, Default)]
pub struct InsertPrescriptionServiceLine {
    pub id: String,
    pub invoice_id: String,
    /// None uses the default service item
    pub item_id: Option<String>,
    pub name: Option<String>,
    pub total_before_tax: f64,
    pub tax_percentage: Option<f64>,
    pub note: Option<String>,
}

type OutError = InsertPrescriptionServiceLineError;

pub fn insert_prescription_service_line(
    ctx: &ServiceContext,
    input: InsertPrescriptionServiceLine,
) -> Result<InvoiceLine, OutError> {
    let new_line = ctx
        .connection
        .transaction_sync(|connection| {
            let (item_row, invoice_row) = validate(&input, &ctx.store_id, connection)?;
            let new_line = generate(
                connection,
                input,
                item_row,
                invoice_row.currency_id,
                &invoice_row.currency_rate,
            )?;
            InvoiceLineRowRepository::new(connection).upsert_one(&new_line)?;
            get_invoice_line(ctx, &new_line.id)
                .map_err(OutError::DatabaseError)?
                .ok_or(OutError::NewlyCreatedLineDoesNotExist)
        })
        .map_err(|error| error.to_inner_error())?;
    Ok(new_line)
}

#[derive(Debug, PartialEq)]
pub enum InsertPrescriptionServiceLineError {
    LineAlreadyExists,
    InvoiceDoesNotExist,
    NotAPrescription,
    NotThisStoreInvoice,
    CannotEditInvoice,
    ItemNotFound,
    NotAServiceItem,
    TotalBeforeTaxBelowZero,
    // Internal
    NewlyCreatedLineDoesNotExist,
    CannotFindDefaultServiceItem,
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for InsertPrescriptionServiceLineError {
    fn from(error: RepositoryError) -> Self {
        InsertPrescriptionServiceLineError::DatabaseError(error)
    }
}

impl<ERR> From<WithDBError<ERR>> for InsertPrescriptionServiceLineError
where
    ERR: Into<InsertPrescriptionServiceLineError>,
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
        InvoiceLineRow, InvoiceLineRowRepository, InvoiceLineType,
        mock::{
            MockDataInserts, mock_default_service_item, mock_draft_outbound_with_service_lines,
            mock_item_a, mock_item_service_item, mock_store_a, mock_store_c,
        },
        test_db::setup_all_with_data,
    };

    use crate::{
        invoice_line::prescription_service_line::{
            InsertPrescriptionServiceLine, InsertPrescriptionServiceLineError,
            test_data::{
                extra_data, new_service_line, prescription_new, prescription_picked,
                prescription_verified,
            },
        },
        service_provider::ServiceProvider,
    };

    type ServiceError = InsertPrescriptionServiceLineError;

    #[actix_rt::test]
    async fn insert_prescription_service_line_errors() {
        let (_, _, connection_manager, _) = setup_all_with_data(
            "insert_prescription_service_line_errors",
            MockDataInserts::all(),
            extra_data(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let mut context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_line_service;

        // LineAlreadyExists
        assert_eq!(
            service.insert_prescription_service_line(
                &context,
                InsertPrescriptionServiceLine {
                    id: new_service_line().id,
                    invoice_id: prescription_new().id,
                    ..Default::default()
                },
            ),
            Err(ServiceError::LineAlreadyExists)
        );

        // ItemNotFound
        assert_eq!(
            service.insert_prescription_service_line(
                &context,
                InsertPrescriptionServiceLine {
                    id: "new_line".to_string(),
                    invoice_id: prescription_new().id,
                    item_id: Some("invalid".to_string()),
                    ..Default::default()
                },
            ),
            Err(ServiceError::ItemNotFound)
        );

        // NotAServiceItem
        assert_eq!(
            service.insert_prescription_service_line(
                &context,
                InsertPrescriptionServiceLine {
                    id: "new_line".to_string(),
                    invoice_id: prescription_new().id,
                    item_id: Some(mock_item_a().id),
                    ..Default::default()
                },
            ),
            Err(ServiceError::NotAServiceItem)
        );

        // InvoiceDoesNotExist
        assert_eq!(
            service.insert_prescription_service_line(
                &context,
                InsertPrescriptionServiceLine {
                    id: "new_line".to_string(),
                    invoice_id: "invalid".to_string(),
                    ..Default::default()
                },
            ),
            Err(ServiceError::InvoiceDoesNotExist)
        );

        // NotAPrescription
        assert_eq!(
            service.insert_prescription_service_line(
                &context,
                InsertPrescriptionServiceLine {
                    id: "new_line".to_string(),
                    invoice_id: mock_draft_outbound_with_service_lines().id,
                    ..Default::default()
                },
            ),
            Err(ServiceError::NotAPrescription)
        );

        // CannotEditInvoice
        assert_eq!(
            service.insert_prescription_service_line(
                &context,
                InsertPrescriptionServiceLine {
                    id: "new_line".to_string(),
                    invoice_id: prescription_verified().id,
                    ..Default::default()
                },
            ),
            Err(ServiceError::CannotEditInvoice)
        );

        // TotalBeforeTaxBelowZero
        assert_eq!(
            service.insert_prescription_service_line(
                &context,
                InsertPrescriptionServiceLine {
                    id: "new_line".to_string(),
                    invoice_id: prescription_new().id,
                    total_before_tax: -1.0,
                    ..Default::default()
                },
            ),
            Err(ServiceError::TotalBeforeTaxBelowZero)
        );

        // NotThisStoreInvoice
        context.store_id = mock_store_c().id;
        assert_eq!(
            service.insert_prescription_service_line(
                &context,
                InsertPrescriptionServiceLine {
                    id: "new_line".to_string(),
                    invoice_id: prescription_new().id,
                    ..Default::default()
                },
            ),
            Err(ServiceError::NotThisStoreInvoice)
        );
    }

    #[actix_rt::test]
    async fn insert_prescription_service_line_success() {
        let (_, connection, connection_manager, _) = setup_all_with_data(
            "insert_prescription_service_line_success",
            MockDataInserts::all(),
            extra_data(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.invoice_line_service;

        // Default service item, on a New prescription
        service
            .insert_prescription_service_line(
                &context,
                InsertPrescriptionServiceLine {
                    id: "new_line_id".to_string(),
                    invoice_id: prescription_new().id,
                    total_before_tax: 0.0,
                    ..Default::default()
                },
            )
            .unwrap();

        let line = InvoiceLineRowRepository::new(&connection)
            .find_one_by_id("new_line_id")
            .unwrap()
            .unwrap();
        assert_eq!(
            line,
            InvoiceLineRow {
                id: "new_line_id".to_string(),
                invoice_id: prescription_new().id,
                item_id: mock_default_service_item().id,
                item_code: mock_default_service_item().code,
                item_name: mock_default_service_item().name,
                r#type: InvoiceLineType::Service,
                total_before_tax: 0.0,
                total_after_tax: 0.0,
                foreign_currency_price_before_tax: None,
                ..Default::default()
            }
        );

        // Specified service item, name, tax and note, on a Picked prescription
        service
            .insert_prescription_service_line(
                &context,
                InsertPrescriptionServiceLine {
                    id: "new_line2_id".to_string(),
                    invoice_id: prescription_picked().id,
                    item_id: Some(mock_item_service_item().id),
                    name: Some("Consultation".to_string()),
                    total_before_tax: 20.0,
                    tax_percentage: Some(50.0),
                    note: Some("note".to_string()),
                },
            )
            .unwrap();

        let line = InvoiceLineRowRepository::new(&connection)
            .find_one_by_id("new_line2_id")
            .unwrap()
            .unwrap();
        assert_eq!(
            line,
            InvoiceLineRow {
                id: "new_line2_id".to_string(),
                invoice_id: prescription_picked().id,
                item_id: mock_item_service_item().id,
                item_code: mock_item_service_item().code,
                item_name: "Consultation".to_string(),
                r#type: InvoiceLineType::Service,
                total_before_tax: 20.0,
                total_after_tax: 30.0,
                tax_percentage: Some(50.0),
                note: Some("note".to_string()),
                foreign_currency_price_before_tax: None,
                ..Default::default()
            }
        );
    }
}
