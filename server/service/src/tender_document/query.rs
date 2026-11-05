use repository::{
    EqualFilter, RepositoryError, SyncFileReferenceRow, TenderDocumentFilter,
    TenderDocumentPurpose, TenderDocumentRepository, TenderDocumentRow,
};

use super::tender_document_versions;
use crate::{
    service_provider::ServiceContext,
    tender::common::{TenderLookupError, find_store_tender},
};

/// A document shown on the tender: one with at least one version that hasn't been removed.
#[derive(Clone, Debug, PartialEq)]
pub struct TenderDocumentWithVersions {
    pub document: TenderDocumentRow,
    /// Oldest first; a version's number is its index plus one.
    pub versions: Vec<SyncFileReferenceRow>,
}

#[derive(Debug, PartialEq)]
pub enum GetTenderDocumentsError {
    TenderDoesNotExist,
    NotThisStoreTender,
    DatabaseError(RepositoryError),
}

/// The tender's documents, of one purpose when given, in the order they were first uploaded.
pub fn get_tender_documents(
    ctx: &ServiceContext,
    store_id: &str,
    tender_id: &str,
    purpose: Option<TenderDocumentPurpose>,
) -> Result<Vec<TenderDocumentWithVersions>, GetTenderDocumentsError> {
    let connection = &ctx.connection;
    find_store_tender(connection, store_id, tender_id)?;

    let mut filter =
        TenderDocumentFilter::new().tender_id(EqualFilter::equal_to(tender_id.to_string()));
    if let Some(purpose) = purpose {
        filter = filter.purpose(EqualFilter::equal_to(purpose));
    }
    let documents = TenderDocumentRepository::new(connection).query_by_filter(filter)?;
    let versions = tender_document_versions(
        connection,
        documents
            .iter()
            .map(|document| document.id.clone())
            .collect(),
    )?;

    let mut shown: Vec<TenderDocumentWithVersions> = documents
        .into_iter()
        .filter_map(|document| {
            let versions: Vec<SyncFileReferenceRow> = versions
                .iter()
                .filter(|version| version.record_id == document.id)
                .cloned()
                .collect();
            (!versions.is_empty()).then_some(TenderDocumentWithVersions { document, versions })
        })
        .collect();
    shown.sort_by_key(|document| document.versions[0].created_datetime);
    Ok(shown)
}

impl From<RepositoryError> for GetTenderDocumentsError {
    fn from(error: RepositoryError) -> Self {
        GetTenderDocumentsError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for GetTenderDocumentsError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            TenderLookupError::DoesNotExist => GetTenderDocumentsError::TenderDoesNotExist,
            TenderLookupError::NotThisStore => GetTenderDocumentsError::NotThisStoreTender,
            TenderLookupError::DatabaseError(error) => {
                GetTenderDocumentsError::DatabaseError(error)
            }
        }
    }
}
