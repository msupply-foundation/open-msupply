use chrono::Utc;
use repository::{
    ActivityLogType, RepositoryError, TenderDocumentRowRepository, TenderDocumentVersionRow,
    TenderDocumentVersionRowRepository, TransactionError,
};
use serde_json::json;

use super::{DocumentLock, document_lock, tender_document_versions};
use crate::{
    activity_log::activity_log_entry,
    service_provider::ServiceContext,
    tender::common::{TenderLookupError, find_store_tender},
};

#[derive(Clone, Debug, PartialEq)]
pub struct RemoveTenderDocumentVersionInput {
    /// The `tender_document_version` id.
    pub id: String,
}

#[derive(Debug, PartialEq)]
pub enum RemoveTenderDocumentVersionError {
    /// No tender document version has the id, or it has been removed.
    VersionDoesNotExist,
    NotThisStoreTender,
    /// Nothing on a finalised tender can change.
    TenderIsFinalised,
    /// Documents for suppliers lock when the tender leaves Planning.
    DocumentsForSuppliersLocked,
    /// The version Health Supply Hub sent, which the tender keeps.
    DownloadedFromHsh,
    DatabaseError(RepositoryError),
}

/// Hides the version from the tender by marking it removed; the file is kept.
/// The versions after it move down one number, and a document with no version left is no
/// longer shown.
pub fn remove_tender_document_version(
    ctx: &ServiceContext,
    store_id: &str,
    input: RemoveTenderDocumentVersionInput,
) -> Result<TenderDocumentVersionRow, RemoveTenderDocumentVersionError> {
    ctx.connection
        .transaction_sync(|connection| {
            let version_repository = TenderDocumentVersionRowRepository::new(connection);
            let version = version_repository
                .find_one_by_id(&input.id)?
                .filter(|version| version.removed_datetime.is_none())
                .ok_or(RemoveTenderDocumentVersionError::VersionDoesNotExist)?;
            let document = TenderDocumentRowRepository::new(connection)
                .find_one_by_id(&version.tender_document_id)?
                .ok_or(RemoveTenderDocumentVersionError::VersionDoesNotExist)?;
            let tender = find_store_tender(connection, store_id, &document.tender_id)?;
            match document_lock(&tender, document.purpose) {
                Some(DocumentLock::TenderIsFinalised) => {
                    return Err(RemoveTenderDocumentVersionError::TenderIsFinalised);
                }
                Some(DocumentLock::DocumentsForSuppliersLocked) => {
                    return Err(RemoveTenderDocumentVersionError::DocumentsForSuppliersLocked);
                }
                // A quote exists only from Responses Received, so a quote's document is never
                // removed before its window opens.
                Some(DocumentLock::QuoteDocumentsNotOpen) | None => {}
            }

            let version_number = tender_document_versions(connection, vec![document.id.clone()])?
                .iter()
                .position(|existing| existing.id == version.id)
                .map(|index| index + 1);
            // A document from HSH starts with HSH's file; a version a user added after it can go
            if document.hsh_file_id.is_some() && version_number == Some(1) {
                return Err(RemoveTenderDocumentVersionError::DownloadedFromHsh);
            }
            version_repository.mark_removed(&version.id, Utc::now().naive_utc())?;

            activity_log_entry(
                ctx,
                ActivityLogType::TenderDocumentVersionRemoved,
                Some(tender.id.clone()),
                Some(
                    json!({
                        "document-id": document.id,
                        "purpose": document.purpose.as_ref(),
                        "file-name": version.file_name,
                        "version": version_number,
                    })
                    .to_string(),
                ),
                None,
            )?;

            version_repository
                .find_one_by_id(&version.id)?
                .ok_or(RemoveTenderDocumentVersionError::VersionDoesNotExist)
        })
        .map_err(|error: TransactionError<RemoveTenderDocumentVersionError>| error.to_inner_error())
}

impl From<RepositoryError> for RemoveTenderDocumentVersionError {
    fn from(error: RepositoryError) -> Self {
        RemoveTenderDocumentVersionError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for RemoveTenderDocumentVersionError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            // A document always has its tender.
            TenderLookupError::DoesNotExist => {
                RemoveTenderDocumentVersionError::VersionDoesNotExist
            }
            TenderLookupError::NotThisStore => RemoveTenderDocumentVersionError::NotThisStoreTender,
            TenderLookupError::DatabaseError(error) => {
                RemoveTenderDocumentVersionError::DatabaseError(error)
            }
        }
    }
}
