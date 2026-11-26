//! A quote as its log entries hold it (spec/procurement/data.md and
//! spec/procurement/sourcing/data.md, `activity_log`): the supplier and the tender line it is
//! for, every detail the supplier offered, and how it was judged.

use repository::{
    CurrencyRowRepository, RepositoryError, StorageConnection, TenderLineRow, TenderQuoteRow,
};
use serde::Serialize;

use crate::tender_evaluation::write::{LineIdentity, quote_supplier_name};

/// The keys a quote's entry keeps in its new values, so every entry names what was changed and
/// shows its reason.
pub(crate) const QUOTE_CHANGE_KEPT_KEYS: &[&str] = &[
    "supplier",
    "line-number",
    "item-code",
    "item-name",
    "change-reason",
];

/// The supplier and tender line a quote is for, as its entries name them.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "kebab-case")]
pub(crate) struct QuoteIdentity {
    pub supplier: String,
    #[serde(flatten)]
    pub line: LineIdentity,
}

impl QuoteIdentity {
    pub(crate) fn of(
        connection: &StorageConnection,
        quote: &TenderQuoteRow,
        line: &TenderLineRow,
    ) -> Result<QuoteIdentity, RepositoryError> {
        Ok(QuoteIdentity {
            supplier: quote_supplier_name(connection, quote)?,
            line: LineIdentity::of(connection, line)?,
        })
    }
}

/// Every value of a quote, with its currency by code.
#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) struct QuoteLog {
    #[serde(flatten)]
    identity: QuoteIdentity,
    change_reason: Option<String>,
    supplier_reference: Option<String>,
    offered_number_of_packs: f64,
    offered_pack_size: f64,
    price_per_pack: f64,
    currency: String,
    shelf_life: String,
    manufacturer: String,
    brand_name: Option<String>,
    country_of_origin: Option<String>,
    manufacturer_lead_time_weeks: i32,
    delivery_time_weeks: i32,
    delivery_method: Option<String>,
    lead_time_comment: Option<String>,
    supplier_comment: Option<String>,
    evaluation_outcome: String,
    preferred: bool,
    rank: Option<i32>,
    price_adjustment_percent: f64,
    evaluator_comment: Option<String>,
}

impl QuoteLog {
    pub(crate) fn new(
        connection: &StorageConnection,
        identity: &QuoteIdentity,
        quote: &TenderQuoteRow,
    ) -> Result<QuoteLog, RepositoryError> {
        let currency = CurrencyRowRepository::new(connection)
            .find_one_by_id(&quote.currency_id)?
            .map(|currency| currency.code)
            .unwrap_or_else(|| quote.currency_id.clone());
        Ok(QuoteLog {
            identity: identity.clone(),
            change_reason: quote.change_reason.clone(),
            supplier_reference: quote.supplier_reference.clone(),
            offered_number_of_packs: quote.offered_number_of_packs,
            offered_pack_size: quote.offered_pack_size,
            price_per_pack: quote.price_per_pack,
            currency,
            shelf_life: quote.shelf_life.clone(),
            manufacturer: quote.manufacturer.clone(),
            brand_name: quote.brand_name.clone(),
            country_of_origin: quote.country_of_origin.clone(),
            manufacturer_lead_time_weeks: quote.manufacturer_lead_time_weeks,
            delivery_time_weeks: quote.delivery_time_weeks,
            delivery_method: quote
                .delivery_method
                .map(|method| method.as_ref().to_string()),
            lead_time_comment: quote.lead_time_comment.clone(),
            supplier_comment: quote.supplier_comment.clone(),
            evaluation_outcome: quote.evaluation_outcome.as_ref().to_string(),
            preferred: quote.is_preferred,
            rank: quote.rank,
            price_adjustment_percent: quote.price_adjustment_percent,
            evaluator_comment: quote.evaluator_comment.clone(),
        })
    }
}

/// The old values of a "quote deleted" entry: every value the quote had, and how many
/// documents it showed.
#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) struct DeletedQuoteLog {
    #[serde(flatten)]
    pub quote: QuoteLog,
    pub document_count: u32,
}

/// The new values of a "quote deleted" entry.
#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) struct QuoteDeletedLog {
    #[serde(flatten)]
    pub identity: QuoteIdentity,
    pub reason: String,
}
