use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{RecordBelongsToAnotherStore, RecordNotFound},
    standard_graphql_error::StandardGraphqlError::{BadUserInput, InternalError},
};
use repository::TenderRow;
use service::tender::{FinaliseTenderError as ServiceError, FinaliseTenderInput as ServiceInput};

use super::mutate_tender_context;
use crate::{
    errors::{
        FinaliseCommentRequiredForOther, FinaliseReasonNotAllowedAtStatus, TenderAlreadyFinalised,
    },
    queries::parse_time_zone,
    types::{TenderFinaliseReason, TenderNode},
};

#[derive(InputObject)]
#[graphql(name = "FinaliseTenderInput")]
pub struct FinaliseInput {
    pub id: String,
    /// One of the tender's `finaliseReasons`
    pub reason: TenderFinaliseReason,
    /// The explanation, required with OTHER
    pub comment: Option<String>,
}

impl FinaliseInput {
    pub fn to_domain(self) -> ServiceInput {
        let FinaliseInput {
            id,
            reason,
            comment,
        } = self;
        ServiceInput {
            id,
            reason: Some(reason.into()),
            comment,
        }
    }
}

#[derive(Interface)]
#[graphql(name = "FinaliseTenderErrorInterface")]
#[graphql(field(name = "description", ty = "&str"))]
pub enum FinaliseErrorInterface {
    RecordNotFound(RecordNotFound),
    RecordBelongsToAnotherStore(RecordBelongsToAnotherStore),
    TenderAlreadyFinalised(TenderAlreadyFinalised),
    FinaliseReasonNotAllowedAtStatus(FinaliseReasonNotAllowedAtStatus),
    FinaliseCommentRequiredForOther(FinaliseCommentRequiredForOther),
}

#[derive(SimpleObject)]
#[graphql(name = "FinaliseTenderError")]
pub struct FinaliseError {
    pub error: FinaliseErrorInterface,
}

#[derive(Union)]
#[graphql(name = "FinaliseTenderResponse")]
pub enum FinaliseResponse {
    Error(FinaliseError),
    Response(TenderNode),
}

pub fn finalise_tender(
    ctx: &Context<'_>,
    store_id: &str,
    input: FinaliseInput,
) -> Result<FinaliseResponse> {
    let service_context = mutate_tender_context(ctx, store_id)?;
    map_response(ctx.service_provider().tender_service.finalise_tender(
        &service_context,
        store_id,
        input.to_domain(),
    ))
}

fn map_response(from: Result<TenderRow, ServiceError>) -> Result<FinaliseResponse> {
    match from {
        Ok(tender) => Ok(FinaliseResponse::Response(TenderNode::from_domain(
            tender,
            parse_time_zone(None)?,
        ))),
        Err(error) => Ok(FinaliseResponse::Error(FinaliseError {
            error: map_error(error)?,
        })),
    }
}

fn map_error(error: ServiceError) -> Result<FinaliseErrorInterface> {
    use FinaliseErrorInterface as Interface;
    let formatted_error = format!("{error:#?}");

    let structured = match error {
        ServiceError::TenderDoesNotExist => Interface::RecordNotFound(RecordNotFound),
        ServiceError::NotThisStoreTender => {
            Interface::RecordBelongsToAnotherStore(RecordBelongsToAnotherStore)
        }
        ServiceError::TenderAlreadyFinalised => {
            Interface::TenderAlreadyFinalised(TenderAlreadyFinalised)
        }
        ServiceError::ReasonNotAllowedAtStatus => {
            Interface::FinaliseReasonNotAllowedAtStatus(FinaliseReasonNotAllowedAtStatus)
        }
        ServiceError::CommentRequiredForOther => {
            Interface::FinaliseCommentRequiredForOther(FinaliseCommentRequiredForOther)
        }
        // The input's reason is required, so this can't come from the API.
        ServiceError::ReasonRequired => return Err(BadUserInput(formatted_error).extend()),
        ServiceError::UpdatedRecordNotFound | ServiceError::DatabaseError(_) => {
            return Err(InternalError(formatted_error).extend());
        }
    };

    Ok(structured)
}
