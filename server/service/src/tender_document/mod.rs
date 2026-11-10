//! A tender's documents (spec/procurement/rules.md, "Documents"). Each version of a document is
//! a `sync_file_reference` row whose record is the `tender_document` row; a version's number is
//! its place among the document's versions that haven't been removed, in upload order.

use repository::{
    EqualFilter, Pagination, RepositoryError, StorageConnection, SyncFileReferenceFilter,
    SyncFileReferenceRepository, SyncFileReferenceRow, SyncFileReferenceSort,
    SyncFileReferenceSortField, TenderDocumentPurpose, TenderDocumentRow, TenderRow, TenderStatus,
};

use crate::service_provider::ServiceContext;

pub mod query;
pub mod remove_version;
pub mod upload;

#[cfg(test)]
mod test;

pub use query::{GetTenderDocumentsError, TenderDocumentWithVersions};
pub use remove_version::{RemoveTenderDocumentVersionError, RemoveTenderDocumentVersionInput};
pub use upload::{
    RecordTenderDocumentUploadInput, StoredTenderDocumentFile, TenderDocumentUploadTarget,
    UploadTenderDocumentError, UploadTenderDocumentInput,
};

/// The `table_name` of a tender document version's `sync_file_reference`, and the folder its
/// file is stored under.
pub const TENDER_DOCUMENT_TABLE_NAME: &str = "tender_document";

/// What a document belongs to: the tender itself or one of its parts.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum TenderDocumentOwner {
    Tender,
    /// An invited supplier, by `tender_supplier` id.
    Supplier(String),
    /// A quote, by `tender_quote` id.
    Quote(String),
    /// A contract record, by `tender_contract` id.
    Contract(String),
}

/// The kind of owner a purpose belongs to.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TenderDocumentOwnerKind {
    Tender,
    Supplier,
    Quote,
    Contract,
}

impl TenderDocumentOwner {
    pub fn kind(&self) -> TenderDocumentOwnerKind {
        match self {
            TenderDocumentOwner::Tender => TenderDocumentOwnerKind::Tender,
            TenderDocumentOwner::Supplier(_) => TenderDocumentOwnerKind::Supplier,
            TenderDocumentOwner::Quote(_) => TenderDocumentOwnerKind::Quote,
            TenderDocumentOwner::Contract(_) => TenderDocumentOwnerKind::Contract,
        }
    }

    fn of(document: &TenderDocumentRow) -> Self {
        match (
            &document.tender_supplier_id,
            &document.tender_quote_id,
            &document.tender_contract_id,
        ) {
            (Some(id), _, _) => TenderDocumentOwner::Supplier(id.clone()),
            (_, Some(id), _) => TenderDocumentOwner::Quote(id.clone()),
            (_, _, Some(id)) => TenderDocumentOwner::Contract(id.clone()),
            (None, None, None) => TenderDocumentOwner::Tender,
        }
    }
}

/// The owner each purpose belongs to. A contract record's documents also need the "see
/// commercially sensitive contracts" permission, to upload, remove or open.
pub fn purpose_owner_kind(purpose: TenderDocumentPurpose) -> TenderDocumentOwnerKind {
    match purpose {
        TenderDocumentPurpose::Internal
        | TenderDocumentPurpose::ForSuppliers
        | TenderDocumentPurpose::Approval => TenderDocumentOwnerKind::Tender,
        TenderDocumentPurpose::FromSupplier | TenderDocumentPurpose::ReturnedQuoteTemplate => {
            TenderDocumentOwnerKind::Supplier
        }
        TenderDocumentPurpose::ItemSpecific => TenderDocumentOwnerKind::Quote,
        TenderDocumentPurpose::Negotiation
        | TenderDocumentPurpose::SignedAgreement
        | TenderDocumentPurpose::ContractReview => TenderDocumentOwnerKind::Contract,
    }
}

/// Why a document of this purpose can't change at the tender's status, if it can't. Nothing
/// changes at Finalised; documents for suppliers lock when the tender leaves Planning, and the
/// rest stay open until Finalised.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum DocumentLock {
    TenderIsFinalised,
    DocumentsForSuppliersLocked,
}

pub(crate) fn document_lock(
    tender: &TenderRow,
    purpose: TenderDocumentPurpose,
) -> Option<DocumentLock> {
    if tender.status == TenderStatus::Finalised {
        return Some(DocumentLock::TenderIsFinalised);
    }
    if purpose == TenderDocumentPurpose::ForSuppliers && tender.status != TenderStatus::Planning {
        return Some(DocumentLock::DocumentsForSuppliersLocked);
    }
    None
}

/// The document's versions that haven't been removed, oldest first: a version's number is its
/// index plus one.
pub fn tender_document_versions(
    connection: &StorageConnection,
    document_ids: Vec<String>,
) -> Result<Vec<SyncFileReferenceRow>, RepositoryError> {
    Ok(SyncFileReferenceRepository::new(connection)
        .query(
            Pagination::all(),
            Some(
                SyncFileReferenceFilter::new()
                    .table_name(EqualFilter::equal_to(
                        TENDER_DOCUMENT_TABLE_NAME.to_string(),
                    ))
                    .record_id(EqualFilter::equal_any(document_ids))
                    .is_deleted(false),
            ),
            Some(SyncFileReferenceSort {
                key: SyncFileReferenceSortField::CreatedDateTime,
                desc: Some(false),
            }),
        )?
        .into_iter()
        .map(|file| file.sync_file_reference_row)
        .collect())
}

pub trait TenderDocumentServiceTrait: Sync + Send {
    fn get_tender_documents(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        tender_id: &str,
        purpose: Option<TenderDocumentPurpose>,
    ) -> Result<Vec<TenderDocumentWithVersions>, GetTenderDocumentsError> {
        query::get_tender_documents(ctx, store_id, tender_id, purpose)
    }

    fn prepare_tender_document_upload(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: &UploadTenderDocumentInput,
    ) -> Result<TenderDocumentUploadTarget, UploadTenderDocumentError> {
        upload::prepare_tender_document_upload(ctx, store_id, input)
    }

    fn record_tender_document_upload(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: RecordTenderDocumentUploadInput,
    ) -> Result<SyncFileReferenceRow, UploadTenderDocumentError> {
        upload::record_tender_document_upload(ctx, store_id, input)
    }

    fn remove_tender_document_version(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: RemoveTenderDocumentVersionInput,
    ) -> Result<SyncFileReferenceRow, RemoveTenderDocumentVersionError> {
        remove_version::remove_tender_document_version(ctx, store_id, input)
    }
}

pub struct TenderDocumentService;
impl TenderDocumentServiceTrait for TenderDocumentService {}
