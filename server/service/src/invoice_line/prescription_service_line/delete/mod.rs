use crate::{WithDBError, service_provider::ServiceContext};
use repository::{InvoiceLineRowRepository, RepositoryError};

mod validate;

use validate::validate;

#[derive(Debug, Clone, PartialEq, Default)]
pub struct DeletePrescriptionServiceLine {
    pub id: String,
}

type OutError = DeletePrescriptionServiceLineError;

pub fn delete_prescription_service_line(
    ctx: &ServiceContext,
    input: DeletePrescriptionServiceLine,
) -> Result<String, OutError> {
    let line_id = ctx
        .connection
        .transaction_sync(|connection| {
            let line = validate(&input, &ctx.store_id, connection)?;
            InvoiceLineRowRepository::new(connection).delete(&line.id)?;

            Ok(line.id) as Result<String, OutError>
        })
        .map_err(|error| error.to_inner_error())?;
    Ok(line_id)
}

#[derive(Debug, PartialEq)]
pub enum DeletePrescriptionServiceLineError {
    LineDoesNotExist,
    InvoiceDoesNotExist,
    NotAPrescription,
    NotAServiceLine,
    CannotEditInvoice,
    NotThisInvoiceLine(String),
    NotThisStoreInvoice,
    // Internal
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for DeletePrescriptionServiceLineError {
    fn from(error: RepositoryError) -> Self {
        DeletePrescriptionServiceLineError::DatabaseError(error)
    }
}

impl<ERR> From<WithDBError<ERR>> for DeletePrescriptionServiceLineError
where
    ERR: Into<DeletePrescriptionServiceLineError>,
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
        InvoiceLineRowRepository,
        mock::{
            MockDataInserts, mock_draft_outbound_service_line, mock_prescription_a_invoice_line_a,
            mock_store_a, mock_store_c,
        },
        test_db::setup_all_with_data,
    };

    use crate::{
        invoice_line::prescription_service_line::{
            DeletePrescriptionServiceLine, DeletePrescriptionServiceLineError,
            test_data::{extra_data, new_service_line, picked_service_line, verified_service_line},
        },
        service_provider::ServiceProvider,
    };

    type ServiceError = DeletePrescriptionServiceLineError;

    #[actix_rt::test]
    async fn delete_prescription_service_line_errors() {
        let (_, _, connection_manager, _) = setup_all_with_data(
            "delete_prescription_service_line_errors",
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
            service.delete_prescription_service_line(
                &context,
                DeletePrescriptionServiceLine {
                    id: "invalid".to_string(),
                },
            ),
            Err(ServiceError::LineDoesNotExist)
        );

        // NotAPrescription
        assert_eq!(
            service.delete_prescription_service_line(
                &context,
                DeletePrescriptionServiceLine {
                    id: mock_draft_outbound_service_line().id,
                },
            ),
            Err(ServiceError::NotAPrescription)
        );

        // NotAServiceLine
        assert_eq!(
            service.delete_prescription_service_line(
                &context,
                DeletePrescriptionServiceLine {
                    id: mock_prescription_a_invoice_line_a().id,
                },
            ),
            Err(ServiceError::NotAServiceLine)
        );

        // CannotEditInvoice
        assert_eq!(
            service.delete_prescription_service_line(
                &context,
                DeletePrescriptionServiceLine {
                    id: verified_service_line().id,
                },
            ),
            Err(ServiceError::CannotEditInvoice)
        );

        // NotThisStoreInvoice
        context.store_id = mock_store_c().id;
        assert_eq!(
            service.delete_prescription_service_line(
                &context,
                DeletePrescriptionServiceLine {
                    id: new_service_line().id,
                },
            ),
            Err(ServiceError::NotThisStoreInvoice)
        );
    }

    #[actix_rt::test]
    async fn delete_prescription_service_line_success() {
        let (_, connection, connection_manager, _) = setup_all_with_data(
            "delete_prescription_service_line_success",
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

        // New and Picked prescriptions are both editable
        for line in [new_service_line(), picked_service_line()] {
            assert_eq!(
                service.delete_prescription_service_line(
                    &context,
                    DeletePrescriptionServiceLine {
                        id: line.id.clone(),
                    },
                ),
                Ok(line.id.clone())
            );
            assert_eq!(repo.find_one_by_id(&line.id).unwrap(), None);
        }
    }
}
