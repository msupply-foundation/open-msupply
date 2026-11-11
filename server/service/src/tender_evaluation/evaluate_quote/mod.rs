//! Judging a quote: its outcome, preferred mark and evaluator comment
//! (spec/procurement/evaluation/rules.md, "Judging a quote" and "Comments and notes").

use chrono::Utc;
use repository::{
    ActivityLogType, EqualFilter, RepositoryError, TenderLineRowRepository,
    TenderQuoteEvaluationOutcome, TenderQuoteFilter, TenderQuoteRepository, TenderQuoteRow,
    TenderQuoteRowRepository, TenderRow, TenderRowRepository, TenderSourcingType, TenderStatus,
    TransactionError,
};

use super::{
    read::{EvaluationLine, TenderEvaluationReadError},
    write::{
        EvaluationWriteCheckError, LineIdentity, QUOTE_IDENTITY_KEYS, check_evaluation_open,
        line_after_write, non_blank, quote_supplier_name,
    },
};
use crate::{
    NullableUpdate, activity_log::activity_log_entry_with_diff,
    activity_log::activity_log_entry_with_diff_keeping, service_provider::ServiceContext,
};

mod log;
#[cfg(test)]
mod test;

use log::{QuoteEvaluationLog, StatusLog};

/// A change to a quote's evaluation. A field left `None` is not changed.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct EvaluateTenderQuoteInput {
    pub tender_id: String,
    /// The quote's id.
    pub id: String,
    pub evaluation_outcome: Option<TenderQuoteEvaluationOutcome>,
    /// Marking a quote preferred also marks it acceptable.
    pub is_preferred: Option<bool>,
    pub evaluator_comment: Option<NullableUpdate<String>>,
}

#[derive(Debug, PartialEq)]
pub enum EvaluateTenderQuoteError {
    TenderDoesNotExist,
    NotThisStoreTender,
    /// The tender has no quote with the id.
    TenderQuoteDoesNotExist,
    EvaluationNotStarted,
    ResponseDeadlineNotPassed {
        response_deadline: chrono::NaiveDateTime,
    },
    TenderIsFinalised,
    /// A direct-contracting tender's quote can only be acceptable or not evaluated.
    OutcomeNotAllowedForDirectContracting,
    /// A preferred quote is acceptable, so it can't be marked preferred and given another
    /// outcome in one change.
    PreferredMustBeAcceptable,
    DatabaseError(RepositoryError),
}

/// Judges a quote and returns its line, with the marks the server moved.
///
/// Marking a quote preferred marks it acceptable and takes the mark from the line's other
/// preferred quote; any other outcome takes its own mark away. The first outcome recorded on a
/// tender in Responses Received moves it to Evaluation. Judging needs no reason, and none of
/// its log entries is high risk.
pub fn evaluate_tender_quote(
    ctx: &ServiceContext,
    store_id: &str,
    input: EvaluateTenderQuoteInput,
) -> Result<EvaluationLine, EvaluateTenderQuoteError> {
    let tender_line_id = ctx
        .connection
        .transaction_sync(|connection| {
            let tender = check_evaluation_open(
                connection,
                store_id,
                &input.tender_id,
                Utc::now().naive_utc(),
            )?;
            let quote = TenderQuoteRowRepository::new(connection)
                .find_one_by_id(&input.id)?
                .ok_or(EvaluateTenderQuoteError::TenderQuoteDoesNotExist)?;
            let line = TenderLineRowRepository::new(connection)
                .find_one_by_id(&quote.tender_line_id)?
                .filter(|line| line.tender_id == tender.id)
                .ok_or(EvaluateTenderQuoteError::TenderQuoteDoesNotExist)?;
            validate(&tender, &input)?;

            let updated = generate(&quote, &input);
            if updated == quote {
                return Ok(line.id);
            }

            let repository = TenderQuoteRowRepository::new(connection);
            repository.upsert_one(&updated)?;
            let identity = LineIdentity::of(connection, &line)?;
            log_quote(ctx, &tender, &identity, &quote, &updated)?;

            // A line has at most one preferred quote: the one that loses its mark stays
            // acceptable.
            if updated.is_preferred && !quote.is_preferred {
                let others = TenderQuoteRepository::new(connection).query_by_filter(
                    TenderQuoteFilter::new().tender_line_id(EqualFilter::equal_to(line.id.clone())),
                )?;
                for other in others
                    .into_iter()
                    .filter(|other| other.is_preferred && other.id != updated.id)
                {
                    let unmarked = TenderQuoteRow {
                        is_preferred: false,
                        ..other.clone()
                    };
                    repository.upsert_one(&unmarked)?;
                    log_quote(ctx, &tender, &identity, &other, &unmarked)?;
                }
            }

            // TO-DO: close up the line's ranks here when the quote stops being acceptable, and
            // rank it when it becomes acceptable (spec/procurement/evaluation/rules.md,
            // "Ranking quotes").

            let records_outcome = updated.evaluation_outcome != quote.evaluation_outcome
                && updated.evaluation_outcome != TenderQuoteEvaluationOutcome::NotEvaluated;
            if tender.status == TenderStatus::ResponsesReceived && records_outcome {
                move_to_evaluation(ctx, &tender)?;
            }

            Ok(line.id)
        })
        .map_err(|error: TransactionError<EvaluateTenderQuoteError>| error.to_inner_error())?;

    Ok(line_after_write(
        ctx,
        store_id,
        &input.tender_id,
        &tender_line_id,
    )?)
}

fn validate(
    tender: &TenderRow,
    input: &EvaluateTenderQuoteInput,
) -> Result<(), EvaluateTenderQuoteError> {
    let marks_preferred = input.is_preferred == Some(true);
    if marks_preferred
        && input
            .evaluation_outcome
            .is_some_and(|outcome| outcome != TenderQuoteEvaluationOutcome::Acceptable)
    {
        return Err(EvaluateTenderQuoteError::PreferredMustBeAcceptable);
    }
    if tender.sourcing_type == TenderSourcingType::DirectContracting
        && (marks_preferred
            || input.evaluation_outcome == Some(TenderQuoteEvaluationOutcome::Disqualified))
    {
        return Err(EvaluateTenderQuoteError::OutcomeNotAllowedForDirectContracting);
    }
    Ok(())
}

/// The quote with the input applied.
fn generate(quote: &TenderQuoteRow, input: &EvaluateTenderQuoteInput) -> TenderQuoteRow {
    let mut evaluation_outcome = input.evaluation_outcome.unwrap_or(quote.evaluation_outcome);
    let mut is_preferred = input.is_preferred.unwrap_or(quote.is_preferred);
    if input.is_preferred == Some(true) {
        evaluation_outcome = TenderQuoteEvaluationOutcome::Acceptable;
    }
    // Only an acceptable quote can be preferred.
    if evaluation_outcome != TenderQuoteEvaluationOutcome::Acceptable {
        is_preferred = false;
    }
    let evaluator_comment = match &input.evaluator_comment {
        Some(NullableUpdate { value }) => non_blank(value.clone()),
        None => quote.evaluator_comment.clone(),
    };
    TenderQuoteRow {
        evaluation_outcome,
        is_preferred,
        evaluator_comment,
        ..quote.clone()
    }
}

fn log_quote(
    ctx: &ServiceContext,
    tender: &TenderRow,
    identity: &LineIdentity,
    old: &TenderQuoteRow,
    new: &TenderQuoteRow,
) -> Result<(), RepositoryError> {
    let supplier = quote_supplier_name(&ctx.connection, old)?;
    activity_log_entry_with_diff_keeping(
        ctx,
        ActivityLogType::TenderQuoteEvaluated,
        Some(tender.id.clone()),
        Some(&QuoteEvaluationLog::new(&supplier, identity, old)),
        &QuoteEvaluationLog::new(&supplier, identity, new),
        QUOTE_IDENTITY_KEYS,
    )
}

/// Recording the first outcome on a tender in Responses Received moves it to Evaluation
/// (spec/procurement/rules.md, "Status lifecycle").
fn move_to_evaluation(ctx: &ServiceContext, tender: &TenderRow) -> Result<(), RepositoryError> {
    let moved = TenderRow {
        status: TenderStatus::Evaluation,
        evaluation_datetime: Some(Utc::now().naive_utc()),
        ..tender.clone()
    };
    TenderRowRepository::new(&ctx.connection).upsert_one(&moved)?;
    activity_log_entry_with_diff(
        ctx,
        ActivityLogType::TenderEvaluation,
        Some(moved.id.clone()),
        Some(&StatusLog::from(tender)),
        &StatusLog::from(&moved),
    )
}

impl From<RepositoryError> for EvaluateTenderQuoteError {
    fn from(error: RepositoryError) -> Self {
        EvaluateTenderQuoteError::DatabaseError(error)
    }
}

impl From<EvaluationWriteCheckError> for EvaluateTenderQuoteError {
    fn from(error: EvaluationWriteCheckError) -> Self {
        use EvaluationWriteCheckError as Check;
        match error {
            Check::TenderDoesNotExist => EvaluateTenderQuoteError::TenderDoesNotExist,
            Check::NotThisStoreTender => EvaluateTenderQuoteError::NotThisStoreTender,
            Check::EvaluationNotStarted => EvaluateTenderQuoteError::EvaluationNotStarted,
            Check::ResponseDeadlineNotPassed { response_deadline } => {
                EvaluateTenderQuoteError::ResponseDeadlineNotPassed { response_deadline }
            }
            Check::TenderIsFinalised => EvaluateTenderQuoteError::TenderIsFinalised,
            Check::DatabaseError(error) => EvaluateTenderQuoteError::DatabaseError(error),
        }
    }
}

impl From<TenderEvaluationReadError> for EvaluateTenderQuoteError {
    fn from(error: TenderEvaluationReadError) -> Self {
        match error {
            TenderEvaluationReadError::TenderDoesNotExist => {
                EvaluateTenderQuoteError::TenderDoesNotExist
            }
            TenderEvaluationReadError::NotThisStoreTender => {
                EvaluateTenderQuoteError::NotThisStoreTender
            }
            TenderEvaluationReadError::TenderLineDoesNotExist => {
                EvaluateTenderQuoteError::TenderQuoteDoesNotExist
            }
            TenderEvaluationReadError::DatabaseError(error) => {
                EvaluateTenderQuoteError::DatabaseError(error)
            }
        }
    }
}
