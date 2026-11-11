use async_graphql::*;
use graphql_core::{
    ContextExt,
    generic_inputs::NullableUpdateInput,
    simple_generic_errors::{RecordBelongsToAnotherStore, RecordNotFound},
    standard_graphql_error::StandardGraphqlError,
};
use repository::TenderLineRow;
use service::{
    NullableUpdate,
    tender_line::{UpdateTenderLineError as ServiceError, UpdateTenderLineInput as ServiceInput},
};

use super::{
    errors::{TenderLineInvalidQuantity, TenderLineNegativeEstimatedPrice},
    line_node,
    types::{TenderLineNode, TenderLineQuantityInput},
};
use crate::{
    errors::{TenderIsFinalised, TenderNotInPlanning},
    mutations::mutate_tender_context,
};

/// A field left out is not changed; a nullable update with no value clears it. The quantity is
/// replaced as a whole.
#[derive(InputObject)]
pub struct UpdateTenderLineInput {
    pub id: String,
    pub quantity: Option<TenderLineQuantityInput>,
    pub supply_conditions: Option<NullableUpdateInput<String>>,
    /// Changes until the tender is finalised
    pub internal_comment: Option<NullableUpdateInput<String>>,
    /// Per unit, in the store's currency
    pub estimated_price_per_unit: Option<NullableUpdateInput<f64>>,
}

fn nullable<T: InputType>(update: Option<NullableUpdateInput<T>>) -> Option<NullableUpdate<T>> {
    update.map(|update| NullableUpdate {
        value: update.value,
    })
}

impl UpdateTenderLineInput {
    pub fn to_domain(self) -> ServiceInput {
        let UpdateTenderLineInput {
            id,
            quantity,
            supply_conditions,
            internal_comment,
            estimated_price_per_unit,
        } = self;
        ServiceInput {
            id,
            quantity: quantity.map(TenderLineQuantityInput::to_domain),
            supply_conditions: nullable(supply_conditions),
            internal_comment: nullable(internal_comment),
            estimated_price_per_unit: nullable(estimated_price_per_unit),
        }
    }
}

#[derive(Interface)]
#[graphql(name = "UpdateTenderLineErrorInterface")]
#[graphql(field(name = "description", ty = "&str"))]
pub enum UpdateErrorInterface {
    RecordNotFound(RecordNotFound),
    RecordBelongsToAnotherStore(RecordBelongsToAnotherStore),
    TenderNotInPlanning(TenderNotInPlanning),
    TenderIsFinalised(TenderIsFinalised),
    TenderLineInvalidQuantity(TenderLineInvalidQuantity),
    TenderLineNegativeEstimatedPrice(TenderLineNegativeEstimatedPrice),
}

#[derive(SimpleObject)]
#[graphql(name = "UpdateTenderLineError")]
pub struct UpdateError {
    pub error: UpdateErrorInterface,
}

#[derive(Union)]
#[graphql(name = "UpdateTenderLineResponse")]
pub enum UpdateResponse {
    Error(UpdateError),
    Response(TenderLineNode),
}

/// Changes one line's quantity, notes or estimated price. Only the internal comment changes
/// after Planning, until the tender is finalised
pub fn update_tender_line(
    ctx: &Context<'_>,
    store_id: &str,
    input: UpdateTenderLineInput,
) -> Result<UpdateResponse> {
    let service_context = mutate_tender_context(ctx, store_id)?;
    let result = ctx
        .service_provider()
        .tender_line_service
        .update_tender_line(&service_context, store_id, input.to_domain());
    map_response(ctx, store_id, result)
}

fn map_response(
    ctx: &Context<'_>,
    store_id: &str,
    from: Result<TenderLineRow, ServiceError>,
) -> Result<UpdateResponse> {
    match from {
        Ok(line) => Ok(UpdateResponse::Response(line_node(ctx, store_id, &line)?)),
        Err(error) => Ok(UpdateResponse::Error(UpdateError {
            error: map_error(error)?,
        })),
    }
}

fn map_error(error: ServiceError) -> Result<UpdateErrorInterface> {
    use UpdateErrorInterface as Interface;
    let formatted_error = format!("{error:#?}");

    let structured = match error {
        ServiceError::TenderLineDoesNotExist => Interface::RecordNotFound(RecordNotFound),
        ServiceError::NotThisStoreTender => {
            Interface::RecordBelongsToAnotherStore(RecordBelongsToAnotherStore)
        }
        ServiceError::TenderNotInPlanning => Interface::TenderNotInPlanning(TenderNotInPlanning),
        ServiceError::TenderIsFinalised => Interface::TenderIsFinalised(TenderIsFinalised),
        ServiceError::InvalidQuantity(problem) => {
            Interface::TenderLineInvalidQuantity(TenderLineInvalidQuantity(problem.into()))
        }
        ServiceError::NegativeEstimatedPrice => {
            Interface::TenderLineNegativeEstimatedPrice(TenderLineNegativeEstimatedPrice)
        }
        ServiceError::UpdatedLineDoesNotExist | ServiceError::DatabaseError(_) => {
            return Err(StandardGraphqlError::InternalError(formatted_error).extend());
        }
    };
    Ok(structured)
}
