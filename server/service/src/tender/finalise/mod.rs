use chrono::Utc;
use repository::{
    ActivityLogType, RepositoryError, TenderFinaliseReason, TenderRow, TenderRowRepository,
    TenderStatus, TransactionError,
};
use serde::Serialize;

use crate::{
    activity_log::activity_log_entry_with_diff,
    service_provider::ServiceContext,
    tender::common::{TenderLookupError, enum_text, find_store_tender},
};

#[cfg(test)]
mod test;

#[derive(PartialEq, Debug, Clone, Default)]
pub struct FinaliseTenderInput {
    pub id: String,
    pub reason: Option<TenderFinaliseReason>,
    /// The explanation, required with `Other`.
    pub comment: Option<String>,
}

#[derive(PartialEq, Debug)]
pub enum FinaliseTenderError {
    TenderDoesNotExist,
    NotThisStoreTender,
    TenderAlreadyFinalised,
    ReasonRequired,
    /// Only the reasons that fit the tender's status can be given.
    ReasonNotAllowedAtStatus,
    /// `Other` needs an explanation.
    CommentRequiredForOther,
    UpdatedRecordNotFound,
    DatabaseError(RepositoryError),
}

/// A tender can be finalised from any status other than Finalised, with a reason that fits its
/// status (spec/procurement/rules.md, "Finalising a tender").
pub fn finalise_tender(
    ctx: &ServiceContext,
    store_id: &str,
    input: FinaliseTenderInput,
) -> Result<TenderRow, FinaliseTenderError> {
    ctx.connection
        .transaction_sync(|connection| {
            find_store_tender(connection, store_id, &input.id)?;
            // Read under the tender row's lock, so every column but the finalisation is written
            // back as it is: a rates confirmation in flight waits for this change, or this one
            // for it, and neither undoes the other.
            let repository = TenderRowRepository::new(connection);
            let tender = repository
                .find_one_by_id_for_update(&input.id)?
                .ok_or(FinaliseTenderError::TenderDoesNotExist)?;
            let reason = validate(&tender, &input)?;

            let finalised = TenderRow {
                status: TenderStatus::Finalised,
                finalised_datetime: Some(Utc::now().naive_utc()),
                finalise_reason: Some(reason),
                finalise_comment: input
                    .comment
                    .clone()
                    .filter(|comment| !comment.trim().is_empty()),
                ..tender.clone()
            };
            repository.upsert_one(&finalised)?;

            activity_log_entry_with_diff(
                ctx,
                ActivityLogType::TenderFinalised,
                Some(finalised.id.clone()),
                Some(&FinaliseLog::from(&tender)),
                &FinaliseLog::from(&finalised),
            )?;

            repository
                .find_one_by_id(&finalised.id)?
                .ok_or(FinaliseTenderError::UpdatedRecordNotFound)
        })
        .map_err(|error: TransactionError<FinaliseTenderError>| error.to_inner_error())
}

fn validate(
    tender: &TenderRow,
    input: &FinaliseTenderInput,
) -> Result<TenderFinaliseReason, FinaliseTenderError> {
    if tender.status == TenderStatus::Finalised {
        return Err(FinaliseTenderError::TenderAlreadyFinalised);
    }
    let reason = input.reason.ok_or(FinaliseTenderError::ReasonRequired)?;
    if !finalise_reasons_for_status(tender.status).contains(&reason) {
        return Err(FinaliseTenderError::ReasonNotAllowedAtStatus);
    }
    let has_comment = input
        .comment
        .as_deref()
        .is_some_and(|comment| !comment.trim().is_empty());
    if reason == TenderFinaliseReason::Other && !has_comment {
        return Err(FinaliseTenderError::CommentRequiredForOther);
    }
    Ok(reason)
}

/// The reasons a tender at this status can be finalised with. None at Finalised.
pub fn finalise_reasons_for_status(status: TenderStatus) -> Vec<TenderFinaliseReason> {
    use TenderFinaliseReason as Reason;
    match status {
        TenderStatus::Planning | TenderStatus::Confirmed => {
            vec![Reason::DidNotProgress, Reason::Other]
        }
        TenderStatus::Advertised => {
            vec![Reason::Withdrawn, Reason::NoQuotesReceived, Reason::Other]
        }
        TenderStatus::ResponsesReceived | TenderStatus::Evaluation => {
            vec![Reason::NoAcceptableQuotesReceived, Reason::Other]
        }
        TenderStatus::NegotiationAndAward => vec![
            Reason::NoFurtherOrdersToBeMade,
            Reason::SupplyTermEnded,
            Reason::Other,
        ],
        TenderStatus::Finalised => vec![],
    }
}

/// What finalising changes, as its log entry holds it.
#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
struct FinaliseLog {
    status: String,
    finalise_reason: Option<String>,
    finalise_comment: Option<String>,
}

impl From<&TenderRow> for FinaliseLog {
    fn from(tender: &TenderRow) -> Self {
        FinaliseLog {
            status: tender.status.as_ref().to_string(),
            finalise_reason: enum_text(&tender.finalise_reason),
            finalise_comment: tender.finalise_comment.clone(),
        }
    }
}

impl From<RepositoryError> for FinaliseTenderError {
    fn from(error: RepositoryError) -> Self {
        FinaliseTenderError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for FinaliseTenderError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            TenderLookupError::DoesNotExist => FinaliseTenderError::TenderDoesNotExist,
            TenderLookupError::NotThisStore => FinaliseTenderError::NotThisStoreTender,
            TenderLookupError::DatabaseError(error) => FinaliseTenderError::DatabaseError(error),
        }
    }
}
