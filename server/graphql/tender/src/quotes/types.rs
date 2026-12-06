use async_graphql::{dataloader::DataLoader, *};
use graphql_core::{ContextExt, loader::NameRowLoader};
use repository::TenderQuoteRow;
use service::tender_quote::TenderQuoteDetail;

use crate::evaluation::types::TenderQuoteEvaluationOutcome;

/// The linked manufacturer's name, or the manufacturer as the supplier wrote it when the quote
/// has no link (spec/procurement/sourcing/rules.md, "Manufacturers").
pub(crate) async fn manufacturer_name(ctx: &Context<'_>, quote: &TenderQuoteRow) -> Result<String> {
    let Some(manufacturer_id) = &quote.manufacturer_id else {
        return Ok(quote.manufacturer.clone());
    };
    let loader = ctx.get_loader::<DataLoader<NameRowLoader>>();
    Ok(loader
        .load_one(manufacturer_id.clone())
        .await?
        .map(|name| name.name)
        .unwrap_or_else(|| quote.manufacturer.clone()))
}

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

    /// As the supplier wrote it
    pub async fn manufacturer(&self) -> &str {
        &self.quote.quote.manufacturer
    }

    /// The manufacturer name the quote's manufacturer links to: the one of that name, ignoring
    /// capitals and extra spaces, when there is exactly one
    pub async fn manufacturer_id(&self) -> &Option<String> {
        &self.quote.quote.manufacturer_id
    }

    /// What to show for the manufacturer: the linked manufacturer's name, or as the supplier
    /// wrote it when there is no link
    pub async fn manufacturer_name(&self, ctx: &Context<'_>) -> Result<String> {
        manufacturer_name(ctx, &self.quote.quote).await
    }

    /// How long the goods take to arrive, as the supplier gave it
    pub async fn delivery_time(&self) -> &str {
        &self.quote.quote.delivery_time
    }

    /// SEA, AIR or ROAD, or any other method as the supplier gave it
    pub async fn delivery_method(&self) -> &str {
        &self.quote.quote.delivery_method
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
