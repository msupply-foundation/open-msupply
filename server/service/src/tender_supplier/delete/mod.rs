use repository::{
    ActivityLogType, EqualFilter, RepositoryError, TenderDocumentFilter, TenderDocumentRepository,
    TenderDocumentRowRepository, TenderQuoteFilter, TenderQuoteRepository, TenderSupplierAddedBy,
    TenderSupplierRowRepository, TransactionError,
};

use super::{
    common::{SupplierLog, supplier_name},
    suppliers_locked,
};
use crate::{
    InputWithResult,
    activity_log::activity_log_entry,
    service_provider::ServiceContext,
    tender::common::{TenderLookupError, find_store_tender},
    tender_document::{
        RemoveTenderDocumentVersionError, RemoveTenderDocumentVersionInput,
        remove_version::remove_tender_document_version, tender_document_versions,
    },
};

#[cfg(test)]
mod test;

#[derive(PartialEq, Debug)]
pub enum DeleteTenderSupplierError {
    TenderSupplierDoesNotExist,
    NotThisStoreTender,
    /// Nothing on a finalised tender can change.
    TenderIsFinalised,
    /// Health Supply Hub can't withdraw an invitation, so once the tender is uploaded its invited
    /// suppliers stay.
    TenderUploadedToHsh,
    /// A supplier HSH added stays on the tender.
    SupplierAddedByHsh,
    /// A supplier that has quoted stays on the tender until its quotes are deleted.
    SupplierHasQuotes,
    DatabaseError(RepositoryError),
}

/// Each invited supplier is checked and removed on its own, so one that can't be removed leaves
/// the rest to be removed.
pub fn delete_tender_suppliers(
    ctx: &ServiceContext,
    store_id: &str,
    ids: Vec<String>,
) -> Vec<InputWithResult<String, Result<String, DeleteTenderSupplierError>>> {
    ids.into_iter()
        .map(|id| InputWithResult {
            result: delete_tender_supplier(ctx, store_id, &id),
            input: id,
        })
        .collect()
}

/// Removes an invited supplier with its response details and notes, and its documents: each
/// document version is removed as the core's documents rules say, and logged as such
/// (spec/procurement/sourcing/rules.md, "Inviting suppliers").
pub fn delete_tender_supplier(
    ctx: &ServiceContext,
    store_id: &str,
    id: &str,
) -> Result<String, DeleteTenderSupplierError> {
    ctx.connection
        .transaction_sync(|connection| {
            let row_repository = TenderSupplierRowRepository::new(connection);
            let supplier = row_repository
                .find_one_by_id(id)?
                .ok_or(DeleteTenderSupplierError::TenderSupplierDoesNotExist)?;
            let tender = find_store_tender(connection, store_id, &supplier.tender_id)?;
            if suppliers_locked(&tender) {
                return Err(DeleteTenderSupplierError::TenderIsFinalised);
            }
            if tender.hsh_uploaded_datetime.is_some() {
                return Err(DeleteTenderSupplierError::TenderUploadedToHsh);
            }
            if supplier.added_by == TenderSupplierAddedBy::Hsh {
                return Err(DeleteTenderSupplierError::SupplierAddedByHsh);
            }
            let quotes = TenderQuoteRepository::new(connection).count(Some(
                TenderQuoteFilter::new().tender_supplier_id(EqualFilter::equal_to(id.to_string())),
            ))?;
            if quotes > 0 {
                return Err(DeleteTenderSupplierError::SupplierHasQuotes);
            }

            let documents = TenderDocumentRepository::new(connection).query_by_filter(
                TenderDocumentFilter::new()
                    .tender_supplier_id(EqualFilter::equal_to(id.to_string())),
            )?;
            let document_ids: Vec<String> = documents.into_iter().map(|d| d.id).collect();
            for version in tender_document_versions(connection, document_ids.clone())? {
                remove_tender_document_version(
                    ctx,
                    store_id,
                    RemoveTenderDocumentVersionInput { id: version.id },
                )?;
            }
            let document_repository = TenderDocumentRowRepository::new(connection);
            for document_id in &document_ids {
                document_repository.delete(document_id)?;
            }

            let name = supplier_name(connection, &supplier)?;
            row_repository.delete(id)?;
            activity_log_entry(
                ctx,
                ActivityLogType::TenderSupplierRemoved,
                Some(tender.id.clone()),
                None,
                Some(SupplierLog { supplier: &name }.to_json()),
            )?;

            Ok(id.to_string())
        })
        .map_err(|error: TransactionError<DeleteTenderSupplierError>| error.to_inner_error())
}

impl From<RepositoryError> for DeleteTenderSupplierError {
    fn from(error: RepositoryError) -> Self {
        DeleteTenderSupplierError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for DeleteTenderSupplierError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            // An invited supplier always has its tender.
            TenderLookupError::DoesNotExist => {
                DeleteTenderSupplierError::TenderSupplierDoesNotExist
            }
            TenderLookupError::NotThisStore => DeleteTenderSupplierError::NotThisStoreTender,
            TenderLookupError::DatabaseError(error) => {
                DeleteTenderSupplierError::DatabaseError(error)
            }
        }
    }
}

/// A supplier's document versions can be removed at every status before Finalised, which was
/// checked first, so only a database error is left.
impl From<RemoveTenderDocumentVersionError> for DeleteTenderSupplierError {
    fn from(error: RemoveTenderDocumentVersionError) -> Self {
        match error {
            RemoveTenderDocumentVersionError::DatabaseError(error) => {
                DeleteTenderSupplierError::DatabaseError(error)
            }
            RemoveTenderDocumentVersionError::TenderIsFinalised => {
                DeleteTenderSupplierError::TenderIsFinalised
            }
            RemoveTenderDocumentVersionError::NotThisStoreTender => {
                DeleteTenderSupplierError::NotThisStoreTender
            }
            // A supplier with documents from HSH was added by HSH, and isn't removed
            RemoveTenderDocumentVersionError::VersionDoesNotExist
            | RemoveTenderDocumentVersionError::DocumentsForSuppliersLocked
            | RemoveTenderDocumentVersionError::DownloadedFromHsh => {
                DeleteTenderSupplierError::DatabaseError(RepositoryError::as_db_error(
                    "Couldn't remove a supplier's document version",
                    format!("{error:?}"),
                ))
            }
        }
    }
}
