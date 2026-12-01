use repository::{
    ActivityLogType, RepositoryError, TenderLineRow, TenderLineRowRepository, TransactionError,
};

use crate::{
    activity_log::activity_log_entry,
    service_provider::ServiceContext,
    tender::common::{TenderLookupError, find_store_tender},
    tender_line::{
        common::lines_editable,
        insert::{InsertTenderLineError, InsertTenderLineInput, add_line},
        log::{TenderLinesImportedLog, to_json},
        quantity::TenderLineQuantityInput,
    },
};

#[cfg(test)]
mod test;

/// One row of the file, as the review left it.
#[derive(PartialEq, Debug, Clone, Default)]
pub struct ImportTenderLineInput {
    pub id: String,
    pub item_id: String,
    pub quantity: TenderLineQuantityInput,
    pub supply_conditions: Option<String>,
    pub internal_comment: Option<String>,
}

#[derive(PartialEq, Debug, Clone, Default)]
pub struct ImportTenderLinesInput {
    pub tender_id: String,
    /// The name of the file the lines came from, for the log.
    pub file_name: String,
    /// The name of the master list the lines came from, when they did: the log names it in
    /// place of the file name.
    pub master_list_name: Option<String>,
    /// In the file's row order.
    pub lines: Vec<ImportTenderLineInput>,
}

#[derive(PartialEq, Debug)]
pub enum ImportTenderLinesError {
    TenderDoesNotExist,
    NotThisStoreTender,
    /// Lines change only while the tender is in Planning.
    TenderNotInPlanning,
    /// A row the server rejects as it would reject the line added on its own. No line is
    /// added.
    LineRejected {
        /// The row's place in the input, from 0.
        index: usize,
        id: String,
        error: InsertTenderLineError,
    },
    DatabaseError(RepositoryError),
}

/// Adds a line for each row, numbered after the existing lines in the rows' order, or none
/// when any row is rejected. Existing lines aren't changed.
pub fn import_tender_lines(
    ctx: &ServiceContext,
    store_id: &str,
    input: ImportTenderLinesInput,
) -> Result<Vec<TenderLineRow>, ImportTenderLinesError> {
    ctx.connection
        .transaction_sync(|connection| {
            let tender = find_store_tender(connection, store_id, &input.tender_id)?;
            if !lines_editable(&tender) {
                return Err(ImportTenderLinesError::TenderNotInPlanning);
            }
            let last = TenderLineRowRepository::new(connection)
                .find_max_line_number(&tender.id)?
                .unwrap_or(0);

            let mut added = Vec::with_capacity(input.lines.len());
            for (index, row) in input.lines.into_iter().enumerate() {
                let id = row.id.clone();
                let line = add_line(
                    connection,
                    store_id,
                    &tender,
                    last + index as i64 + 1,
                    InsertTenderLineInput {
                        id: row.id,
                        tender_id: tender.id.clone(),
                        item_id: row.item_id,
                        quantity: row.quantity,
                        supply_conditions: row.supply_conditions,
                        internal_comment: row.internal_comment,
                        estimated_price_per_unit: None,
                    },
                )
                .map_err(|error| ImportTenderLinesError::LineRejected { index, id, error })?;
                added.push(line);
            }

            if !added.is_empty() {
                activity_log_entry(
                    ctx,
                    ActivityLogType::TenderLinesImported,
                    Some(tender.id.clone()),
                    None,
                    to_json(&match input.master_list_name {
                        Some(master_list) => TenderLinesImportedLog {
                            file_name: None,
                            master_list: Some(master_list),
                            number_of_lines: added.len(),
                        },
                        None => TenderLinesImportedLog {
                            file_name: Some(input.file_name),
                            master_list: None,
                            number_of_lines: added.len(),
                        },
                    }),
                )?;
            }
            Ok(added)
        })
        .map_err(|error: TransactionError<ImportTenderLinesError>| error.to_inner_error())
}

impl From<RepositoryError> for ImportTenderLinesError {
    fn from(error: RepositoryError) -> Self {
        ImportTenderLinesError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for ImportTenderLinesError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            TenderLookupError::DoesNotExist => ImportTenderLinesError::TenderDoesNotExist,
            TenderLookupError::NotThisStore => ImportTenderLinesError::NotThisStoreTender,
            TenderLookupError::DatabaseError(error) => ImportTenderLinesError::DatabaseError(error),
        }
    }
}
