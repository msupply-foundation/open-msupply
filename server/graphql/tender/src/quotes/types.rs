use async_graphql::*;
use service::tender_quote::TenderQuoteDetail;

use crate::evaluation::types::{TenderDeliveryMethod, TenderQuoteEvaluationOutcome};

/// A supplier's quote for a tender line: what the supplier offers, with the evaluators' marks
pub struct TenderQuoteNode {
    quote: TenderQuoteDetail,
}

impl TenderQuoteNode {
    pub fn from_domain(quote: TenderQuoteDetail) -> TenderQuoteNode {
        TenderQuoteNode { quote }
    }
}

#[Object]
impl TenderQuoteNode {
    pub async fn id(&self) -> &str {
        &self.quote.quote.id
    }

    pub async fn tender_supplier_id(&self) -> &str {
        &self.quote.quote.tender_supplier_id
    }

    pub async fn supplier_name_id(&self) -> &str {
        &self.quote.supplier_name_id
    }

    pub async fn supplier_name(&self) -> &str {
        &self.quote.supplier_name
    }

    pub async fn supplier_code(&self) -> &str {
        &self.quote.supplier_code
    }

    pub async fn tender_line_id(&self) -> &str {
        &self.quote.quote.tender_line_id
    }

    pub async fn line_number(&self) -> i64 {
        self.quote.line_number
    }

    pub async fn item_id(&self) -> &str {
        &self.quote.item_id
    }

    pub async fn item_code(&self) -> &str {
        &self.quote.item_code
    }

    /// The item name the line shows: the one kept at confirmation, or the item's own before
    /// then
    pub async fn item_name(&self) -> &str {
        &self.quote.item_name
    }

    pub async fn supplier_reference(&self) -> &Option<String> {
        &self.quote.quote.supplier_reference
    }

    pub async fn offered_number_of_packs(&self) -> f64 {
        self.quote.quote.offered_number_of_packs
    }

    pub async fn offered_pack_size(&self) -> f64 {
        self.quote.quote.offered_pack_size
    }

    /// In the quote's currency, on the tender's Incoterm
    pub async fn price_per_pack(&self) -> f64 {
        self.quote.quote.price_per_pack
    }

    pub async fn currency_id(&self) -> &str {
        &self.quote.quote.currency_id
    }

    pub async fn currency_code(&self) -> &str {
        &self.quote.currency_code
    }

    pub async fn shelf_life(&self) -> &str {
        &self.quote.quote.shelf_life
    }

    pub async fn manufacturer(&self) -> &str {
        &self.quote.quote.manufacturer
    }

    pub async fn brand_name(&self) -> &Option<String> {
        &self.quote.quote.brand_name
    }

    pub async fn country_of_origin(&self) -> &Option<String> {
        &self.quote.quote.country_of_origin
    }

    pub async fn manufacturer_lead_time_weeks(&self) -> i32 {
        self.quote.quote.manufacturer_lead_time_weeks
    }

    pub async fn delivery_time_weeks(&self) -> i32 {
        self.quote.quote.delivery_time_weeks
    }

    /// Blank when the supplier gave none that reads as sea, air or road, as a quote from Health
    /// Supply Hub can be
    pub async fn delivery_method(&self) -> Option<TenderDeliveryMethod> {
        self.quote.quote.delivery_method.map(Into::into)
    }

    pub async fn lead_time_comment(&self) -> &Option<String> {
        &self.quote.quote.lead_time_comment
    }

    pub async fn supplier_comment(&self) -> &Option<String> {
        &self.quote.quote.supplier_comment
    }

    pub async fn evaluation_outcome(&self) -> TenderQuoteEvaluationOutcome {
        self.quote.quote.evaluation_outcome.into()
    }

    pub async fn is_preferred(&self) -> bool {
        self.quote.quote.is_preferred
    }

    /// Among the line's acceptable quotes, from 1
    pub async fn rank(&self) -> Option<i32> {
        self.quote.quote.rank
    }

    /// The reason given for the quote's latest change
    pub async fn change_reason(&self) -> &Option<String> {
        &self.quote.quote.change_reason
    }

    /// The quote's photos and attachments with a version not removed
    pub async fn document_count(&self) -> u32 {
        self.quote.document_count
    }

    /// Downloaded from Health Supply Hub: it can be changed, with a reason, but not deleted or
    /// replaced
    pub async fn is_from_hsh(&self) -> bool {
        self.quote.quote.hsh_quote_line_id.is_some()
    }
}
