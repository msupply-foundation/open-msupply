use async_graphql::*;
use graphql_core::{
    ContextExt, generic_inputs::NullableUpdateInput, simple_generic_errors::RecordNotFound,
    standard_graphql_error::StandardGraphqlError::InternalError,
};
use service::{
    NullableUpdate,
    tender_evaluation::{
        EvaluateTenderQuoteError as ServiceError, EvaluateTenderQuoteInput as ServiceInput,
        EvaluationLine,
    },
};

use super::{
    errors::{
        OutcomeNotAllowedForDirectContracting, PreferredQuoteMustBeAcceptable,
        TenderEvaluationNotStarted, TenderResponseDeadlineNotPassed,
    },
    evaluation_write_context,
    types::{TenderEvaluationLineNode, TenderQuoteEvaluationOutcome},
};
use crate::errors::TenderIsFinalised;

/// A change to a quote's evaluation. A field left out is not changed.
#[derive(InputObject)]
pub struct EvaluateTenderQuoteInput {
    pub tender_id: String,
    /// The quote's id
    pub id: String,
    pub evaluation_outcome: Option<TenderQuoteEvaluationOutcome>,
    /// Marking a quote preferred also marks it acceptable, and takes the mark from the line's
    /// other preferred quote
    pub is_preferred: Option<bool>,
    /// A missing `value`, or blank text, clears the comment
    pub evaluator_comment: Option<NullableUpdateInput<String>>,
}

impl EvaluateTenderQuoteInput {
    pub fn to_domain(self) -> ServiceInput {
        let EvaluateTenderQuoteInput {
            tender_id,
            id,
            evaluation_outcome,
            is_preferred,
            evaluator_comment,
        } = self;
        ServiceInput {
            tender_id,
            id,
            evaluation_outcome: evaluation_outcome.map(Into::into),
            is_preferred,
            evaluator_comment: evaluator_comment.map(|update| NullableUpdate {
                value: update.value,
            }),
        }
    }
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "&str"))]
pub enum EvaluateTenderQuoteErrorInterface {
    /// The tender isn't the store's, or has no quote with the id
    RecordNotFound(RecordNotFound),
    TenderEvaluationNotStarted(TenderEvaluationNotStarted),
    TenderResponseDeadlineNotPassed(TenderResponseDeadlineNotPassed),
    TenderIsFinalised(TenderIsFinalised),
    OutcomeNotAllowedForDirectContracting(OutcomeNotAllowedForDirectContracting),
    PreferredQuoteMustBeAcceptable(PreferredQuoteMustBeAcceptable),
}

#[derive(SimpleObject)]
pub struct EvaluateTenderQuoteError {
    pub error: EvaluateTenderQuoteErrorInterface,
}

#[derive(Union)]
pub enum EvaluateTenderQuoteResponse {
    Error(EvaluateTenderQuoteError),
    /// The quote's line with all its quotes, so marks the server moved are returned too
    Response(TenderEvaluationLineNode),
}

pub fn evaluate_tender_quote(
    ctx: &Context<'_>,
    store_id: &str,
    input: EvaluateTenderQuoteInput,
) -> Result<EvaluateTenderQuoteResponse> {
    let service_context = evaluation_write_context(ctx, store_id)?;
    map_response(
        ctx.service_provider()
            .tender_evaluation_service
            .evaluate_tender_quote(&service_context, store_id, input.to_domain()),
    )
}

fn map_response(from: Result<EvaluationLine, ServiceError>) -> Result<EvaluateTenderQuoteResponse> {
    match from {
        Ok(line) => Ok(EvaluateTenderQuoteResponse::Response(
            TenderEvaluationLineNode::from_domain(line),
        )),
        Err(error) => Ok(EvaluateTenderQuoteResponse::Error(
            EvaluateTenderQuoteError {
                error: map_error(error)?,
            },
        )),
    }
}

fn map_error(error: ServiceError) -> Result<EvaluateTenderQuoteErrorInterface> {
    use EvaluateTenderQuoteErrorInterface as Interface;
    let formatted_error = format!("{error:#?}");

    let structured = match error {
        // A tender in another store isn't one this store can see.
        ServiceError::TenderDoesNotExist
        | ServiceError::NotThisStoreTender
        | ServiceError::TenderQuoteDoesNotExist => Interface::RecordNotFound(RecordNotFound),
        ServiceError::EvaluationNotStarted => {
            Interface::TenderEvaluationNotStarted(TenderEvaluationNotStarted)
        }
        ServiceError::ResponseDeadlineNotPassed { response_deadline } => {
            Interface::TenderResponseDeadlineNotPassed(TenderResponseDeadlineNotPassed {
                response_deadline,
            })
        }
        ServiceError::TenderIsFinalised => Interface::TenderIsFinalised(TenderIsFinalised),
        ServiceError::OutcomeNotAllowedForDirectContracting => {
            Interface::OutcomeNotAllowedForDirectContracting(OutcomeNotAllowedForDirectContracting)
        }
        ServiceError::PreferredMustBeAcceptable => {
            Interface::PreferredQuoteMustBeAcceptable(PreferredQuoteMustBeAcceptable)
        }
        ServiceError::DatabaseError(_) => return Err(InternalError(formatted_error).extend()),
    };

    Ok(structured)
}
