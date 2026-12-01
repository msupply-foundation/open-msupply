use repository::{ActivityLogType, RepositoryError, TenderLineRowRepository, TransactionError};

use crate::{
    InputWithResult,
    activity_log::activity_log_entry,
    service_provider::ServiceContext,
    tender_line::{
        common::{
            LineLookupError, find_store_line, line_item_details, lines_editable, renumber_lines,
            tender_lines,
        },
        log::{TenderLineIdentityLog, TenderLineLog, to_json},
    },
};

#[cfg(test)]
mod test;

#[derive(PartialEq, Debug)]
pub enum DeleteTenderLineError {
    TenderLineDoesNotExist,
    NotThisStoreTender,
    /// Lines change only while the tender is in Planning.
    TenderNotInPlanning,
    DatabaseError(RepositoryError),
}

/// Each line is checked and deleted on its own, so one that can't be deleted leaves the rest
/// to be deleted.
pub fn delete_tender_lines(
    ctx: &ServiceContext,
    store_id: &str,
    ids: Vec<String>,
) -> Vec<InputWithResult<String, Result<String, DeleteTenderLineError>>> {
    ids.into_iter()
        .map(|id| InputWithResult {
            result: delete_tender_line(ctx, store_id, &id),
            input: id,
        })
        .collect()
}

/// Deletes the line and renumbers the lines after it, so the numbers run from 1 with no gaps.
pub fn delete_tender_line(
    ctx: &ServiceContext,
    store_id: &str,
    id: &str,
) -> Result<String, DeleteTenderLineError> {
    ctx.connection
        .transaction_sync(|connection| {
            let (line, tender) = find_store_line(connection, store_id, id)?;
            if !lines_editable(&tender) {
                return Err(DeleteTenderLineError::TenderNotInPlanning);
            }
            let item = line_item_details(connection, &tender, &line)?;

            TenderLineRowRepository::new(connection).delete(id)?;
            let after: Vec<_> = tender_lines(connection, &tender.id)?
                .into_iter()
                .filter(|other| other.line_number > line.line_number)
                .map(|other| {
                    let line_number = other.line_number - 1;
                    (other, line_number)
                })
                .collect();
            renumber_lines(connection, &after)?;

            activity_log_entry(
                ctx,
                ActivityLogType::TenderLineDeleted,
                Some(tender.id.clone()),
                to_json(&TenderLineLog::new(&line, &item)),
                to_json(&TenderLineIdentityLog::new(&line, &item)),
            )?;
            Ok(id.to_string())
        })
        .map_err(|error: TransactionError<DeleteTenderLineError>| error.to_inner_error())
}

impl From<RepositoryError> for DeleteTenderLineError {
    fn from(error: RepositoryError) -> Self {
        DeleteTenderLineError::DatabaseError(error)
    }
}

impl From<LineLookupError> for DeleteTenderLineError {
    fn from(error: LineLookupError) -> Self {
        match error {
            LineLookupError::DoesNotExist => DeleteTenderLineError::TenderLineDoesNotExist,
            LineLookupError::NotThisStore => DeleteTenderLineError::NotThisStoreTender,
            LineLookupError::DatabaseError(error) => DeleteTenderLineError::DatabaseError(error),
        }
    }
}
