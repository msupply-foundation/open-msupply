use repository::{
    EqualFilter, RepositoryError, TenderDocumentFilter, TenderDocumentPurpose,
    TenderDocumentRepository, TenderDocumentRow, TenderDocumentVersionRow, TenderQuoteFilter,
    TenderQuoteRepository, TenderSupplierRowRepository,
};

use super::{can_view_supplier_documents, is_supplier_or_quote_document, tender_document_versions};
use crate::{
    service_provider::ServiceContext,
    tender::common::{TenderLookupError, find_store_tender},
};

/// A document shown on the tender: one with at least one version that hasn't been removed.
#[derive(Clone, Debug, PartialEq)]
pub struct TenderDocumentWithVersions {
    pub document: TenderDocumentRow,
    /// Oldest first; a version's number is its index plus one.
    pub versions: Vec<TenderDocumentVersionRow>,
}

#[derive(Debug, PartialEq)]
pub enum GetTenderDocumentsError {
    TenderDoesNotExist,
    NotThisStoreTender,
    /// The invited supplier isn't one of the tender's.
    TenderSupplierDoesNotExist,
    DatabaseError(RepositoryError),
}

/// Which of a tender's documents a read keeps: those of the purpose, of the invited supplier and
/// of the quote, each when given. A panel that shows one supplier's or one quote's documents
/// reads only those, not every owner's of the purpose.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct TenderDocumentsFilter {
    pub purpose: Option<TenderDocumentPurpose>,
    /// A `tender_supplier` id.
    pub tender_supplier_id: Option<String>,
    /// A `tender_quote` id.
    pub tender_quote_id: Option<String>,
}

/// The tender's documents, of one purpose when given, in the order they were first uploaded.
/// An invited supplier's and a quote's documents are left out for a user who can't view
/// suppliers' quotes in the store.
pub fn get_tender_documents(
    ctx: &ServiceContext,
    store_id: &str,
    tender_id: &str,
    purpose: Option<TenderDocumentPurpose>,
) -> Result<Vec<TenderDocumentWithVersions>, GetTenderDocumentsError> {
    get_filtered_tender_documents(
        ctx,
        store_id,
        tender_id,
        TenderDocumentsFilter {
            purpose,
            ..Default::default()
        },
    )
}

/// The tender's documents the filter keeps, in the order they were first uploaded, with the
/// same permission as `get_tender_documents`. An owner that isn't the tender's has none.
pub fn get_filtered_tender_documents(
    ctx: &ServiceContext,
    store_id: &str,
    tender_id: &str,
    TenderDocumentsFilter {
        purpose,
        tender_supplier_id,
        tender_quote_id,
    }: TenderDocumentsFilter,
) -> Result<Vec<TenderDocumentWithVersions>, GetTenderDocumentsError> {
    find_store_tender(&ctx.connection, store_id, tender_id)?;

    let mut filter =
        TenderDocumentFilter::new().tender_id(EqualFilter::equal_to(tender_id.to_string()));
    if let Some(purpose) = purpose {
        filter = filter.purpose(EqualFilter::equal_to(purpose));
    }
    if let Some(tender_supplier_id) = tender_supplier_id {
        filter = filter.tender_supplier_id(EqualFilter::equal_to(tender_supplier_id));
    }
    if let Some(tender_quote_id) = tender_quote_id {
        filter = filter.tender_quote_id(EqualFilter::equal_to(tender_quote_id));
    }
    shown_documents(ctx, store_id, filter)
}

/// An invited supplier's documents and those of its quotes, in the order they were first
/// uploaded; none for a user who can't view suppliers' quotes in the store.
pub fn get_tender_supplier_documents(
    ctx: &ServiceContext,
    store_id: &str,
    tender_id: &str,
    tender_supplier_id: &str,
) -> Result<Vec<TenderDocumentWithVersions>, GetTenderDocumentsError> {
    let connection = &ctx.connection;
    find_store_tender(connection, store_id, tender_id)?;
    TenderSupplierRowRepository::new(connection)
        .find_one_by_id(tender_supplier_id)?
        .filter(|supplier| supplier.tender_id == tender_id)
        .ok_or(GetTenderDocumentsError::TenderSupplierDoesNotExist)?;

    let quote_ids: Vec<String> = TenderQuoteRepository::new(connection)
        .query_by_filter(
            TenderQuoteFilter::new()
                .tender_supplier_id(EqualFilter::equal_to(tender_supplier_id.to_string())),
        )?
        .into_iter()
        .map(|quote| quote.id)
        .collect();
    let filter =
        TenderDocumentFilter::new().tender_id(EqualFilter::equal_to(tender_id.to_string()));
    let mut documents = shown_documents(
        ctx,
        store_id,
        filter
            .clone()
            .tender_supplier_id(EqualFilter::equal_to(tender_supplier_id.to_string())),
    )?;
    if !quote_ids.is_empty() {
        documents.extend(shown_documents(
            ctx,
            store_id,
            filter.tender_quote_id(EqualFilter::equal_any(quote_ids)),
        )?);
        documents.sort_by_key(|document| document.versions[0].created_datetime);
    }
    Ok(documents)
}

/// The documents with at least one version that hasn't been removed, in the order they were
/// first uploaded, leaving out supplier and quote documents the user can't see.
fn shown_documents(
    ctx: &ServiceContext,
    store_id: &str,
    filter: TenderDocumentFilter,
) -> Result<Vec<TenderDocumentWithVersions>, GetTenderDocumentsError> {
    let connection = &ctx.connection;
    let mut documents = TenderDocumentRepository::new(connection).query_by_filter(filter)?;
    if documents
        .iter()
        .any(|document| is_supplier_or_quote_document(document.purpose))
        && !can_view_supplier_documents(connection, &ctx.user_id, store_id)?
    {
        documents.retain(|document| !is_supplier_or_quote_document(document.purpose));
    }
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
            let versions: Vec<TenderDocumentVersionRow> = versions
                .iter()
                .filter(|version| version.tender_document_id == document.id)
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
