//! A tender's quotes: the suppliers' answers to each line (spec/procurement/sourcing,
//! spec/procurement/evaluation).

use chrono::NaiveDate;

use crate::service_provider::ServiceContext;

pub(crate) mod delete_quotes;
pub mod load;
pub mod query;
pub mod quote_template;

#[cfg(test)]
mod query_test;

pub use load::{
    LoadTenderQuotesError, LoadTenderQuotesInput, LoadedTenderQuotes, PreparedTenderQuotesLoad,
    QuoteFromFile, QuoteRowProblem, RefusedQuoteRow, TenderQuotesFile, TenderQuotesFileCheck,
};
pub use query::{GetTenderQuotesError, TenderQuoteDetail, TenderQuotesFilter};
pub use quote_template::{GenerateQuoteTemplateError, QuoteTemplateFile};

pub trait TenderQuoteServiceTrait: Sync + Send {
    /// The invited supplier's quote template, produced at any of the tender's statuses.
    fn generate_quote_template(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        tender_supplier_id: &str,
    ) -> Result<QuoteTemplateFile, GenerateQuoteTemplateError> {
        quote_template::generate_quote_template(ctx, store_id, tender_supplier_id)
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
}

pub struct TenderQuoteService;
impl TenderQuoteServiceTrait for TenderQuoteService {}
