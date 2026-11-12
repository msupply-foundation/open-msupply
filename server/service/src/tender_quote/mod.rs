//! A tender's quotes: the suppliers' answers to each line (spec/procurement/sourcing,
//! spec/procurement/evaluation).

use crate::service_provider::ServiceContext;

pub mod quote_template;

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
}

pub struct TenderQuoteService;
impl TenderQuoteServiceTrait for TenderQuoteService {}
