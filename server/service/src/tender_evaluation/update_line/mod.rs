//! A tender line's evaluation: its evaluation note, and returning its ranks to cost order
//! (spec/procurement/evaluation/rules.md, "Comments and notes" and "Ranking quotes").

use chrono::{NaiveDate, Utc};
use repository::{RepositoryError, TenderLineRow, TenderLineRowRepository, TransactionError};

use super::{
    read::{EvaluationLine, TenderEvaluationReadError},
    rerank::rerank_line_by_cost,
    write::{
        EvaluationWriteCheckError, LineIdentity, check_evaluation_open, line_after_write,
        log_line_evaluation, non_blank,
    },
};
use crate::{NullableUpdate, service_provider::ServiceContext};

#[cfg(test)]
mod test;

/// A change to a tender line's evaluation. A field left `None` is not changed.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct UpdateTenderLineEvaluationInput {
    pub tender_id: String,
    /// The tender line's id.
    pub id: String,
    pub evaluation_note: Option<NullableUpdate<String>>,
    /// `true` ranks the line's acceptable quotes by cost again, and the line follows cost
    /// from then on. `false` or `None` changes nothing.
    pub return_to_cost_order: Option<bool>,
}

#[derive(Debug, PartialEq)]
pub enum UpdateTenderLineEvaluationError {
    TenderDoesNotExist,
    NotThisStoreTender,
    /// The tender has no line with the id.
    TenderLineDoesNotExist,
    EvaluationNotStarted,
    ResponseDeadlineNotPassed {
        response_deadline: chrono::NaiveDateTime,
    },
    TenderIsFinalised,
    DatabaseError(RepositoryError),
}

/// Changes a tender line's evaluation note, or returns its ranks to cost order, and returns the
/// line with its quotes.
pub fn update_tender_line_evaluation(
    ctx: &ServiceContext,
    store_id: &str,
    input: UpdateTenderLineEvaluationInput,
    today: NaiveDate,
) -> Result<EvaluationLine, UpdateTenderLineEvaluationError> {
    ctx.connection
        .transaction_sync(|connection| {
            let tender = check_evaluation_open(
                connection,
                store_id,
                &input.tender_id,
                Utc::now().naive_utc(),
            )?;
            let repository = TenderLineRowRepository::new(connection);
            let line = repository
                .find_one_by_id(&input.id)?
                .filter(|line| line.tender_id == tender.id)
                .ok_or(UpdateTenderLineEvaluationError::TenderLineDoesNotExist)?;

            let returns_to_cost_order = input.return_to_cost_order == Some(true);
            let updated = TenderLineRow {
                evaluation_note: match &input.evaluation_note {
                    Some(NullableUpdate { value }) => non_blank(value.clone()),
                    None => line.evaluation_note.clone(),
                },
                is_ranked_by_hand: line.is_ranked_by_hand && !returns_to_cost_order,
                ..line.clone()
            };
            if returns_to_cost_order {
                // A line already in cost order is ranked again all the same: its ranks are then
                // whole whatever they were.
                rerank_line_by_cost(connection, &updated)?;
            }
            if updated == line {
                return Ok(());
            }
            repository.upsert_one(&updated)?;

            let identity = LineIdentity::of(connection, &line)?;
            log_line_evaluation(ctx, &tender, &identity, &line, &updated)?;
            Ok(())
        })
        .map_err(|error: TransactionError<UpdateTenderLineEvaluationError>| {
            error.to_inner_error()
        })?;

    Ok(line_after_write(
        ctx,
        store_id,
        &input.tender_id,
        &input.id,
        today,
    )?)
}

impl From<RepositoryError> for UpdateTenderLineEvaluationError {
    fn from(error: RepositoryError) -> Self {
        UpdateTenderLineEvaluationError::DatabaseError(error)
    }
}

impl From<EvaluationWriteCheckError> for UpdateTenderLineEvaluationError {
    fn from(error: EvaluationWriteCheckError) -> Self {
        use EvaluationWriteCheckError as Check;
        use UpdateTenderLineEvaluationError as Error;
        match error {
            Check::TenderDoesNotExist => Error::TenderDoesNotExist,
            Check::NotThisStoreTender => Error::NotThisStoreTender,
            Check::EvaluationNotStarted => Error::EvaluationNotStarted,
            Check::ResponseDeadlineNotPassed { response_deadline } => {
                Error::ResponseDeadlineNotPassed { response_deadline }
            }
            Check::TenderIsFinalised => Error::TenderIsFinalised,
            Check::DatabaseError(error) => Error::DatabaseError(error),
        }
    }
}

impl From<TenderEvaluationReadError> for UpdateTenderLineEvaluationError {
    fn from(error: TenderEvaluationReadError) -> Self {
        use UpdateTenderLineEvaluationError as Error;
        match error {
            TenderEvaluationReadError::TenderDoesNotExist => Error::TenderDoesNotExist,
            TenderEvaluationReadError::NotThisStoreTender => Error::NotThisStoreTender,
            TenderEvaluationReadError::TenderLineDoesNotExist => Error::TenderLineDoesNotExist,
            TenderEvaluationReadError::DatabaseError(error) => Error::DatabaseError(error),
        }
    }
}
