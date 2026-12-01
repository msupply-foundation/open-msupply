//! Deleting one of a supplier's quotes (spec/procurement/sourcing/rules.md, "Changing a
//! supplier's quotes"; spec/procurement/sourcing/data.md, `activity_log`).

use repository::{ActivityLogType, RepositoryError, TransactionError};

use super::{
    delete_quotes::delete_quotes_with_documents,
    log::{DeletedQuoteLog, QuoteDeletedLog, QuoteIdentity, QuoteLog},
    query::document_counts,
    write::{QuoteWriteCheckError, check_quote_changeable, reason_given},
};
use crate::{
    activity_log::activity_log_entry, service_provider::ServiceContext,
    tender_evaluation::take_quote_out_of_ranks,
};

#[cfg(test)]
mod test;

#[derive(Clone, Debug, Default, PartialEq)]
pub struct DeleteTenderQuoteInput {
    pub id: String,
    pub reason: String,
}

#[derive(Debug, PartialEq)]
pub enum DeleteTenderQuoteError {
    TenderQuoteDoesNotExist,
    NotThisStoreTender,
    /// Quotes are deleted from Responses Received on.
    QuotesNotReceived,
    TenderIsFinalised,
    /// Deleting a quote needs a reason.
    ReasonRequired,
    /// A quote downloaded from Health Supply Hub is changed, never deleted.
    DownloadedFromHsh,
    DatabaseError(RepositoryError),
}

/// Deletes the quote with its documents, and returns its id. Its line's ranks close up, and the
/// line is left with no preferred quote if it was the one. The deletion is logged against the
/// tender and against the quote, holding the reason and every value the quote had.
pub fn delete_tender_quote(
    ctx: &ServiceContext,
    store_id: &str,
    input: DeleteTenderQuoteInput,
) -> Result<String, DeleteTenderQuoteError> {
    ctx.connection
        .transaction_sync(|connection| {
            let checked = check_quote_changeable(connection, store_id, &input.id)?;
            if checked.quote.hsh_quote_line_id.is_some() {
                return Err(DeleteTenderQuoteError::DownloadedFromHsh);
            }
            let reason =
                reason_given(&input.reason).ok_or(DeleteTenderQuoteError::ReasonRequired)?;
            // TO-DO: reject deleting a quote a purchase order line was raised from, once award
            // says how an order line refers to its quote (spec/procurement/sourcing/rules.md,
            // "Changing a supplier's quotes").

            // The quote as it was, read before it leaves its line's ranks, so the entry keeps
            // its rank and preferred mark.
            let quote = checked.quote;
            let identity = QuoteIdentity::of(connection, &quote, &checked.line)?;
            let old = DeletedQuoteLog {
                quote: QuoteLog::new(connection, &identity, &quote)?,
                document_count: document_counts(connection, vec![quote.id.clone()])?
                    .get(&quote.id)
                    .copied()
                    .unwrap_or_default(),
            };
            let new = QuoteDeletedLog { identity, reason };

            take_quote_out_of_ranks(connection, &quote.id)?;
            delete_quotes_with_documents(connection, std::slice::from_ref(&quote.id))?;

            let changed_from = serde_json::to_string(&old).unwrap_or_default();
            let changed_to = serde_json::to_string(&new).unwrap_or_default();
            for record_id in [&checked.tender.id, &quote.id] {
                activity_log_entry(
                    ctx,
                    ActivityLogType::TenderQuoteDeleted,
                    Some(record_id.clone()),
                    Some(changed_from.clone()),
                    Some(changed_to.clone()),
                )?;
            }
            Ok(quote.id)
        })
        .map_err(|error: TransactionError<DeleteTenderQuoteError>| error.to_inner_error())
}

impl From<RepositoryError> for DeleteTenderQuoteError {
    fn from(error: RepositoryError) -> Self {
        DeleteTenderQuoteError::DatabaseError(error)
    }
}

impl From<QuoteWriteCheckError> for DeleteTenderQuoteError {
    fn from(error: QuoteWriteCheckError) -> Self {
        match error {
            QuoteWriteCheckError::TenderQuoteDoesNotExist => {
                DeleteTenderQuoteError::TenderQuoteDoesNotExist
            }
            QuoteWriteCheckError::NotThisStoreTender => DeleteTenderQuoteError::NotThisStoreTender,
            QuoteWriteCheckError::QuotesNotReceived => DeleteTenderQuoteError::QuotesNotReceived,
            QuoteWriteCheckError::TenderIsFinalised => DeleteTenderQuoteError::TenderIsFinalised,
            QuoteWriteCheckError::DatabaseError(error) => {
                DeleteTenderQuoteError::DatabaseError(error)
            }
        }
    }
}
