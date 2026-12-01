use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{RecordBelongsToAnotherStore, RecordNotFound},
    standard_graphql_error::StandardGraphqlError::InternalError,
};

use service::tender::{
    MarkTenderAsSentError as ServiceError, MarkTenderAsSentInput as ServiceInput,
    today_in_time_zone,
};

use super::errors::{
    MarkTenderNotConfirmed, TenderAdvertisedThroughHsh, TenderHasNoInvitedSupplier,
};
use crate::{mutations::mutate_tender_context, queries::parse_time_zone, types::TenderNode};

#[derive(InputObject)]
#[graphql(name = "MarkTenderAsSentInput")]
pub struct MarkAsSentInput {
    pub id: String,
}

#[derive(Interface)]
#[graphql(name = "MarkTenderAsSentErrorInterface")]
#[graphql(field(name = "description", ty = "&str"))]
pub enum MarkAsSentErrorInterface {
    RecordNotFound(RecordNotFound),
    RecordBelongsToAnotherStore(RecordBelongsToAnotherStore),
    MarkTenderNotConfirmed(MarkTenderNotConfirmed),
    TenderAdvertisedThroughHsh(TenderAdvertisedThroughHsh),
    TenderHasNoInvitedSupplier(TenderHasNoInvitedSupplier),
}

#[derive(SimpleObject)]
#[graphql(name = "MarkTenderAsSentError")]
pub struct MarkAsSentError {
    pub error: MarkAsSentErrorInterface,
}

#[derive(Union)]
#[graphql(name = "MarkTenderAsSentResponse")]
pub enum MarkAsSentResponse {
    Error(MarkAsSentError),
    Response(TenderNode),
}

pub fn mark_tender_as_sent(
    ctx: &Context<'_>,
    store_id: &str,
    input: MarkAsSentInput,
    timezone_offset: Option<i32>,
) -> Result<MarkAsSentResponse> {
    let service_context = mutate_tender_context(ctx, store_id)?;
    let time_zone = parse_time_zone(timezone_offset)?;
    let result = ctx.service_provider().tender_service.mark_tender_as_sent(
        &service_context,
        store_id,
        ServiceInput { id: input.id },
        today_in_time_zone(&time_zone),
    );
    match result {
        Ok(tender) => Ok(MarkAsSentResponse::Response(TenderNode::from_domain(
            tender, time_zone,
        ))),
        Err(error) => Ok(MarkAsSentResponse::Error(MarkAsSentError {
            error: map_error(error)?,
        })),
    }
}

fn map_error(error: ServiceError) -> Result<MarkAsSentErrorInterface> {
    use MarkAsSentErrorInterface as Interface;
    let formatted_error = format!("{error:#?}");

    let structured = match error {
        ServiceError::TenderDoesNotExist => Interface::RecordNotFound(RecordNotFound),
        ServiceError::NotThisStoreTender => {
            Interface::RecordBelongsToAnotherStore(RecordBelongsToAnotherStore)
        }
        ServiceError::TenderNotConfirmed => {
            Interface::MarkTenderNotConfirmed(MarkTenderNotConfirmed)
        }
        ServiceError::TenderAdvertisedThroughHsh => {
            Interface::TenderAdvertisedThroughHsh(TenderAdvertisedThroughHsh)
        }
        ServiceError::NoInvitedSupplier => {
            Interface::TenderHasNoInvitedSupplier(TenderHasNoInvitedSupplier)
        }
        ServiceError::UpdatedRecordNotFound | ServiceError::DatabaseError(_) => {
            return Err(InternalError(formatted_error).extend());
        }
    };

    Ok(structured)
}
