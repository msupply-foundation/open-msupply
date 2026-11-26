use repository::{
    ActivityLogType, EqualFilter, RepositoryError, StorageConnection, TenderLineFilter,
    TenderLineRepository, TenderLineRow, TenderLineRowRepository, TenderRow, TenderRowRepository,
    TenderStatus, TransactionError,
};

use crate::{
    activity_log::activity_log_entry_with_diff,
    service_provider::ServiceContext,
    tender::{
        common::{TenderLookupError, find_store_tender_for_update},
        confirm::StatusLog,
    },
};

#[cfg(test)]
mod test;

#[derive(PartialEq, Debug, Clone, Default)]
pub struct ReturnTenderToPlanningInput {
    pub id: String,
}

#[derive(PartialEq, Debug)]
pub enum ReturnTenderToPlanningError {
    TenderDoesNotExist,
    NotThisStoreTender,
    /// Only a confirmed tender can be returned to Planning: once it is Advertised, suppliers
    /// have seen it.
    TenderNotConfirmed,
    /// An upload to Health Supply Hub has started, and what HSH holds can't be corrected there.
    TenderUploadedToHsh,
    UpdatedRecordNotFound,
    DatabaseError(RepositoryError),
}

/// Returns a confirmed tender to Planning, so a mistake can be corrected before suppliers see
/// it. Its confirmation is cleared, its lines show their item's current details again, and the
/// log keeps the earlier confirmation (spec/procurement/rules.md, "Status lifecycle").
pub fn return_tender_to_planning(
    ctx: &ServiceContext,
    store_id: &str,
    input: ReturnTenderToPlanningInput,
) -> Result<TenderRow, ReturnTenderToPlanningError> {
    ctx.connection
        .transaction_sync(|connection| {
            let tender = find_store_tender_for_update(connection, store_id, &input.id)?;
            if tender.status != TenderStatus::Confirmed {
                return Err(ReturnTenderToPlanningError::TenderNotConfirmed);
            }
            // Once an upload has started, part of the tender may be on HSH, which can't be
            // corrected there
            if tender.hsh_upload_started() {
                return Err(ReturnTenderToPlanningError::TenderUploadedToHsh);
            }

            let returned = TenderRow {
                status: TenderStatus::Planning,
                confirmed_datetime: None,
                confirmed_by: None,
                ..tender.clone()
            };
            let repository = TenderRowRepository::new(connection);
            repository.upsert_one(&returned)?;
            release_item_details(connection, &returned.id)?;

            activity_log_entry_with_diff(
                ctx,
                ActivityLogType::TenderReturnedToPlanning,
                Some(returned.id.clone()),
                Some(&StatusLog::from(&tender)),
                &StatusLog::from(&returned),
            )?;

            repository
                .find_one_by_id(&returned.id)?
                .ok_or(ReturnTenderToPlanningError::UpdatedRecordNotFound)
        })
        .map_err(|error: TransactionError<ReturnTenderToPlanningError>| error.to_inner_error())
}

/// Blanks what each line kept at confirmation, so it shows its item's current details again.
fn release_item_details(
    connection: &StorageConnection,
    tender_id: &str,
) -> Result<(), RepositoryError> {
    let lines = TenderLineRepository::new(connection).query_by_filter(
        TenderLineFilter::new().tender_id(EqualFilter::equal_to(tender_id.to_string())),
    )?;
    let line_repository = TenderLineRowRepository::new(connection);
    for line in lines {
        line_repository.upsert_one(&TenderLineRow {
            item_name: None,
            unit_name: None,
            product_specifications: None,
            ..line
        })?;
    }
    Ok(())
}

impl From<RepositoryError> for ReturnTenderToPlanningError {
    fn from(error: RepositoryError) -> Self {
        ReturnTenderToPlanningError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for ReturnTenderToPlanningError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            TenderLookupError::DoesNotExist => ReturnTenderToPlanningError::TenderDoesNotExist,
            TenderLookupError::NotThisStore => ReturnTenderToPlanningError::NotThisStoreTender,
            TenderLookupError::DatabaseError(error) => {
                ReturnTenderToPlanningError::DatabaseError(error)
            }
        }
    }
}
