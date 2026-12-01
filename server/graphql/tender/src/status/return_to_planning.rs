use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{RecordBelongsToAnotherStore, RecordNotFound},
    standard_graphql_error::StandardGraphqlError::InternalError,
};
use repository::TenderRow;
use service::tender::{
    ReturnTenderToPlanningError as ServiceError, ReturnTenderToPlanningInput as ServiceInput,
};

use super::errors::ReturnTenderNotConfirmed;
use crate::errors::TenderUploadedToHsh;
use crate::{mutations::mutate_tender_context, queries::parse_time_zone, types::TenderNode};

#[derive(InputObject)]
#[graphql(name = "ReturnTenderToPlanningInput")]
pub struct ReturnToPlanningInput {
    pub id: String,
}

#[derive(Interface)]
#[graphql(name = "ReturnTenderToPlanningErrorInterface")]
#[graphql(field(name = "description", ty = "&str"))]
pub enum ReturnToPlanningErrorInterface {
    RecordNotFound(RecordNotFound),
    RecordBelongsToAnotherStore(RecordBelongsToAnotherStore),
    ReturnTenderNotConfirmed(ReturnTenderNotConfirmed),
    TenderUploadedToHsh(TenderUploadedToHsh),
}

#[derive(SimpleObject)]
#[graphql(name = "ReturnTenderToPlanningError")]
pub struct ReturnToPlanningError {
    pub error: ReturnToPlanningErrorInterface,
}

#[derive(Union)]
#[graphql(name = "ReturnTenderToPlanningResponse")]
pub enum ReturnToPlanningResponse {
    Error(ReturnToPlanningError),
    Response(TenderNode),
}

/// Needs "create and edit tenders" (spec/procurement/sourcing/rules.md, "Abilities").
pub fn return_tender_to_planning(
    ctx: &Context<'_>,
    store_id: &str,
    input: ReturnToPlanningInput,
) -> Result<ReturnToPlanningResponse> {
    let service_context = mutate_tender_context(ctx, store_id)?;
    map_response(
        ctx.service_provider()
            .tender_service
            .return_tender_to_planning(&service_context, store_id, ServiceInput { id: input.id }),
    )
}

fn map_response(from: Result<TenderRow, ServiceError>) -> Result<ReturnToPlanningResponse> {
    match from {
        Ok(tender) => Ok(ReturnToPlanningResponse::Response(TenderNode::from_domain(
            tender,
            parse_time_zone(None)?,
        ))),
        Err(error) => Ok(ReturnToPlanningResponse::Error(ReturnToPlanningError {
            error: map_error(error)?,
        })),
    }
}

fn map_error(error: ServiceError) -> Result<ReturnToPlanningErrorInterface> {
    use ReturnToPlanningErrorInterface as Interface;
    let formatted_error = format!("{error:#?}");

    let structured = match error {
        ServiceError::TenderDoesNotExist => Interface::RecordNotFound(RecordNotFound),
        ServiceError::NotThisStoreTender => {
            Interface::RecordBelongsToAnotherStore(RecordBelongsToAnotherStore)
        }
        ServiceError::TenderNotConfirmed => {
            Interface::ReturnTenderNotConfirmed(ReturnTenderNotConfirmed)
        }
        ServiceError::TenderUploadedToHsh => Interface::TenderUploadedToHsh(TenderUploadedToHsh),
        ServiceError::UpdatedRecordNotFound | ServiceError::DatabaseError(_) => {
            return Err(InternalError(formatted_error).extend());
        }
    };

    Ok(structured)
}
