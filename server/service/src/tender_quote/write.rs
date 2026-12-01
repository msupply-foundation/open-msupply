//! What changing and deleting a quote share: the quote must be on one of the store's tenders,
//! at a status where quotes can be changed (spec/procurement/sourcing/rules.md, "Editing by
//! status"). The abilities are checked by the API layer: each needs "change suppliers' quotes"
//! and "view suppliers' quotes".

use repository::{
    RepositoryError, StorageConnection, TenderLineRow, TenderLineRowRepository, TenderQuoteRow,
    TenderQuoteRowRepository, TenderRow, TenderRowRepository, TenderStatus,
};

/// A quote that can be changed, with its line and tender.
pub(crate) struct QuoteForChange {
    pub tender: TenderRow,
    pub line: TenderLineRow,
    pub quote: TenderQuoteRow,
}

#[derive(Debug, PartialEq)]
pub(crate) enum QuoteWriteCheckError {
    TenderQuoteDoesNotExist,
    NotThisStoreTender,
    /// Quotes are changed from Responses Received on.
    QuotesNotReceived,
    TenderIsFinalised,
    DatabaseError(RepositoryError),
}

/// The quote, its line and its tender, when the tender is the store's and its quotes can be
/// changed: from Responses Received to Negotiation & Award.
///
/// The tender row stays locked until the caller's transaction ends, so a change runs after any
/// other write on the tender that holds the lock, such as an evaluator's rank: re-ranking the
/// quote's line reads its quotes and writes back only the ranks that changed. It must be
/// called inside the change's transaction.
pub(crate) fn check_quote_changeable(
    connection: &StorageConnection,
    store_id: &str,
    quote_id: &str,
) -> Result<QuoteForChange, QuoteWriteCheckError> {
    let quotes = TenderQuoteRowRepository::new(connection);
    let lines = TenderLineRowRepository::new(connection);
    let quote = quotes
        .find_one_by_id(quote_id)?
        .ok_or(QuoteWriteCheckError::TenderQuoteDoesNotExist)?;
    let line = lines
        .find_one_by_id(&quote.tender_line_id)?
        .ok_or(QuoteWriteCheckError::TenderQuoteDoesNotExist)?;
    let tender = TenderRowRepository::new(connection)
        .find_one_by_id_for_update(&line.tender_id)?
        .ok_or(QuoteWriteCheckError::TenderQuoteDoesNotExist)?;
    if tender.store_id != store_id {
        return Err(QuoteWriteCheckError::NotThisStoreTender);
    }
    match tender.status {
        TenderStatus::Planning | TenderStatus::Confirmed | TenderStatus::Advertised => {
            return Err(QuoteWriteCheckError::QuotesNotReceived);
        }
        TenderStatus::Finalised => return Err(QuoteWriteCheckError::TenderIsFinalised),
        TenderStatus::ResponsesReceived
        | TenderStatus::Evaluation
        | TenderStatus::NegotiationAndAward => {}
    }
    // Read again under the tender's lock, so the change starts from what the last write left.
    let quote = quotes
        .find_one_by_id(quote_id)?
        .ok_or(QuoteWriteCheckError::TenderQuoteDoesNotExist)?;
    Ok(QuoteForChange {
        tender,
        line,
        quote,
    })
}

/// The reason given for a change: blank or only spaces is no reason.
pub(crate) fn reason_given(reason: &str) -> Option<String> {
    let reason = reason.trim();
    (!reason.is_empty()).then(|| reason.to_string())
}

impl From<RepositoryError> for QuoteWriteCheckError {
    fn from(error: RepositoryError) -> Self {
        QuoteWriteCheckError::DatabaseError(error)
    }
}
