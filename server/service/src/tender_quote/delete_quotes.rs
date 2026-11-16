//! Deleting quotes with their documents, which replacing a supplier's quotes and deleting one
//! quote share (spec/procurement/data.md, `tender_quote`).

use repository::{
    EqualFilter, RepositoryError, StorageConnection, SyncFileReferenceFilter,
    SyncFileReferenceRepository, SyncFileReferenceRowRepository, TenderDocumentFilter,
    TenderDocumentRepository, TenderDocumentRowRepository, TenderQuoteRowRepository,
};

use crate::tender_document::TENDER_DOCUMENT_TABLE_NAME;

/// Deletes the quotes and their documents' rows. Each version's file reference is marked
/// removed and kept, as the core's document rules say, and the document rows go first, since
/// they refer to the quote.
pub(crate) fn delete_quotes_with_documents(
    connection: &StorageConnection,
    quote_ids: &[String],
) -> Result<(), RepositoryError> {
    if quote_ids.is_empty() {
        return Ok(());
    }
    let document_ids: Vec<String> = TenderDocumentRepository::new(connection)
        .query_by_filter(
            TenderDocumentFilter::new().tender_quote_id(EqualFilter::equal_any(quote_ids.to_vec())),
        )?
        .into_iter()
        .map(|document| document.id)
        .collect();
    if !document_ids.is_empty() {
        let versions = SyncFileReferenceRepository::new(connection).query_by_filter(
            SyncFileReferenceFilter::new()
                .table_name(EqualFilter::equal_to(
                    TENDER_DOCUMENT_TABLE_NAME.to_string(),
                ))
                .record_id(EqualFilter::equal_any(document_ids.clone()))
                .is_deleted(false),
        )?;
        let file_references = SyncFileReferenceRowRepository::new(connection);
        for version in versions {
            file_references.delete(&version.sync_file_reference_row.id)?;
        }
        let documents = TenderDocumentRowRepository::new(connection);
        for document_id in &document_ids {
            documents.delete(document_id)?;
        }
    }
    let quotes = TenderQuoteRowRepository::new(connection);
    for quote_id in quote_ids {
        quotes.delete(quote_id)?;
    }
    Ok(())
}
