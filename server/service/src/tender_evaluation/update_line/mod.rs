//! A tender line's evaluation: its evaluation note (spec/procurement/evaluation/rules.md,
//! "Comments and notes").

use chrono::Utc;
use repository::{
    ActivityLogType, RepositoryError, TenderLineRow, TenderLineRowRepository, TransactionError,
};
use serde::Serialize;

use super::{
    read::{EvaluationLine, TenderEvaluationReadError},
    write::{
        EvaluationWriteCheckError, LINE_IDENTITY_KEYS, LineIdentity, check_evaluation_open,
        line_after_write, non_blank,
    },
};
use crate::{
    NullableUpdate, activity_log::activity_log_entry_with_diff_keeping,
    service_provider::ServiceContext,
};

#[cfg(test)]
mod test;

/// A change to a tender line's evaluation. A field left `None` is not changed.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct UpdateTenderLineEvaluationInput {
    pub tender_id: String,
    /// The tender line's id.
    pub id: String,
    pub evaluation_note: Option<NullableUpdate<String>>,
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

/// Changes a tender line's evaluation and returns the line with its quotes.
pub fn update_tender_line_evaluation(
    ctx: &ServiceContext,
    store_id: &str,
    input: UpdateTenderLineEvaluationInput,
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

            let updated = TenderLineRow {
                evaluation_note: match &input.evaluation_note {
                    Some(NullableUpdate { value }) => non_blank(value.clone()),
                    None => line.evaluation_note.clone(),
                },
                ..line.clone()
            };
            if updated == line {
                return Ok(());
            }
            repository.upsert_one(&updated)?;

            let identity = LineIdentity::of(connection, &line)?;
            activity_log_entry_with_diff_keeping(
                ctx,
                ActivityLogType::TenderLineEvaluationChanged,
                Some(tender.id.clone()),
                Some(&LineEvaluationLog::new(&identity, &line)),
                &LineEvaluationLog::new(&identity, &updated),
                LINE_IDENTITY_KEYS,
            )?;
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
    )?)
}

/// A line's evaluation as a "tender line's evaluation changed" entry holds it: the line, then
/// the old and new note (spec/procurement/evaluation/data.md).
#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
struct LineEvaluationLog {
    #[serde(flatten)]
    line: LineIdentity,
    evaluation_note: Option<String>,
}

impl LineEvaluationLog {
    fn new(identity: &LineIdentity, line: &TenderLineRow) -> LineEvaluationLog {
        LineEvaluationLog {
            line: identity.clone(),
            evaluation_note: line.evaluation_note.clone(),
        }
    }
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
