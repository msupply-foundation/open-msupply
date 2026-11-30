//! Deleting quotes with their documents, which replacing a supplier's quotes and deleting one
//! quote share (spec/procurement/data.md, `tender_quote`).

use chrono::Utc;
use repository::{
    EqualFilter, RepositoryError, StorageConnection, TenderDocumentFilter,
    TenderDocumentRepository, TenderDocumentRowRepository, TenderDocumentVersionRowRepository,
    TenderQuoteRowRepository,
};

/// Deletes the quotes and their documents' rows. Each version is marked removed and its file
/// kept, as the core's document rules say, and the document rows go first, since they refer to
/// the quote.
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
        TenderDocumentVersionRowRepository::new(connection)
            .mark_removed_by_document_ids(&document_ids, Utc::now().naive_utc())?;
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
