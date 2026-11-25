//! Uploading a document or a new version of one. The file itself is stored by the caller: it
//! asks [`prepare_tender_document_upload`] which document the file belongs to, stores the file
//! under that document, then records it with [`record_tender_document_upload`].
//!
//! A quote template a supplier returned is kept the same way, but only when its quotes are
//! loaded from it: through [`prepare_returned_quote_template`] and
//! [`record_returned_quote_template`], never as an ordinary upload. Each file is the next version
//! of the supplier's one returned quote template, whatever its name.

use chrono::Utc;
use repository::{
    ActivityLogType, EqualFilter, RepositoryError, StorageConnection, SyncFileDirection,
    SyncFileReferenceRow, SyncFileReferenceRowRepository, SyncFileStatus,
    TenderContractRowRepository, TenderDocumentFilter, TenderDocumentPurpose,
    TenderDocumentRepository, TenderDocumentRow, TenderDocumentRowRepository,
    TenderQuoteRowRepository, TenderRow, TenderSupplierRowRepository, TransactionError,
};
use serde_json::json;
use util::uuid::{Uuid, deterministic_uuid, uuid};

use super::{
    DocumentLock, TENDER_DOCUMENT_TABLE_NAME, TenderDocumentOwner, document_lock,
    purpose_owner_kind, tender_document_versions,
};
use crate::{
    activity_log::activity_log_entry,
    service_provider::ServiceContext,
    tender::common::{TenderLookupError, find_store_tender},
};

#[derive(Clone, Debug, PartialEq)]
pub struct UploadTenderDocumentInput {
    pub tender_id: String,
    pub owner: TenderDocumentOwner,
    pub purpose: TenderDocumentPurpose,
    /// The name the file is stored under. A file with the name of one of the owner's documents
    /// for the same purpose is a new version of that document.
    pub file_name: String,
}

/// The document an uploaded file belongs to: store the file under
/// [`TENDER_DOCUMENT_TABLE_NAME`] and `document_id`.
#[derive(Clone, Debug, PartialEq)]
pub struct TenderDocumentUploadTarget {
    pub document_id: String,
    /// The file starts a new document, at version 1.
    pub is_new_document: bool,
}

/// The stored file, as its `sync_file_reference` records it.
#[derive(Clone, Debug, PartialEq)]
pub struct StoredTenderDocumentFile {
    pub id: String,
    pub total_bytes: i32,
    pub mime_type: Option<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct RecordTenderDocumentUploadInput {
    pub upload: UploadTenderDocumentInput,
    /// From [`TenderDocumentUploadTarget`].
    pub document_id: String,
    pub file: StoredTenderDocumentFile,
}

#[derive(Debug, PartialEq)]
pub enum UploadTenderDocumentError {
    TenderDoesNotExist,
    NotThisStoreTender,
    /// Nothing on a finalised tender can change.
    TenderIsFinalised,
    /// Documents for suppliers lock when the tender leaves Planning.
    DocumentsForSuppliersLocked,
    /// A quote's documents open at Responses Received, when quotes first exist.
    QuoteDocumentsNotOpen,
    /// A returned quote template is kept only when the supplier's quotes are loaded from it.
    ReturnedQuoteTemplateNotUploadable,
    /// The supplier, quote or contract record isn't one of this tender's.
    OwnerDoesNotExist,
    /// Each owner allows only its own purposes.
    PurposeNotAllowedForOwner,
    FileNameRequired,
    /// The document to record against belongs to another tender, owner or purpose.
    DocumentDoesNotMatchUpload,
    FileAlreadyRecorded,
    DatabaseError(RepositoryError),
}

/// The file of a quote template the supplier returned, which its quotes are loaded from.
#[derive(Clone, Debug, PartialEq)]
pub struct RecordReturnedQuoteTemplateInput {
    pub tender_supplier_id: String,
    pub file_name: String,
    /// From [`prepare_returned_quote_template`].
    pub document_id: String,
    pub file: StoredTenderDocumentFile,
}

/// How the file arrived: returned quote templates are kept only when quotes are loaded.
#[derive(Clone, Copy, PartialEq)]
enum UploadSource {
    Upload,
    LoadedQuotes,
}

/// Checks the upload and finds the document the file belongs to. Nothing is written.
pub fn prepare_tender_document_upload(
    ctx: &ServiceContext,
    store_id: &str,
    input: &UploadTenderDocumentInput,
) -> Result<TenderDocumentUploadTarget, UploadTenderDocumentError> {
    prepare(ctx, store_id, input, UploadSource::Upload)
}

/// Records a stored file as a version of the document, creating the document when it is new.
pub fn record_tender_document_upload(
    ctx: &ServiceContext,
    store_id: &str,
    input: RecordTenderDocumentUploadInput,
) -> Result<SyncFileReferenceRow, UploadTenderDocumentError> {
    record(ctx, store_id, input, UploadSource::Upload)
}

/// Finds the invited supplier's returned quote template the file belongs to: every file the
/// supplier returns is the next version of its one returned quote template, whatever the file
/// is named. Nothing is written. Called when the supplier's quotes are loaded from the file.
pub fn prepare_returned_quote_template(
    ctx: &ServiceContext,
    store_id: &str,
    tender_supplier_id: &str,
    file_name: &str,
) -> Result<TenderDocumentUploadTarget, UploadTenderDocumentError> {
    let upload = returned_quote_template(&ctx.connection, tender_supplier_id, file_name)?;
    prepare(ctx, store_id, &upload, UploadSource::LoadedQuotes)
}

/// Records the stored file as the next version of the invited supplier's returned quote
/// template, logged as any upload is. Called when the supplier's quotes are loaded from it.
pub fn record_returned_quote_template(
    ctx: &ServiceContext,
    store_id: &str,
    input: RecordReturnedQuoteTemplateInput,
) -> Result<SyncFileReferenceRow, UploadTenderDocumentError> {
    let RecordReturnedQuoteTemplateInput {
        tender_supplier_id,
        file_name,
        document_id,
        file,
    } = input;
    let upload = returned_quote_template(&ctx.connection, &tender_supplier_id, &file_name)?;
    record(
        ctx,
        store_id,
        RecordTenderDocumentUploadInput {
            upload,
            document_id,
            file,
        },
        UploadSource::LoadedQuotes,
    )
}

/// The upload of a returned quote template to the invited supplier.
fn returned_quote_template(
    connection: &StorageConnection,
    tender_supplier_id: &str,
    file_name: &str,
) -> Result<UploadTenderDocumentInput, UploadTenderDocumentError> {
    let supplier = TenderSupplierRowRepository::new(connection)
        .find_one_by_id(tender_supplier_id)?
        .ok_or(UploadTenderDocumentError::OwnerDoesNotExist)?;
    Ok(UploadTenderDocumentInput {
        tender_id: supplier.tender_id,
        owner: TenderDocumentOwner::Supplier(supplier.id),
        purpose: TenderDocumentPurpose::ReturnedQuoteTemplate,
        file_name: file_name.to_string(),
    })
}

fn prepare(
    ctx: &ServiceContext,
    store_id: &str,
    input: &UploadTenderDocumentInput,
    source: UploadSource,
) -> Result<TenderDocumentUploadTarget, UploadTenderDocumentError> {
    let connection = &ctx.connection;
    let tender = validate(connection, store_id, input, source)?;
    let existing = match source {
        UploadSource::Upload => find_document_by_name(connection, &tender, input)?,
        UploadSource::LoadedQuotes => find_owner_document(connection, &tender, input)?,
    };
    Ok(match existing {
        Some(document) => TenderDocumentUploadTarget {
            document_id: document.id,
            is_new_document: false,
        },
        None => TenderDocumentUploadTarget {
            document_id: match source {
                UploadSource::Upload => named_document_id(input),
                UploadSource::LoadedQuotes => uuid(),
            },
            is_new_document: true,
        },
    })
}

/// The id of the document an upload starts when the owner has no document for the purpose with
/// a version of the file's name. Uploads of one name to one owner and purpose get the same id,
/// so when two overlap, each finding no document before the other has recorded its file, both
/// files are recorded as versions of one document rather than each starting its own. A
/// document whose versions were all removed isn't found by name, so an upload that takes its
/// id starts it again at version 1.
///
/// A returned quote template isn't named this way: two loads checked together are refused by
/// the load itself (`QuotesChangedSinceCheck`).
fn named_document_id(input: &UploadTenderDocumentInput) -> String {
    const NAMESPACE: Uuid = Uuid::from_u128(0xfe81cc25_7a1e_4571_9786_eb2da83c933c);
    let owner_id = match &input.owner {
        TenderDocumentOwner::Tender => "",
        TenderDocumentOwner::Supplier(id)
        | TenderDocumentOwner::Quote(id)
        | TenderDocumentOwner::Contract(id) => id,
    };
    deterministic_uuid(
        &NAMESPACE,
        &format!(
            "{}:{}:{}:{}",
            input.tender_id,
            owner_id,
            input.purpose.as_ref(),
            input.file_name
        ),
    )
}

fn record(
    ctx: &ServiceContext,
    store_id: &str,
    input: RecordTenderDocumentUploadInput,
    source: UploadSource,
) -> Result<SyncFileReferenceRow, UploadTenderDocumentError> {
    ctx.connection
        .transaction_sync(|connection| {
            let RecordTenderDocumentUploadInput {
                upload,
                document_id,
                file,
            } = &input;
            let tender = validate(connection, store_id, upload, source)?;

            let document_repository = TenderDocumentRowRepository::new(connection);
            match document_repository.find_one_by_id(document_id)? {
                Some(document) => {
                    let matches = document.tender_id == tender.id
                        && document.purpose == upload.purpose
                        && TenderDocumentOwner::of(&document) == upload.owner;
                    if !matches {
                        return Err(UploadTenderDocumentError::DocumentDoesNotMatchUpload);
                    }
                }
                None => {
                    // A supplier has one returned quote template, so a second one isn't
                    // started beside it.
                    if source == UploadSource::LoadedQuotes
                        && find_owner_document(connection, &tender, upload)?.is_some()
                    {
                        return Err(UploadTenderDocumentError::DocumentDoesNotMatchUpload);
                    }
                }
            }
            // Written even when the document exists: on Postgres the write holds the document's
            // row until the transaction ends, so an overlapping upload to the same document
            // waits here, and its version is created, and numbered, after this one. SQLite runs
            // one write transaction at a time.
            document_repository.upsert_one(&new_document(document_id, upload))?;

            let file_repository = SyncFileReferenceRowRepository::new(connection);
            if file_repository.find_one_by_id(&file.id)?.is_some() {
                return Err(UploadTenderDocumentError::FileAlreadyRecorded);
            }
            let version = SyncFileReferenceRow {
                id: file.id.clone(),
                table_name: TENDER_DOCUMENT_TABLE_NAME.to_string(),
                record_id: document_id.clone(),
                file_name: upload.file_name.clone(),
                mime_type: file.mime_type.clone(),
                total_bytes: file.total_bytes,
                uploaded_bytes: 0,
                created_datetime: Utc::now().naive_utc(),
                deleted_datetime: None,
                status: SyncFileStatus::New,
                direction: SyncFileDirection::Upload,
                user_id: Some(ctx.user_id.clone()),
                ..Default::default()
            };
            file_repository.upsert_one(&version)?;

            let version_number = tender_document_versions(connection, vec![document_id.clone()])?
                .iter()
                .position(|existing| existing.id == version.id)
                .map(|index| index + 1);
            activity_log_entry(
                ctx,
                ActivityLogType::TenderDocumentVersionUploaded,
                Some(tender.id.clone()),
                None,
                Some(
                    json!({
                        "document-id": document_id,
                        "purpose": upload.purpose.as_ref(),
                        "file-name": upload.file_name,
                        "version": version_number,
                    })
                    .to_string(),
                ),
            )?;

            Ok(version)
        })
        .map_err(|error: TransactionError<UploadTenderDocumentError>| error.to_inner_error())
}

fn validate(
    connection: &StorageConnection,
    store_id: &str,
    input: &UploadTenderDocumentInput,
    source: UploadSource,
) -> Result<TenderRow, UploadTenderDocumentError> {
    let tender = find_store_tender(connection, store_id, &input.tender_id)?;
    if input.purpose == TenderDocumentPurpose::ReturnedQuoteTemplate
        && source != UploadSource::LoadedQuotes
    {
        return Err(UploadTenderDocumentError::ReturnedQuoteTemplateNotUploadable);
    }
    if input.file_name.trim().is_empty() {
        return Err(UploadTenderDocumentError::FileNameRequired);
    }
    if purpose_owner_kind(input.purpose) != input.owner.kind() {
        return Err(UploadTenderDocumentError::PurposeNotAllowedForOwner);
    }
    if !owner_is_on_tender(connection, &tender.id, &input.owner)? {
        return Err(UploadTenderDocumentError::OwnerDoesNotExist);
    }
    match document_lock(&tender, input.purpose) {
        Some(DocumentLock::TenderIsFinalised) => Err(UploadTenderDocumentError::TenderIsFinalised),
        Some(DocumentLock::DocumentsForSuppliersLocked) => {
            Err(UploadTenderDocumentError::DocumentsForSuppliersLocked)
        }
        Some(DocumentLock::QuoteDocumentsNotOpen) => {
            Err(UploadTenderDocumentError::QuoteDocumentsNotOpen)
        }
        None => Ok(tender),
    }
}

fn owner_is_on_tender(
    connection: &StorageConnection,
    tender_id: &str,
    owner: &TenderDocumentOwner,
) -> Result<bool, RepositoryError> {
    let supplier_on_tender = |supplier_id: &str| -> Result<bool, RepositoryError> {
        Ok(TenderSupplierRowRepository::new(connection)
            .find_one_by_id(supplier_id)?
            .is_some_and(|supplier| supplier.tender_id == tender_id))
    };
    match owner {
        TenderDocumentOwner::Tender => Ok(true),
        TenderDocumentOwner::Supplier(id) => supplier_on_tender(id),
        TenderDocumentOwner::Quote(id) => {
            match TenderQuoteRowRepository::new(connection).find_one_by_id(id)? {
                Some(quote) => supplier_on_tender(&quote.tender_supplier_id),
                None => Ok(false),
            }
        }
        TenderDocumentOwner::Contract(id) => {
            match TenderContractRowRepository::new(connection).find_one_by_id(id)? {
                Some(contract) => supplier_on_tender(&contract.tender_supplier_id),
                None => Ok(false),
            }
        }
    }
}

/// The owner's document for the purpose with a version of this name that hasn't been removed.
fn find_document_by_name(
    connection: &StorageConnection,
    tender: &TenderRow,
    input: &UploadTenderDocumentInput,
) -> Result<Option<TenderDocumentRow>, RepositoryError> {
    for document in TenderDocumentRepository::new(connection)
        .query_by_filter(owner_documents_filter(tender, input))?
    {
        let has_name = tender_document_versions(connection, vec![document.id.clone()])?
            .iter()
            .any(|version| version.file_name == input.file_name);
        if has_name {
            return Ok(Some(document));
        }
    }
    Ok(None)
}

/// The owner's document for the purpose, whatever its versions are named, for a purpose the
/// owner has one document of.
fn find_owner_document(
    connection: &StorageConnection,
    tender: &TenderRow,
    input: &UploadTenderDocumentInput,
) -> Result<Option<TenderDocumentRow>, RepositoryError> {
    Ok(TenderDocumentRepository::new(connection)
        .query_by_filter(owner_documents_filter(tender, input))?
        .into_iter()
        .next())
}

/// The owner's documents for the purpose.
fn owner_documents_filter(
    tender: &TenderRow,
    input: &UploadTenderDocumentInput,
) -> TenderDocumentFilter {
    let no_part = || EqualFilter::is_null(true);
    let filter = TenderDocumentFilter::new()
        .tender_id(EqualFilter::equal_to(tender.id.clone()))
        .purpose(EqualFilter::equal_to(input.purpose));
    match &input.owner {
        TenderDocumentOwner::Tender => filter
            .tender_supplier_id(no_part())
            .tender_quote_id(no_part())
            .tender_contract_id(no_part()),
        TenderDocumentOwner::Supplier(id) => {
            filter.tender_supplier_id(EqualFilter::equal_to(id.clone()))
        }
        TenderDocumentOwner::Quote(id) => filter.tender_quote_id(EqualFilter::equal_to(id.clone())),
        TenderDocumentOwner::Contract(id) => {
            filter.tender_contract_id(EqualFilter::equal_to(id.clone()))
        }
    }
}

fn new_document(id: &str, upload: &UploadTenderDocumentInput) -> TenderDocumentRow {
    let (tender_supplier_id, tender_quote_id, tender_contract_id) = match &upload.owner {
        TenderDocumentOwner::Tender => (None, None, None),
        TenderDocumentOwner::Supplier(id) => (Some(id.clone()), None, None),
        TenderDocumentOwner::Quote(id) => (None, Some(id.clone()), None),
        TenderDocumentOwner::Contract(id) => (None, None, Some(id.clone())),
    };
    TenderDocumentRow {
        id: id.to_string(),
        tender_id: upload.tender_id.clone(),
        tender_supplier_id,
        tender_quote_id,
        tender_contract_id,
        purpose: upload.purpose,
        hsh_file_id: None,
    }
}

impl From<RepositoryError> for UploadTenderDocumentError {
    fn from(error: RepositoryError) -> Self {
        UploadTenderDocumentError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for UploadTenderDocumentError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            TenderLookupError::DoesNotExist => UploadTenderDocumentError::TenderDoesNotExist,
            TenderLookupError::NotThisStore => UploadTenderDocumentError::NotThisStoreTender,
            TenderLookupError::DatabaseError(error) => {
                UploadTenderDocumentError::DatabaseError(error)
            }
        }
    }
}
