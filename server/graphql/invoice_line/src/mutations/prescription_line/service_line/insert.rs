use async_graphql::*;

use graphql_core::standard_graphql_error::{StandardGraphqlError, validate_auth};
use graphql_core::{
    ContextExt,
    simple_generic_errors::{CannotEditInvoice, ForeignKey, ForeignKeyError},
};
use graphql_types::types::InvoiceLineNode;

use repository::InvoiceLine;
use service::auth::{Resource, ResourceAccessRequest};
use service::invoice_line::prescription_service_line::{
    InsertPrescriptionServiceLine as ServiceInput,
    InsertPrescriptionServiceLineError as ServiceError,
};

#[derive(InputObject)]
#[graphql(name = "InsertPrescriptionServiceLineInput")]
pub struct InsertInput {
    pub id: String,
    pub invoice_id: String,
    /// Defaults to the default service item
    pub item_id: Option<String>,
    name: Option<String>,
    total_before_tax: f64,
    tax_percentage: Option<f64>,
    note: Option<String>,
}

#[derive(SimpleObject)]
#[graphql(name = "InsertPrescriptionServiceLineError")]
pub struct InsertError {
    pub error: InsertErrorInterface,
}

#[derive(Union)]
#[graphql(name = "InsertPrescriptionServiceLineResponse")]
pub enum InsertResponse {
    Error(InsertError),
    Response(InvoiceLineNode),
}

pub fn insert(ctx: &Context<'_>, store_id: &str, input: InsertInput) -> Result<InsertResponse> {
    let user = validate_auth(
        ctx,
        &ResourceAccessRequest {
            resource: Resource::MutatePrescription,
            store_id: Some(store_id.to_string()),
            require_central_standalone: false,
        },
    )?;

    let service_provider = ctx.service_provider();
    let service_context = service_provider.context(store_id.to_string(), user.user_id)?;

    map_response(
        service_provider
            .invoice_line_service
            .insert_prescription_service_line(&service_context, input.to_domain()),
    )
}

pub fn map_response(from: Result<InvoiceLine, ServiceError>) -> Result<InsertResponse> {
    let result = match from {
        Ok(invoice_line) => InsertResponse::Response(InvoiceLineNode::from_domain(invoice_line)),
        Err(error) => InsertResponse::Error(InsertError {
            error: map_error(error)?,
        }),
    };

    Ok(result)
}

#[derive(Interface)]
#[graphql(name = "InsertPrescriptionServiceLineErrorInterface")]
#[graphql(field(name = "description", ty = "&str"))]
pub enum InsertErrorInterface {
    CannotEditInvoice(CannotEditInvoice),
    ForeignKeyError(ForeignKeyError),
}

impl InsertInput {
    pub fn to_domain(self) -> ServiceInput {
        let InsertInput {
            id,
            invoice_id,
            item_id,
            name,
            total_before_tax,
            tax_percentage,
            note,
        } = self;

        ServiceInput {
            id,
            invoice_id,
            item_id,
            name,
            total_before_tax,
            tax_percentage,
            note,
        }
    }
}

fn map_error(error: ServiceError) -> Result<InsertErrorInterface> {
    use StandardGraphqlError::*;
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        // Structured Errors
        ServiceError::InvoiceDoesNotExist => {
            return Ok(InsertErrorInterface::ForeignKeyError(ForeignKeyError(
                ForeignKey::InvoiceId,
            )));
        }
        ServiceError::CannotEditInvoice => {
            return Ok(InsertErrorInterface::CannotEditInvoice(
                CannotEditInvoice {},
            ));
        }
        // Standard Graphql Errors
        ServiceError::NotAPrescription => BadUserInput(formatted_error),
        ServiceError::LineAlreadyExists => BadUserInput(formatted_error),
        ServiceError::ItemNotFound => BadUserInput(formatted_error),
        ServiceError::NotAServiceItem => BadUserInput(formatted_error),
        ServiceError::NotThisStoreInvoice => BadUserInput(formatted_error),
        ServiceError::TotalBeforeTaxBelowZero => BadUserInput(formatted_error),
        ServiceError::DatabaseError(_) => InternalError(formatted_error),
        ServiceError::NewlyCreatedLineDoesNotExist => InternalError(formatted_error),
        ServiceError::CannotFindDefaultServiceItem => InternalError(formatted_error),
    };

    Err(graphql_error.extend())
}

#[cfg(test)]
mod test {
    use crate::InvoiceLineMutations;
    use async_graphql::EmptyMutation;
    use graphql_core::{
        assert_graphql_query, assert_standard_graphql_error, test_helpers::setup_graphql_test,
    };

    use repository::{
        InvoiceLine, InvoiceLineRow, StorageConnectionManager, mock::MockDataInserts,
    };
    use serde_json::json;
    use service::{
        invoice_line::{
            InvoiceLineServiceTrait,
            prescription_service_line::{
                InsertPrescriptionServiceLine, InsertPrescriptionServiceLineError,
            },
        },
        service_provider::{ServiceContext, ServiceProvider},
    };

    type ServiceInput = InsertPrescriptionServiceLine;
    type ServiceError = InsertPrescriptionServiceLineError;

    type InsertLineMethod = dyn Fn(ServiceInput) -> Result<InvoiceLine, ServiceError> + Sync + Send;

    pub struct TestService(pub Box<InsertLineMethod>);

    impl InvoiceLineServiceTrait for TestService {
        fn insert_prescription_service_line(
            &self,
            _: &ServiceContext,
            input: ServiceInput,
        ) -> Result<InvoiceLine, ServiceError> {
            self.0(input)
        }
    }

    fn service_provider(
        test_service: TestService,
        connection_manager: &StorageConnectionManager,
    ) -> ServiceProvider {
        let mut service_provider = ServiceProvider::new(connection_manager.clone());
        service_provider.invoice_line_service = Box::new(test_service);
        service_provider
    }

    #[actix_rt::test]
    async fn test_graphql_insert_prescription_service_line() {
        let (_, _, connection_manager, settings) = setup_graphql_test(
            EmptyMutation,
            InvoiceLineMutations,
            "test_graphql_insert_prescription_service_line",
            MockDataInserts::all(),
        )
        .await;

        let mutation = r#"
        mutation ($input: InsertPrescriptionServiceLineInput!, $storeId: String) {
            insertPrescriptionServiceLine(storeId: $storeId, input: $input) {
              ... on InsertPrescriptionServiceLineError {
                error {
                  __typename
                }
              }
              ... on InvoiceLineNode {
                id
              }
            }
          }
        "#;

        let variables = Some(json!({
            "storeId": "store_a",
            "input": {
                "id": "n/a",
                "invoiceId": "n/a",
                "totalBeforeTax": 0,
            }
        }));

        // InvoiceDoesNotExist
        let test_service = TestService(Box::new(|_| Err(ServiceError::InvoiceDoesNotExist)));
        let expected = json!({
            "insertPrescriptionServiceLine": { "error": { "__typename": "ForeignKeyError" } }
        });
        assert_graphql_query!(
            &settings,
            mutation,
            &variables,
            &expected,
            Some(service_provider(test_service, &connection_manager))
        );

        // CannotEditInvoice
        let test_service = TestService(Box::new(|_| Err(ServiceError::CannotEditInvoice)));
        let expected = json!({
            "insertPrescriptionServiceLine": { "error": { "__typename": "CannotEditInvoice" } }
        });
        assert_graphql_query!(
            &settings,
            mutation,
            &variables,
            &expected,
            Some(service_provider(test_service, &connection_manager))
        );

        // NotAPrescription
        let test_service = TestService(Box::new(|_| Err(ServiceError::NotAPrescription)));
        assert_standard_graphql_error!(
            &settings,
            &mutation,
            &variables,
            &"Bad user input",
            None,
            Some(service_provider(test_service, &connection_manager))
        );

        // TotalBeforeTaxBelowZero
        let test_service = TestService(Box::new(|_| Err(ServiceError::TotalBeforeTaxBelowZero)));
        assert_standard_graphql_error!(
            &settings,
            &mutation,
            &variables,
            &"Bad user input",
            None,
            Some(service_provider(test_service, &connection_manager))
        );

        // NewlyCreatedLineDoesNotExist
        let test_service = TestService(Box::new(|_| {
            Err(ServiceError::NewlyCreatedLineDoesNotExist)
        }));
        assert_standard_graphql_error!(
            &settings,
            &mutation,
            &variables,
            &"Internal error",
            None,
            Some(service_provider(test_service, &connection_manager))
        );

        // Success
        let test_service = TestService(Box::new(|input| {
            assert_eq!(
                input,
                ServiceInput {
                    id: "line_id".to_string(),
                    invoice_id: "invoice_id".to_string(),
                    item_id: Some("item_id".to_string()),
                    name: Some("Consultation".to_string()),
                    total_before_tax: 12.5,
                    tax_percentage: Some(10.0),
                    note: Some("note".to_string()),
                }
            );
            Ok(InvoiceLine {
                invoice_line_row: InvoiceLineRow {
                    id: "line_id".to_string(),
                    ..Default::default()
                },
                ..Default::default()
            })
        }));
        let variables = Some(json!({
            "storeId": "store_a",
            "input": {
                "id": "line_id",
                "invoiceId": "invoice_id",
                "itemId": "item_id",
                "name": "Consultation",
                "totalBeforeTax": 12.5,
                "taxPercentage": 10,
                "note": "note"
            }
        }));
        let expected = json!({ "insertPrescriptionServiceLine": { "id": "line_id" } });
        assert_graphql_query!(
            &settings,
            mutation,
            &variables,
            &expected,
            Some(service_provider(test_service, &connection_manager))
        );
    }
}
