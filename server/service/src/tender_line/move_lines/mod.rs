use std::collections::HashSet;

use repository::{ActivityLogType, RepositoryError, TenderLineRow, TransactionError};

use crate::{
    activity_log::activity_log_entry,
    service_provider::ServiceContext,
    tender::common::{TenderLookupError, find_store_tender},
    tender_line::{
        common::{items_by_id, lines_editable, renumber_lines, tender_lines},
        log::{MovedLineLog, TenderLinesMovedLog, to_json},
    },
};

#[cfg(test)]
mod test;

#[derive(PartialEq, Debug, Clone, Default)]
pub struct MoveTenderLinesInput {
    pub tender_id: String,
    /// The lines to move. They keep their order among themselves, whatever order they are
    /// given in.
    pub ids: Vec<String>,
    /// Where the first of the moved lines goes.
    pub line_number: i64,
}

#[derive(PartialEq, Debug)]
pub enum MoveTenderLinesError {
    TenderDoesNotExist,
    NotThisStoreTender,
    /// Lines change only while the tender is in Planning.
    TenderNotInPlanning,
    /// The line isn't one of the tender's.
    TenderLineDoesNotExist(String),
    /// The number must be from 1 to the number of lines less the number moved, plus 1, so the
    /// moved lines fit before the end.
    LineNumberOutOfRange {
        max: i64,
    },
    DatabaseError(RepositoryError),
}

/// Moves the lines to the line number and renumbers every line to match. The tender's lines in
/// their new order are returned.
pub fn move_tender_lines(
    ctx: &ServiceContext,
    store_id: &str,
    input: MoveTenderLinesInput,
) -> Result<Vec<TenderLineRow>, MoveTenderLinesError> {
    ctx.connection
        .transaction_sync(|connection| {
            let tender = find_store_tender(connection, store_id, &input.tender_id)?;
            if !lines_editable(&tender) {
                return Err(MoveTenderLinesError::TenderNotInPlanning);
            }
            let lines = tender_lines(connection, &tender.id)?;
            let moving: HashSet<&String> = input.ids.iter().collect();
            if let Some(missing) = input
                .ids
                .iter()
                .find(|id| !lines.iter().any(|line| &line.id == *id))
            {
                return Err(MoveTenderLinesError::TenderLineDoesNotExist(
                    missing.clone(),
                ));
            }
            if moving.is_empty() {
                return Ok(lines);
            }

            let (moved, mut order): (Vec<TenderLineRow>, Vec<TenderLineRow>) = lines
                .iter()
                .cloned()
                .partition(|line| moving.contains(&line.id));
            let max = order.len() as i64 + 1;
            if input.line_number < 1 || input.line_number > max {
                return Err(MoveTenderLinesError::LineNumberOutOfRange { max });
            }
            let at = (input.line_number - 1) as usize;
            order.splice(at..at, moved.iter().cloned());

            let changes: Vec<(TenderLineRow, i64)> = order
                .into_iter()
                .enumerate()
                .map(|(index, line)| (line, index as i64 + 1))
                .filter(|(line, line_number)| line.line_number != *line_number)
                .collect();
            if changes.is_empty() {
                return Ok(lines);
            }
            renumber_lines(connection, &changes)?;

            let items = items_by_id(
                connection,
                moved.iter().map(|line| line.item_id.clone()).collect(),
            )?;
            let item_code = |line: &TenderLineRow| {
                items
                    .get(&line.item_id)
                    .map(|item| item.item_row.code.clone())
                    .unwrap_or_default()
            };
            let new_number = |line: &TenderLineRow| {
                changes
                    .iter()
                    .find(|(changed, _)| changed.id == line.id)
                    .map(|(_, line_number)| *line_number)
                    .unwrap_or(line.line_number)
            };
            let log = |line_number: &dyn Fn(&TenderLineRow) -> i64| TenderLinesMovedLog {
                lines: moved
                    .iter()
                    .map(|line| MovedLineLog {
                        item_code: item_code(line),
                        line_number: line_number(line),
                    })
                    .collect(),
            };
            activity_log_entry(
                ctx,
                ActivityLogType::TenderLinesMoved,
                Some(tender.id.clone()),
                to_json(&log(&|line| line.line_number)),
                to_json(&log(&new_number)),
            )?;

            Ok(tender_lines(connection, &tender.id)?)
        })
        .map_err(|error: TransactionError<MoveTenderLinesError>| error.to_inner_error())
}

impl From<RepositoryError> for MoveTenderLinesError {
    fn from(error: RepositoryError) -> Self {
        MoveTenderLinesError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for MoveTenderLinesError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            TenderLookupError::DoesNotExist => MoveTenderLinesError::TenderDoesNotExist,
            TenderLookupError::NotThisStore => MoveTenderLinesError::NotThisStoreTender,
            TenderLookupError::DatabaseError(error) => MoveTenderLinesError::DatabaseError(error),
        }
    }
}
