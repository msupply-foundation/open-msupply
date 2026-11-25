//! Judging a quote: its outcome, preferred mark, rank, price adjustment and evaluator comment
//! (spec/procurement/evaluation/rules.md, "Judging a quote", "Ranking quotes", "Adjusted price"
//! and "Comments and notes").

use chrono::{NaiveDate, Utc};
use repository::{
    ActivityLogType, EqualFilter, RepositoryError, StorageConnection, TenderLineRow,
    TenderLineRowRepository, TenderQuoteEvaluationOutcome, TenderQuoteFilter,
    TenderQuoteRepository, TenderQuoteRow, TenderQuoteRowRepository, TenderRow,
    TenderRowRepository, TenderSourcingType, TenderStatus, TransactionError,
};

use super::{
    read::{EvaluationLine, TenderEvaluationReadError},
    rerank::settle_line_ranks,
    write::{
        EvaluationWriteCheckError, LineIdentity, QUOTE_IDENTITY_KEYS, check_evaluation_open,
        line_after_write, log_line_evaluation, non_blank, quote_supplier_name,
    },
};
use crate::{
    NullableUpdate, activity_log::activity_log_entry_with_diff,
    activity_log::activity_log_entry_with_diff_keeping, service_provider::ServiceContext,
};

mod log;
#[cfg(test)]
mod rank_test;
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
    /// A rank given by hand: the quote takes the place, and the quote that held it takes the
    /// quote's old one. The line keeps the evaluators' order from then on. It must be from 1 to
    /// the number of the line's acceptable quotes, and the quote must be acceptable after the
    /// change.
    pub rank: Option<i32>,
    /// A percentage added to the quote's unit cost, or taken off it, for comparing quotes. It
    /// must be more than -100.
    pub price_adjustment_percent: Option<f64>,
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
    /// Only an acceptable quote has a rank.
    RankedQuoteMustBeAcceptable,
    /// A rank must be from 1 to the number of the line's acceptable quotes.
    RankOutOfRange {
        acceptable_quote_count: i32,
    },
    /// A line's preferred quote is ranked 1: it can't be given another rank, and no other quote
    /// can be given 1.
    PreferredQuoteRanksFirst,
    /// An adjustment of -100% or less would make the quote cost nothing or less.
    PriceAdjustmentTooLow,
    DatabaseError(RepositoryError),
}

/// Judges a quote and returns its line, with the marks and ranks the server moved.
///
/// Marking a quote preferred marks it acceptable, takes the mark from the line's other
/// preferred quote and ranks it 1; any other outcome takes its own mark away. Taking the mark
/// off an acceptable quote leaves the ranks as they stand, and the line ranked by hand. A quote
/// that stops being acceptable loses its rank and the ranks after it close up; one that becomes
/// acceptable is ranked by cost, or last on a line ranked by hand. A new price adjustment
/// re-ranks a line that follows cost when quotes are compared on the adjusted unit cost
/// (figures.rs, `compared_unit_cost`). A rank given by hand swaps two places, never the
/// preferred quote's 1. The first outcome recorded on a tender
/// in Responses Received moves it to Evaluation. Judging needs no reason, and none of its log
/// entries is high risk: the judged quote's entry holds every change to it, and a rank the
/// server moved on another quote has none.
pub fn evaluate_tender_quote(
    ctx: &ServiceContext,
    store_id: &str,
    input: EvaluateTenderQuoteInput,
    today: NaiveDate,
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
            let repository = TenderQuoteRowRepository::new(connection);
            if updated != quote {
                repository.upsert_one(&updated)?;
            }

            // A line has at most one preferred quote: the one that loses its mark stays
            // acceptable. Settling the ranks below puts the new preferred quote first, and the
            // old one goes back to its place by cost, or down one on a line ranked by hand.
            let mut unmarked = Vec::new();
            if updated.is_preferred && !quote.is_preferred {
                let others = TenderQuoteRepository::new(connection).query_by_filter(
                    TenderQuoteFilter::new().tender_line_id(EqualFilter::equal_to(line.id.clone())),
                )?;
                for other in others
                    .into_iter()
                    .filter(|other| other.is_preferred && other.id != updated.id)
                {
                    let new = TenderQuoteRow {
                        is_preferred: false,
                        ..other.clone()
                    };
                    repository.upsert_one(&new)?;
                    unmarked.push((other, new));
                }
            }

            let is_acceptable = |quote: &TenderQuoteRow| {
                quote.evaluation_outcome == TenderQuoteEvaluationOutcome::Acceptable
            };

            // Taking the preferred mark off an acceptable quote keeps the order as it stands,
            // so the quote stays first until the evaluators rank the line again.
            let mut current_line = line.clone();
            if quote.is_preferred
                && !updated.is_preferred
                && is_acceptable(&updated)
                && !line.is_ranked_by_hand
            {
                current_line = TenderLineRow {
                    is_ranked_by_hand: true,
                    ..line.clone()
                };
                TenderLineRowRepository::new(connection).upsert_one(&current_line)?;
            }

            // A quote that stops being acceptable loses its rank, and one that becomes
            // acceptable is given one. A newly preferred quote goes first. A new adjustment
            // changes the quote's adjusted unit cost.
            if is_acceptable(&updated) != is_acceptable(&quote)
                || updated.is_preferred != quote.is_preferred
                || updated.price_adjustment_percent != quote.price_adjustment_percent
            {
                settle_line_ranks(connection, &current_line)?;
            }

            let ranked_line = match input.rank {
                Some(rank) => rank_by_hand(connection, &current_line, &updated.id, rank)?,
                None => current_line,
            };

            let judged = repository
                .find_one_by_id(&quote.id)?
                .ok_or(EvaluateTenderQuoteError::TenderQuoteDoesNotExist)?;
            if judged == quote && unmarked.is_empty() && ranked_line == line {
                return Ok(line.id);
            }
            let identity = LineIdentity::of(connection, &line)?;
            log_quote(ctx, &tender, &identity, &quote, &judged)?;
            for (old, new) in &unmarked {
                log_quote(ctx, &tender, &identity, old, new)?;
            }
            // The line's first rank by hand: its ranks are now set by hand.
            log_line_evaluation(ctx, &tender, &identity, &line, &ranked_line)?;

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
        today,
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
    if input
        .price_adjustment_percent
        .is_some_and(|adjustment| !adjustment.is_finite() || adjustment <= -100.0)
    {
        return Err(EvaluateTenderQuoteError::PriceAdjustmentTooLow);
    }
    Ok(())
}

/// Gives the quote `rank` by hand: it takes the place, and the quote that held it takes the
/// quote's old one; every other rank stays. The line is then ranked by hand. Returns the line
/// as it now is. Giving a quote the rank it already has changes nothing.
fn rank_by_hand(
    connection: &StorageConnection,
    line: &TenderLineRow,
    quote_id: &str,
    rank: i32,
) -> Result<TenderLineRow, EvaluateTenderQuoteError> {
    // Ranks left by an earlier version, or by data loaded without them, are made whole
    // first, so the two places swapped are the ones the evaluators see.
    settle_line_ranks(connection, line)?;
    let quotes = TenderQuoteRepository::new(connection).query_by_filter(
        TenderQuoteFilter::new().tender_line_id(EqualFilter::equal_to(line.id.clone())),
    )?;
    let Some(quote) = quotes.iter().find(|quote| quote.id == quote_id) else {
        return Err(EvaluateTenderQuoteError::TenderQuoteDoesNotExist);
    };
    if quote.evaluation_outcome != TenderQuoteEvaluationOutcome::Acceptable {
        return Err(EvaluateTenderQuoteError::RankedQuoteMustBeAcceptable);
    }
    let acceptable_quote_count = quotes
        .iter()
        .filter(|quote| quote.evaluation_outcome == TenderQuoteEvaluationOutcome::Acceptable)
        .count() as i32;
    if rank < 1 || rank > acceptable_quote_count {
        return Err(EvaluateTenderQuoteError::RankOutOfRange {
            acceptable_quote_count,
        });
    }
    if quote.rank == Some(rank) {
        return Ok(line.clone());
    }
    // The preferred quote holds 1: it can't move, and no other quote can take its place.
    let has_preferred = quotes.iter().any(|quote| quote.is_preferred);
    if quote.is_preferred || (has_preferred && rank == 1) {
        return Err(EvaluateTenderQuoteError::PreferredQuoteRanksFirst);
    }

    let repository = TenderQuoteRowRepository::new(connection);
    if let Some(holder) = quotes
        .iter()
        .find(|other| other.id != quote.id && other.rank == Some(rank))
    {
        repository.upsert_one(&TenderQuoteRow {
            rank: quote.rank,
            ..holder.clone()
        })?;
    }
    repository.upsert_one(&TenderQuoteRow {
        rank: Some(rank),
        ..quote.clone()
    })?;

    let ranked_line = TenderLineRow {
        is_ranked_by_hand: true,
        ..line.clone()
    };
    if ranked_line != *line {
        TenderLineRowRepository::new(connection).upsert_one(&ranked_line)?;
    }
    Ok(ranked_line)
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
        price_adjustment_percent: input
            .price_adjustment_percent
            .unwrap_or(quote.price_adjustment_percent),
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
