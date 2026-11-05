use repository::{
    ActivityLogType, EqualFilter, RepositoryError, StorageConnection, SyncFileReferenceFilter,
    SyncFileReferenceRepository, SyncFileReferenceRowRepository, TenderContractRowRepository,
    TenderDocumentFilter, TenderDocumentRepository, TenderDocumentRowRepository,
    TenderExchangeRateRowRepository, TenderLineFilter, TenderLineRepository,
    TenderLineRowRepository, TenderQuoteRowRepository, TenderRowRepository, TenderStatus,
    TenderSupplierRowRepository, TransactionError,
};

use crate::{
    InputWithResult,
    activity_log::activity_log_entry,
    service_provider::ServiceContext,
    tender::common::{TenderLookupError, find_store_tender, tender_ever_confirmed},
    tender_document::TENDER_DOCUMENT_TABLE_NAME,
};

#[cfg(test)]
mod test;

#[derive(PartialEq, Debug)]
pub enum DeleteTenderError {
    TenderDoesNotExist,
    NotThisStoreTender,
    /// Only a tender in Planning can be deleted.
    TenderNotInPlanning,
    /// A tender that has been confirmed is part of the record, even after it is returned to
    /// Planning: it can only be finalised.
    TenderHasBeenConfirmed,
    DatabaseError(RepositoryError),
}

/// Each tender is checked and deleted on its own, so one that can't be deleted leaves the rest
/// to be deleted.
pub fn delete_tenders(
    ctx: &ServiceContext,
    store_id: &str,
    ids: Vec<String>,
) -> Vec<InputWithResult<String, Result<String, DeleteTenderError>>> {
    ids.into_iter()
        .map(|id| InputWithResult {
            result: delete_tender(ctx, store_id, &id),
            input: id,
        })
        .collect()
}

pub fn delete_tender(
    ctx: &ServiceContext,
    store_id: &str,
    id: &str,
) -> Result<String, DeleteTenderError> {
    ctx.connection
        .transaction_sync(|connection| {
            let tender = find_store_tender(connection, store_id, id)?;
            if tender.status != TenderStatus::Planning {
                return Err(DeleteTenderError::TenderNotInPlanning);
            }
            if tender_ever_confirmed(connection, id)? {
                return Err(DeleteTenderError::TenderHasBeenConfirmed);
            }

            delete_tender_parts(connection, id)?;
            TenderRowRepository::new(connection).delete(id)?;

            // Earlier log entries are kept, with this one added.
            activity_log_entry(
                ctx,
                ActivityLogType::TenderDeleted,
                Some(id.to_string()),
                None,
                None,
            )?;

            Ok(id.to_string())
        })
        .map_err(|error: TransactionError<DeleteTenderError>| error.to_inner_error())
}

/// Deletes every part of the tender: documents (each version's file reference is marked removed,
/// and the file kept), quotes, contracts, invited suppliers, exchange rates and lines.
fn delete_tender_parts(
    connection: &StorageConnection,
    tender_id: &str,
) -> Result<(), RepositoryError> {
    let documents = TenderDocumentRepository::new(connection).query_by_filter(
        TenderDocumentFilter::new().tender_id(EqualFilter::equal_to(tender_id.to_string())),
    )?;
    let document_ids: Vec<String> = documents
        .iter()
        .map(|document| document.id.clone())
        .collect();
    let versions = SyncFileReferenceRepository::new(connection).query_by_filter(
        SyncFileReferenceFilter::new()
            .table_name(EqualFilter::equal_to(
                TENDER_DOCUMENT_TABLE_NAME.to_string(),
            ))
            .record_id(EqualFilter::equal_any(document_ids.clone()))
            .is_deleted(false),
    )?;
    let file_reference_repository = SyncFileReferenceRowRepository::new(connection);
    for version in versions {
        file_reference_repository.delete(&version.sync_file_reference_row.id)?;
    }
    let document_repository = TenderDocumentRowRepository::new(connection);
    for document_id in &document_ids {
        document_repository.delete(document_id)?;
    }

    let line_ids: Vec<String> = TenderLineRepository::new(connection)
        .query_by_filter(
            TenderLineFilter::new().tender_id(EqualFilter::equal_to(tender_id.to_string())),
        )?
        .into_iter()
        .map(|line| line.id)
        .collect();
    let quote_repository = TenderQuoteRowRepository::new(connection);
    for quote in quote_repository.find_many_by_tender_line_ids(&line_ids)? {
        quote_repository.delete(&quote.id)?;
    }

    let supplier_repository = TenderSupplierRowRepository::new(connection);
    let supplier_ids: Vec<String> = supplier_repository
        .find_many_by_tender_id(tender_id)?
        .into_iter()
        .map(|supplier| supplier.id)
        .collect();
    let contract_repository = TenderContractRowRepository::new(connection);
    for contract in contract_repository.find_many_by_tender_supplier_ids(&supplier_ids)? {
        contract_repository.delete(&contract.id)?;
    }
    for supplier_id in &supplier_ids {
        supplier_repository.delete(supplier_id)?;
    }

    let exchange_rate_repository = TenderExchangeRateRowRepository::new(connection);
    for exchange_rate in exchange_rate_repository.find_many_by_tender_id(tender_id)? {
        exchange_rate_repository.delete(&exchange_rate.id)?;
    }

    let line_repository = TenderLineRowRepository::new(connection);
    for line_id in &line_ids {
        line_repository.delete(line_id)?;
    }
    Ok(())
}

impl From<RepositoryError> for DeleteTenderError {
    fn from(error: RepositoryError) -> Self {
        DeleteTenderError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for DeleteTenderError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            TenderLookupError::DoesNotExist => DeleteTenderError::TenderDoesNotExist,
            TenderLookupError::NotThisStore => DeleteTenderError::NotThisStoreTender,
            TenderLookupError::DatabaseError(error) => DeleteTenderError::DatabaseError(error),
        }
    }
}
