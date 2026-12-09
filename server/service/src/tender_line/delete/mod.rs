use std::collections::{HashMap, HashSet};

use repository::{
    ActivityLogType, RepositoryError, StorageConnection, TenderLineRow, TenderLineRowRepository,
    TenderRow, TransactionError,
};

use crate::{
    InputWithResult,
    activity_log::activity_log_entry,
    service_provider::ServiceContext,
    tender::common::{TenderLookupError, find_store_tender_for_update},
    tender_line::{
        common::{close_line_number_gaps, items_by_id, lines_editable, shown_item_details},
        log::{TenderLineIdentityLog, TenderLineLog, to_json},
    },
};

#[cfg(test)]
mod test;

#[derive(PartialEq, Debug)]
pub enum DeleteTenderLineError {
    TenderLineDoesNotExist,
    /// Lines change only while the tender is in Planning.
    TenderNotInPlanning,
    DatabaseError(RepositoryError),
}

/// Each line is checked on its own, so one that can't be deleted leaves the rest to be deleted.
/// The lines that can be are deleted together, and their tender's other lines renumbered once,
/// so the numbers run from 1 with no gaps. Deleting many lines of a long tender then reads and
/// renumbers its lines once, not once for each line deleted. A database error deletes nothing,
/// and is every line's result.
pub fn delete_tender_lines(
    ctx: &ServiceContext,
    store_id: &str,
    ids: Vec<String>,
) -> Vec<InputWithResult<String, Result<String, DeleteTenderLineError>>> {
    let results = ctx
        .connection
        .transaction_sync(|connection| delete_lines(ctx, connection, store_id, &ids))
        .map_err(|error: TransactionError<RepositoryError>| error.to_inner_error());
    match results {
        Ok(results) => ids
            .into_iter()
            .zip(results)
            .map(|(input, result)| InputWithResult { input, result })
            .collect(),
        Err(error) => ids
            .into_iter()
            .map(|input| InputWithResult {
                input,
                result: Err(DeleteTenderLineError::DatabaseError(error.clone())),
            })
            .collect(),
    }
}

/// Deletes the line and renumbers the lines after it, so the numbers run from 1 with no gaps.
pub fn delete_tender_line(
    ctx: &ServiceContext,
    store_id: &str,
    id: &str,
) -> Result<String, DeleteTenderLineError> {
    delete_tender_lines(ctx, store_id, vec![id.to_string()])
        .pop()
        .map(|line| line.result)
        .unwrap_or(Err(DeleteTenderLineError::TenderLineDoesNotExist))
}

/// Each id's result, in the ids' order.
fn delete_lines(
    ctx: &ServiceContext,
    connection: &StorageConnection,
    store_id: &str,
    ids: &[String],
) -> Result<Vec<Result<String, DeleteTenderLineError>>, RepositoryError> {
    let repository = TenderLineRowRepository::new(connection);
    let lines: HashMap<String, TenderLineRow> = repository
        .find_many_by_id(store_id, ids)?
        .into_iter()
        .map(|line| (line.id.clone(), line))
        .collect();

    // Each tender is read under its lock, as confirming it reads it, so a delete and a confirm
    // run one after the other: lines leave a tender only while it is still in Planning.
    let mut tenders: HashMap<String, TenderRow> = HashMap::new();
    for line in lines.values() {
        if tenders.contains_key(&line.tender_id) {
            continue;
        }
        match find_store_tender_for_update(connection, store_id, &line.tender_id) {
            Ok(tender) => tenders.insert(tender.id.clone(), tender),
            // The store's line always has the store's tender.
            Err(TenderLookupError::DoesNotExist) => None,
            Err(TenderLookupError::DatabaseError(error)) => return Err(error),
        };
    }

    // An id given twice is deleted once: the second time, its line no longer exists. A line that
    // can't be deleted gives the same answer each time it is named.
    let mut deleting: Vec<(&TenderLineRow, &TenderRow)> = Vec::new();
    let mut taken: HashSet<&String> = HashSet::new();
    let results: Vec<_> = ids
        .iter()
        .map(|id| {
            let found = lines
                .get(id)
                .and_then(|line| Some((line, tenders.get(&line.tender_id)?)));
            let Some((line, tender)) = found else {
                return Err(DeleteTenderLineError::TenderLineDoesNotExist);
            };
            if !lines_editable(tender) {
                return Err(DeleteTenderLineError::TenderNotInPlanning);
            }
            if !taken.insert(id) {
                return Err(DeleteTenderLineError::TenderLineDoesNotExist);
            }
            deleting.push((line, tender));
            Ok(id.clone())
        })
        .collect();
    if deleting.is_empty() {
        return Ok(results);
    }

    let items = items_by_id(
        connection,
        deleting
            .iter()
            .map(|(line, _)| line.item_id.clone())
            .collect::<HashSet<_>>()
            .into_iter()
            .collect(),
    )?;
    repository.delete_many(
        &deleting
            .iter()
            .map(|(line, _)| line.id.clone())
            .collect::<Vec<_>>(),
    )?;
    let renumbering: HashSet<&String> = deleting.iter().map(|(_, tender)| &tender.id).collect();
    for tender_id in renumbering {
        close_line_number_gaps(connection, tender_id)?;
    }

    // Each entry holds the number its line had when the delete was asked for.
    for (line, tender) in deleting {
        let item = shown_item_details(&tender.status, line, items.get(&line.item_id));
        activity_log_entry(
            ctx,
            ActivityLogType::TenderLineDeleted,
            Some(tender.id.clone()),
            to_json(&TenderLineLog::new(line, &item)),
            to_json(&TenderLineIdentityLog::new(line, &item)),
        )?;
    }
    Ok(results)
}
