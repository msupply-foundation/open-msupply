//! A tender's documents (spec/procurement/rules.md, "Documents"). Each version of a document is
//! a `tender_document_version` row; a version's number is its place among the document's
//! versions that haven't been removed, in upload order.

use repository::{
    EqualFilter, PermissionType, RepositoryError, StorageConnection, TenderDocumentPurpose,
    TenderDocumentRow, TenderDocumentVersionRow, TenderDocumentVersionRowRepository, TenderRow,
    TenderStatus, UserPermissionFilter, UserPermissionRepository,
};

use crate::service_provider::ServiceContext;

pub mod query;
pub mod remove_version;
pub mod upload;

#[cfg(test)]
mod test;

pub use query::{GetTenderDocumentsError, TenderDocumentWithVersions, TenderDocumentsFilter};
pub use remove_version::{RemoveTenderDocumentVersionError, RemoveTenderDocumentVersionInput};
pub use upload::{
    RecordReturnedQuoteTemplateInput, RecordTenderDocumentUploadInput, StoredTenderDocumentFile,
    TenderDocumentUploadTarget, UploadTenderDocumentError, UploadTenderDocumentInput,
};

/// The table name a tender document's files are stored and downloaded under: a version's file
/// is at `sync_files/tender_document/{document id}/{version id}`. Only the folder is shared
/// with synced files; the versions are `tender_document_version` rows, which never sync.
pub const TENDER_DOCUMENT_TABLE_NAME: &str = "tender_document";

/// Whether a request for a stored file is for a tender document's file: one whose id is a
/// tender document version's, or one asked for under the tender document folder. The folder
/// is matched whatever its case, since a file system that ignores case finds the folder that
/// way too. Such a file is served only through the tender's permission checks, never to
/// another site.
pub fn is_tender_document_file(
    connection: &StorageConnection,
    table_name: &str,
    file_id: &str,
) -> Result<bool, RepositoryError> {
    Ok(table_name.eq_ignore_ascii_case(TENDER_DOCUMENT_TABLE_NAME)
        // Any store's: the generic file routes refuse every tender document version's file
        || TenderDocumentVersionRowRepository::new(connection)
            .find_one_by_id_any_store(file_id)?
            .is_some())
}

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

/// The owner each purpose belongs to. An invited supplier's and a quote's documents also need
/// the "view suppliers' quotes" permission, and a contract record's the "see commercially
/// sensitive contracts" permission, to upload, remove or open.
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
/// changes at Finalised; documents for suppliers lock when the tender leaves Planning; a quote's
/// documents open at Responses Received, when quotes first exist; the rest (the supplier's
/// documents among them) stay open until Finalised.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum DocumentLock {
    TenderIsFinalised,
    DocumentsForSuppliersLocked,
    QuoteDocumentsNotOpen,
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
    let before_quotes = matches!(
        tender.status,
        TenderStatus::Planning | TenderStatus::Confirmed | TenderStatus::Advertised
    );
    if purpose_owner_kind(purpose) == TenderDocumentOwnerKind::Quote && before_quotes {
        return Some(DocumentLock::QuoteDocumentsNotOpen);
    }
    None
}

/// Whether the user can view suppliers' quotes in the store, which an invited supplier's and a
/// quote's documents need.
pub(crate) fn can_view_supplier_documents(
    connection: &StorageConnection,
    user_id: &str,
    store_id: &str,
) -> Result<bool, RepositoryError> {
    Ok(UserPermissionRepository::new(connection).count(Some(
        UserPermissionFilter::new()
            .user_id(EqualFilter::equal_to(user_id.to_string()))
            .store_id(EqualFilter::equal_to(store_id.to_string()))
            .permission(EqualFilter::equal_to(PermissionType::TenderQuoteQuery)),
    ))? > 0)
}

/// Whether a document of the purpose belongs to an invited supplier or a quote.
pub fn is_supplier_or_quote_document(purpose: TenderDocumentPurpose) -> bool {
    matches!(
        purpose_owner_kind(purpose),
        TenderDocumentOwnerKind::Supplier | TenderDocumentOwnerKind::Quote
    )
}

/// The documents' versions that haven't been removed, oldest first: a version's number is its
/// index among its document's versions plus one.
pub fn tender_document_versions(
    connection: &StorageConnection,
    document_ids: Vec<String>,
) -> Result<Vec<TenderDocumentVersionRow>, RepositoryError> {
    TenderDocumentVersionRowRepository::new(connection).find_many_by_document_ids(&document_ids)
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

    fn get_filtered_tender_documents(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        tender_id: &str,
        filter: TenderDocumentsFilter,
    ) -> Result<Vec<TenderDocumentWithVersions>, GetTenderDocumentsError> {
        query::get_filtered_tender_documents(ctx, store_id, tender_id, filter)
    }

    fn get_tender_supplier_documents(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        tender_id: &str,
        tender_supplier_id: &str,
    ) -> Result<Vec<TenderDocumentWithVersions>, GetTenderDocumentsError> {
        query::get_tender_supplier_documents(ctx, store_id, tender_id, tender_supplier_id)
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
    ) -> Result<TenderDocumentVersionRow, UploadTenderDocumentError> {
        upload::record_tender_document_upload(ctx, store_id, input)
    }

    fn prepare_returned_quote_template(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        tender_supplier_id: &str,
        file_name: &str,
    ) -> Result<TenderDocumentUploadTarget, UploadTenderDocumentError> {
        upload::prepare_returned_quote_template(ctx, store_id, tender_supplier_id, file_name)
    }

    fn record_returned_quote_template(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: RecordReturnedQuoteTemplateInput,
    ) -> Result<TenderDocumentVersionRow, UploadTenderDocumentError> {
        upload::record_returned_quote_template(ctx, store_id, input)
    }

    fn remove_tender_document_version(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: RemoveTenderDocumentVersionInput,
    ) -> Result<TenderDocumentVersionRow, RemoveTenderDocumentVersionError> {
        remove_version::remove_tender_document_version(ctx, store_id, input)
    }
}

pub struct TenderDocumentService;
impl TenderDocumentServiceTrait for TenderDocumentService {}
