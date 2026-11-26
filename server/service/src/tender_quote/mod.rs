//! A tender's quotes: the suppliers' answers to each line (spec/procurement/sourcing,
//! spec/procurement/evaluation).

use chrono::NaiveDate;

use crate::service_provider::ServiceContext;

pub mod delete;
pub(crate) mod delete_quotes;
pub mod load;
mod log;
pub mod query;
pub mod quote_template;
pub mod supplier_quotes;
pub mod update;
mod write;

#[cfg(test)]
mod finalised_test;
#[cfg(test)]
mod query_test;
#[cfg(test)]
mod test_data;

pub use delete::{DeleteTenderQuoteError, DeleteTenderQuoteInput};
pub use load::{
    LoadTenderQuotesError, LoadTenderQuotesInput, LoadedTenderQuotes, PreparedTenderQuotesLoad,
    QuoteFromFile, QuoteRowProblem, RefusedQuoteRow, TenderQuotesFile, TenderQuotesFileCheck,
};
pub use query::{GetTenderQuotesError, TenderQuoteDetail, TenderQuotesFilter};
pub use quote_template::{GenerateQuoteTemplateError, QuoteTemplateFile};
pub use supplier_quotes::SupplierTenderQuote;
pub use update::{TenderQuoteDetailField, UpdateTenderQuoteError, UpdateTenderQuoteInput};

pub trait TenderQuoteServiceTrait: Sync + Send {
    /// The invited supplier's quote template, produced at any of the tender's statuses, with the
    /// response deadline in the IANA time zone `timezone` (UTC without a known one).
    fn generate_quote_template(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        tender_supplier_id: &str,
        timezone: Option<&str>,
    ) -> Result<QuoteTemplateFile, GenerateQuoteTemplateError> {
        quote_template::generate_quote_template(ctx, store_id, tender_supplier_id, timezone)
    }

    /// The tender's generic quote template, for any supplier, produced at any of its statuses.
    fn generate_generic_quote_template(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        tender_id: &str,
        timezone: Option<&str>,
    ) -> Result<QuoteTemplateFile, GenerateQuoteTemplateError> {
        quote_template::generate_generic_quote_template(ctx, store_id, tender_id, timezone)
    }

    /// Checks a supplier's returned quote template without keeping anything: the dry run.
    fn prepare_tender_quotes_load(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        file: &TenderQuotesFile,
    ) -> Result<PreparedTenderQuotesLoad, LoadTenderQuotesError> {
        load::prepare_tender_quotes_load(ctx, store_id, file)
    }

    /// Keeps the quotes a supplier's returned quote template holds.
    fn load_tender_quotes(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: LoadTenderQuotesInput,
        today: NaiveDate,
    ) -> Result<LoadedTenderQuotes, LoadTenderQuotesError> {
        load::load_tender_quotes(ctx, store_id, input, today)
    }

    /// The tender's quotes: every one, an invited supplier's, or a line's.
    fn get_tender_quotes(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        tender_id: &str,
        filter: TenderQuotesFilter,
    ) -> Result<Vec<TenderQuoteDetail>, GetTenderQuotesError> {
        query::get_tender_quotes(ctx, store_id, tender_id, filter)
    }

    /// Changes one quote's details, with a reason.
    fn update_tender_quote(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: UpdateTenderQuoteInput,
    ) -> Result<TenderQuoteDetail, UpdateTenderQuoteError> {
        update::update_tender_quote(ctx, store_id, input)
    }

    /// Deletes one quote with its documents, with a reason.
    fn delete_tender_quote(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: DeleteTenderQuoteInput,
    ) -> Result<String, DeleteTenderQuoteError> {
        delete::delete_tender_quote(ctx, store_id, input)
    }

    /// The supplier's Quotes tab: its quotes on the store's tenders, newest tender first.
    fn get_supplier_tender_quotes(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        supplier_name_id: &str,
    ) -> Result<Vec<SupplierTenderQuote>, repository::RepositoryError> {
        supplier_quotes::get_supplier_tender_quotes(ctx, store_id, supplier_name_id)
    }
}

pub struct TenderQuoteService;
impl TenderQuoteServiceTrait for TenderQuoteService {}
