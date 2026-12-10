use async_graphql::*;

use graphql_core::generic_inputs::TaxInput;
use graphql_core::standard_graphql_error::{StandardGraphqlError, validate_auth};
use graphql_core::{
    ContextExt,
    simple_generic_errors::{CannotEditInvoice, ForeignKey, ForeignKeyError, RecordNotFound},
};
use graphql_types::types::InvoiceLineNode;

use repository::InvoiceLine;
use service::auth::{Resource, ResourceAccessRequest};
use service::invoice_line::ShipmentTaxUpdate;
use service::invoice_line::prescription_service_line::{
    UpdatePrescriptionServiceLine as ServiceInput,
    UpdatePrescriptionServiceLineError as ServiceError,
};

#[derive(InputObject)]
#[graphql(name = "UpdatePrescriptionServiceLineInput")]
pub struct UpdateInput {
    pub id: String,
    item_id: Option<String>,
    name: Option<String>,
    total_before_tax: Option<f64>,
    tax: Option<TaxInput>,
    note: Option<String>,
}

pub fn update(ctx: &Context<'_>, store_id: &str, input: UpdateInput) -> Result<UpdateResponse> {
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
            .update_prescription_service_line(&service_context, input.to_domain()),
    )
}

pub fn map_response(from: Result<InvoiceLine, ServiceError>) -> Result<UpdateResponse> {
    let result = match from {
        Ok(invoice_line) => UpdateResponse::Response(InvoiceLineNode::from_domain(invoice_line)),
        Err(error) => UpdateResponse::Error(UpdateError {
            error: map_error(error)?,
        }),
    };

    Ok(result)
}

#[derive(SimpleObject)]
#[graphql(name = "UpdatePrescriptionServiceLineError")]
pub struct UpdateError {
    pub error: UpdateErrorInterface,
}

#[derive(Union)]
#[graphql(name = "UpdatePrescriptionServiceLineResponse")]
pub enum UpdateResponse {
    Error(UpdateError),
    Response(InvoiceLineNode),
}

#[derive(Interface)]
#[graphql(name = "UpdatePrescriptionServiceLineErrorInterface")]
#[graphql(field(name = "description", ty = "&str"))]
pub enum UpdateErrorInterface {
    RecordNotFound(RecordNotFound),
    ForeignKeyError(ForeignKeyError),
    CannotEditInvoice(CannotEditInvoice),
}

impl UpdateInput {
    pub fn to_domain(self) -> ServiceInput {
        let UpdateInput {
            id,
            item_id,
            name,
            total_before_tax,
            tax,
            note,
        } = self;

        ServiceInput {
            id,
            item_id,
            name,
            total_before_tax,
            tax: tax.map(|tax| ShipmentTaxUpdate {
                percentage: tax.percentage,
            }),
            note,
        }
    }
}

fn map_error(error: ServiceError) -> Result<UpdateErrorInterface> {
    use StandardGraphqlError::*;
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        // Structured Errors
        ServiceError::LineDoesNotExist => {
            return Ok(UpdateErrorInterface::RecordNotFound(RecordNotFound {}));
        }
        ServiceError::InvoiceDoesNotExist => {
            return Ok(UpdateErrorInterface::ForeignKeyError(ForeignKeyError(
                ForeignKey::InvoiceId,
            )));
        }
        ServiceError::CannotEditInvoice => {
            return Ok(UpdateErrorInterface::CannotEditInvoice(
                CannotEditInvoice {},
            ));
        }
        // Standard Graphql Errors
        ServiceError::NotAPrescription => BadUserInput(formatted_error),
        ServiceError::NotAServiceLine => BadUserInput(formatted_error),
        ServiceError::ItemNotFound => BadUserInput(formatted_error),
        ServiceError::NotThisInvoiceLine(_) => BadUserInput(formatted_error),
        ServiceError::NotAServiceItem => BadUserInput(formatted_error),
        ServiceError::NotThisStoreInvoice => BadUserInput(formatted_error),
        ServiceError::TotalBeforeTaxBelowZero => BadUserInput(formatted_error),
        ServiceError::DatabaseError(_) => InternalError(formatted_error),
        ServiceError::UpdatedLineDoesNotExist => InternalError(formatted_error),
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
            InvoiceLineServiceTrait, ShipmentTaxUpdate,
            prescription_service_line::{
                UpdatePrescriptionServiceLine, UpdatePrescriptionServiceLineError,
            },
        },
        service_provider::{ServiceContext, ServiceProvider},
    };

    type ServiceInput = UpdatePrescriptionServiceLine;
    type ServiceError = UpdatePrescriptionServiceLineError;

    type UpdateLineMethod = dyn Fn(ServiceInput) -> Result<InvoiceLine, ServiceError> + Sync + Send;

    pub struct TestService(pub Box<UpdateLineMethod>);

    impl InvoiceLineServiceTrait for TestService {
        fn update_prescription_service_line(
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
    async fn test_graphql_update_prescription_service_line() {
        let (_, _, connection_manager, settings) = setup_graphql_test(
            EmptyMutation,
            InvoiceLineMutations,
            "test_graphql_update_prescription_service_line",
            MockDataInserts::all(),
        )
        .await;

        let mutation = r#"
        mutation ($input: UpdatePrescriptionServiceLineInput!, $storeId: String) {
            updatePrescriptionServiceLine(storeId: $storeId, input: $input) {
              ... on UpdatePrescriptionServiceLineError {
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
            "input": { "id": "n/a" }
        }));

        // LineDoesNotExist
        let test_service = TestService(Box::new(|_| Err(ServiceError::LineDoesNotExist)));
        let expected = json!({
            "updatePrescriptionServiceLine": { "error": { "__typename": "RecordNotFound" } }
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
            "updatePrescriptionServiceLine": { "error": { "__typename": "CannotEditInvoice" } }
        });
        assert_graphql_query!(
            &settings,
            mutation,
            &variables,
            &expected,
            Some(service_provider(test_service, &connection_manager))
        );

        // NotAServiceLine
        let test_service = TestService(Box::new(|_| Err(ServiceError::NotAServiceLine)));
        assert_standard_graphql_error!(
            &settings,
            &mutation,
            &variables,
            &"Bad user input",
            None,
            Some(service_provider(test_service, &connection_manager))
        );

        // Success
        let test_service = TestService(Box::new(|input| {
            assert_eq!(
                input,
                ServiceInput {
                    id: "line_id".to_string(),
                    item_id: Some("item_id".to_string()),
                    name: Some("Consultation".to_string()),
                    total_before_tax: Some(12.5),
                    tax: Some(ShipmentTaxUpdate {
                        percentage: Some(10.0)
                    }),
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
                "itemId": "item_id",
                "name": "Consultation",
                "totalBeforeTax": 12.5,
                "tax": { "percentage": 10 },
                "note": "note"
            }
        }));
        let expected = json!({ "updatePrescriptionServiceLine": { "id": "line_id" } });
        assert_graphql_query!(
            &settings,
            mutation,
            &variables,
            &expected,
            Some(service_provider(test_service, &connection_manager))
        );
    }
}
