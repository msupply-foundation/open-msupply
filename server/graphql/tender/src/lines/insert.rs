use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{RecordAlreadyExist, RecordBelongsToAnotherStore, RecordNotFound},
    standard_graphql_error::StandardGraphqlError,
};
use repository::TenderLineRow;
use service::tender_line::{
    InsertTenderLineError as ServiceError, InsertTenderLineInput as ServiceInput,
};

use super::{
    errors::{
        TenderLineInvalidQuantity, TenderLineItemNotVisible, TenderLineNegativeEstimatedPrice,
    },
    line_node,
    types::{TenderLineNode, TenderLineQuantityInput},
};
use crate::{errors::TenderNotInPlanning, mutations::mutate_tender_context};

#[derive(InputObject)]
pub struct InsertTenderLineInput {
    pub id: String,
    pub tender_id: String,
    /// An item visible in the store
    pub item_id: String,
    pub quantity: Option<TenderLineQuantityInput>,
    pub supply_conditions: Option<String>,
    pub internal_comment: Option<String>,
    /// Per unit, in the store's currency
    pub estimated_price_per_unit: Option<f64>,
}

impl InsertTenderLineInput {
    pub fn to_domain(self) -> ServiceInput {
        let InsertTenderLineInput {
            id,
            tender_id,
            item_id,
            quantity,
            supply_conditions,
            internal_comment,
            estimated_price_per_unit,
        } = self;
        ServiceInput {
            id,
            tender_id,
            item_id,
            quantity: quantity.unwrap_or_default().to_domain(),
            supply_conditions,
            internal_comment,
            estimated_price_per_unit,
        }
    }
}

#[derive(Interface)]
#[graphql(name = "InsertTenderLineErrorInterface")]
#[graphql(field(name = "description", ty = "&str"))]
pub enum InsertErrorInterface {
    RecordAlreadyExist(RecordAlreadyExist),
    RecordNotFound(RecordNotFound),
    RecordBelongsToAnotherStore(RecordBelongsToAnotherStore),
    TenderNotInPlanning(TenderNotInPlanning),
    TenderLineItemNotVisible(TenderLineItemNotVisible),
    TenderLineInvalidQuantity(TenderLineInvalidQuantity),
    TenderLineNegativeEstimatedPrice(TenderLineNegativeEstimatedPrice),
}

#[derive(SimpleObject)]
#[graphql(name = "InsertTenderLineError")]
pub struct InsertError {
    pub error: InsertErrorInterface,
}

#[derive(Union)]
#[graphql(name = "InsertTenderLineResponse")]
pub enum InsertResponse {
    Error(InsertError),
    Response(TenderLineNode),
}

/// Adds the line after the tender's last line
pub fn insert_tender_line(
    ctx: &Context<'_>,
    store_id: &str,
    input: InsertTenderLineInput,
) -> Result<InsertResponse> {
    let service_context = mutate_tender_context(ctx, store_id)?;
    let result = ctx
        .service_provider()
        .tender_line_service
        .insert_tender_line(&service_context, store_id, input.to_domain());
    map_response(ctx, store_id, result)
}

fn map_response(
    ctx: &Context<'_>,
    store_id: &str,
    from: Result<TenderLineRow, ServiceError>,
) -> Result<InsertResponse> {
    match from {
        Ok(line) => Ok(InsertResponse::Response(line_node(ctx, store_id, &line)?)),
        Err(error) => Ok(InsertResponse::Error(InsertError {
            error: map_error(error)?,
        })),
    }
}

pub(super) fn map_error(error: ServiceError) -> Result<InsertErrorInterface> {
    use InsertErrorInterface as Interface;
    let formatted_error = format!("{error:#?}");

    let structured = match error {
        ServiceError::TenderLineAlreadyExists => Interface::RecordAlreadyExist(RecordAlreadyExist),
        ServiceError::TenderDoesNotExist => Interface::RecordNotFound(RecordNotFound),
        ServiceError::NotThisStoreTender => {
            Interface::RecordBelongsToAnotherStore(RecordBelongsToAnotherStore)
        }
        ServiceError::TenderNotInPlanning => Interface::TenderNotInPlanning(TenderNotInPlanning),
        // An item that doesn't exist isn't visible in the store either.
        ServiceError::ItemDoesNotExist | ServiceError::ItemNotVisibleInStore => {
            Interface::TenderLineItemNotVisible(TenderLineItemNotVisible)
        }
        ServiceError::InvalidQuantity(problem) => {
            Interface::TenderLineInvalidQuantity(TenderLineInvalidQuantity(problem.into()))
        }
        ServiceError::NegativeEstimatedPrice => {
            Interface::TenderLineNegativeEstimatedPrice(TenderLineNegativeEstimatedPrice)
        }
        ServiceError::NewlyCreatedLineDoesNotExist | ServiceError::DatabaseError(_) => {
            return Err(StandardGraphqlError::InternalError(formatted_error).extend());
        }
    };
    Ok(structured)
}
