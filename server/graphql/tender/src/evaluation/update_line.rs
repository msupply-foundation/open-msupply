use async_graphql::*;
use graphql_core::{
    ContextExt, generic_inputs::NullableUpdateInput, simple_generic_errors::RecordNotFound,
    standard_graphql_error::StandardGraphqlError::InternalError,
};
use service::{
    NullableUpdate,
    tender_evaluation::{
        EvaluationLine, UpdateTenderLineEvaluationError as ServiceError,
        UpdateTenderLineEvaluationInput as ServiceInput,
    },
};

use super::{
    errors::{TenderEvaluationNotStarted, TenderResponseDeadlineNotPassed},
    evaluation_write_context,
    types::TenderEvaluationLineNode,
    user_today,
};
use crate::errors::TenderIsFinalised;

/// A change to a tender line's evaluation. A field left out is not changed.
#[derive(InputObject)]
pub struct UpdateTenderLineEvaluationInput {
    pub tender_id: String,
    /// The tender line's id
    pub id: String,
    /// A missing `value`, or blank text, clears the note
    pub evaluation_note: Option<NullableUpdateInput<String>>,
    /// `true` ranks the line's acceptable quotes by cost again, and the line follows cost from
    /// then on
    pub return_to_cost_order: Option<bool>,
}

impl UpdateTenderLineEvaluationInput {
    pub fn to_domain(self) -> ServiceInput {
        let UpdateTenderLineEvaluationInput {
            tender_id,
            id,
            evaluation_note,
            return_to_cost_order,
        } = self;
        ServiceInput {
            tender_id,
            id,
            evaluation_note: evaluation_note.map(|update| NullableUpdate {
                value: update.value,
            }),
            return_to_cost_order,
        }
    }
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "&str"))]
pub enum UpdateTenderLineEvaluationErrorInterface {
    /// The tender isn't the store's, or has no line with the id
    RecordNotFound(RecordNotFound),
    TenderEvaluationNotStarted(TenderEvaluationNotStarted),
    TenderResponseDeadlineNotPassed(TenderResponseDeadlineNotPassed),
    TenderIsFinalised(TenderIsFinalised),
}

#[derive(SimpleObject)]
pub struct UpdateTenderLineEvaluationError {
    pub error: UpdateTenderLineEvaluationErrorInterface,
}

#[derive(Union)]
pub enum UpdateTenderLineEvaluationResponse {
    Error(UpdateTenderLineEvaluationError),
    /// The line with all its quotes, so ranks the server moved are returned too
    Response(TenderEvaluationLineNode),
}

pub fn update_tender_line_evaluation(
    ctx: &Context<'_>,
    store_id: &str,
    input: UpdateTenderLineEvaluationInput,
    timezone_offset: Option<i32>,
) -> Result<UpdateTenderLineEvaluationResponse> {
    let service_context = evaluation_write_context(ctx, store_id)?;
    let today = user_today(timezone_offset)?;
    map_response(
        ctx.service_provider()
            .tender_evaluation_service
            .update_tender_line_evaluation(&service_context, store_id, input.to_domain(), today),
    )
}

fn map_response(
    from: Result<EvaluationLine, ServiceError>,
) -> Result<UpdateTenderLineEvaluationResponse> {
    match from {
        Ok(line) => Ok(UpdateTenderLineEvaluationResponse::Response(
            TenderEvaluationLineNode::from_domain(line),
        )),
        Err(error) => Ok(UpdateTenderLineEvaluationResponse::Error(
            UpdateTenderLineEvaluationError {
                error: map_error(error)?,
            },
        )),
    }
}

fn map_error(error: ServiceError) -> Result<UpdateTenderLineEvaluationErrorInterface> {
    use UpdateTenderLineEvaluationErrorInterface as Interface;
    let formatted_error = format!("{error:#?}");

    let structured = match error {
        // A tender in another store isn't one this store can see.
        ServiceError::TenderDoesNotExist
        | ServiceError::NotThisStoreTender
        | ServiceError::TenderLineDoesNotExist => Interface::RecordNotFound(RecordNotFound),
        ServiceError::EvaluationNotStarted => {
            Interface::TenderEvaluationNotStarted(TenderEvaluationNotStarted)
        }
        ServiceError::ResponseDeadlineNotPassed { response_deadline } => {
            Interface::TenderResponseDeadlineNotPassed(TenderResponseDeadlineNotPassed {
                response_deadline,
            })
        }
        ServiceError::TenderIsFinalised => Interface::TenderIsFinalised(TenderIsFinalised),
        ServiceError::DatabaseError(_) => return Err(InternalError(formatted_error).extend()),
    };

    Ok(structured)
}
