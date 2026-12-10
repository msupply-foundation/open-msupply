//! The nodes of evaluation's reads: the list of lines, a line and its quotes with their
//! figures (spec/procurement/evaluation/rules.md, "Comparing quotes").

use async_graphql::{dataloader::DataLoader, *};
use graphql_core::{ContextExt, loader::ItemLoader, standard_graphql_error::StandardGraphqlError};
use graphql_types::types::ItemNode;

use crate::quotes::types::manufacturer_name;
use service::tender_evaluation::{
    EvaluationLine, EvaluationQuote, TenderEvaluationLineDetail, TenderEvaluationLines,
    TenderEvaluationSummary,
};

#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug)]
#[graphql(remote = "repository::TenderQuoteEvaluationOutcome")]
pub enum TenderQuoteEvaluationOutcome {
    NotEvaluated,
    Acceptable,
    Disqualified,
}

/// What a line's preferred quote reads in the list of lines
#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug)]
#[graphql(remote = "service::tender_evaluation::PreferredQuoteState")]
pub enum TenderPreferredQuoteState {
    /// The line has a preferred quote: show its supplier
    Preferred,
    NoQuotesReceived,
    /// The line has quotes, at least one acceptable or disqualified, and none preferred
    NoPreferredQuote,
    /// The line has quotes and none is acceptable or disqualified
    NotEvaluated,
}

/// Which of the tender's lines the list shows
#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug)]
#[graphql(remote = "service::tender_evaluation::TenderEvaluationLineView")]
pub enum TenderEvaluationLineView {
    AllLines,
    LinesWithNoQuotes,
    /// The lines with at least one quote not evaluated
    QuotesStillToEvaluate,
    /// The lines with quotes the evaluators aren't done with: no preferred quote, and not every
    /// quote disqualified
    NotReviewed,
    /// The lines with quotes and no preferred quote
    NoPreferredQuoteYet,
    /// The lines with a preferred quote and another quote, not disqualified, with a lower unit
    /// cost
    CheapestQuoteNotPreferred,
}

pub struct TenderEvaluationLinesNode {
    pub lines: TenderEvaluationLines,
}

#[Object]
impl TenderEvaluationLinesNode {
    /// In line-number order
    pub async fn lines(&self) -> Vec<TenderEvaluationLineNode> {
        self.lines
            .lines
            .iter()
            .cloned()
            .map(|line| TenderEvaluationLineNode { line })
            .collect()
    }

    /// Over every line of the tender, whatever the view and search
    pub async fn summary(&self) -> TenderEvaluationSummaryNode {
        TenderEvaluationSummaryNode {
            summary: self.lines.summary.clone(),
        }
    }
}

pub struct TenderEvaluationSummaryNode {
    summary: TenderEvaluationSummary,
}

#[Object]
impl TenderEvaluationSummaryNode {
    pub async fn line_count(&self) -> u32 {
        self.summary.line_count
    }

    pub async fn lines_with_no_quotes(&self) -> u32 {
        self.summary.lines_with_no_quotes
    }

    pub async fn lines_with_quotes(&self) -> u32 {
        self.summary.lines_with_quotes
    }

    /// The lines with quotes whose every quote is acceptable or disqualified
    pub async fn evaluated_lines(&self) -> u32 {
        self.summary.evaluated_lines
    }

    pub async fn lines_with_preferred_quote(&self) -> u32 {
        self.summary.lines_with_preferred_quote
    }

    /// The lines with at least one acceptable quote: a direct-contracting tender's summary
    /// counts these in place of the lines with a preferred quote
    pub async fn lines_with_acceptable_quote(&self) -> u32 {
        self.summary.lines_with_acceptable_quote
    }

    /// The lines the NOT_REVIEWED view lists
    pub async fn lines_not_reviewed(&self) -> u32 {
        self.summary.lines_not_reviewed
    }

    /// The lines the CHEAPEST_QUOTE_NOT_PREFERRED view lists
    pub async fn lines_cheapest_not_preferred(&self) -> u32 {
        self.summary.lines_cheapest_not_preferred
    }

    /// The lines the NO_PREFERRED_QUOTE_YET view lists
    pub async fn lines_no_preferred_quote_yet(&self) -> u32 {
        self.summary.lines_no_preferred_quote_yet
    }

    /// The lines the QUOTES_STILL_TO_EVALUATE view lists
    pub async fn lines_quotes_still_to_evaluate(&self) -> u32 {
        self.summary.lines_quotes_still_to_evaluate
    }
}

pub struct TenderEvaluationLineDetailNode {
    pub detail: TenderEvaluationLineDetail,
}

#[Object]
impl TenderEvaluationLineDetailNode {
    /// The line, its quotes in the order asked for
    pub async fn line(&self) -> TenderEvaluationLineNode {
        TenderEvaluationLineNode {
            line: self.detail.line.clone(),
        }
    }

    /// The line's place among the tender's lines with quotes, from 1; empty for a line with
    /// no quotes
    pub async fn position(&self) -> Option<u32> {
        self.detail.position
    }

    pub async fn lines_with_quotes(&self) -> u32 {
        self.detail.lines_with_quotes
    }

    /// The line with quotes before it, passing over lines with none
    pub async fn previous_line_id(&self) -> &Option<String> {
        &self.detail.previous_line_id
    }

    /// The line with quotes after it, passing over lines with none
    pub async fn next_line_id(&self) -> &Option<String> {
        &self.detail.next_line_id
    }
}

pub struct TenderEvaluationLineNode {
    line: EvaluationLine,
}

impl TenderEvaluationLineNode {
    pub fn from_domain(line: EvaluationLine) -> TenderEvaluationLineNode {
        TenderEvaluationLineNode { line }
    }
}

#[Object]
impl TenderEvaluationLineNode {
    pub async fn id(&self) -> &str {
        &self.line.line.id
    }

    pub async fn line_number(&self) -> i64 {
        self.line.line.line_number
    }

    pub async fn item(&self, ctx: &Context<'_>) -> Result<ItemNode> {
        let item_id = &self.line.line.item_id;
        let loader = ctx.get_loader::<DataLoader<ItemLoader>>();
        loader
            .load_one(item_id.clone())
            .await?
            .map(ItemNode::from_domain)
            .ok_or_else(|| {
                StandardGraphqlError::InternalError(format!(
                    "Cannot find item ({item_id}) on tender line ({})",
                    self.line.line.id
                ))
                .extend()
            })
    }

    /// The item's name as copied onto the line when the tender was confirmed
    pub async fn item_name(&self) -> &Option<String> {
        &self.line.line.item_name
    }

    pub async fn unit_name(&self) -> &Option<String> {
        &self.line.line.unit_name
    }

    pub async fn product_specifications(&self) -> &Option<String> {
        &self.line.line.product_specifications
    }

    /// The requested pack size
    pub async fn pack_size(&self) -> Option<f64> {
        self.line.line.pack_size
    }

    /// The requested number of packs
    pub async fn number_of_packs(&self) -> Option<i32> {
        self.line.line.number_of_packs
    }

    /// The requested total quantity, in units
    pub async fn total_quantity(&self) -> Option<f64> {
        self.line.line.total_quantity
    }

    pub async fn supply_conditions(&self) -> &Option<String> {
        &self.line.line.supply_conditions
    }

    pub async fn internal_comment(&self) -> &Option<String> {
        &self.line.line.internal_comment
    }

    pub async fn evaluation_note(&self) -> &Option<String> {
        &self.line.line.evaluation_note
    }

    pub async fn is_ranked_by_hand(&self) -> bool {
        self.line.line.is_ranked_by_hand
    }

    /// The line's quotes: in the supplier-name order, or the order a line read asks for
    pub async fn quotes(&self) -> Vec<TenderEvaluationQuoteNode> {
        self.line
            .quotes
            .iter()
            .cloned()
            .map(|quote| TenderEvaluationQuoteNode { quote })
            .collect()
    }

    pub async fn quote_count(&self) -> u32 {
        self.line.quote_count()
    }

    /// How many suppliers quoted
    pub async fn supplier_count(&self) -> u32 {
        self.line.supplier_count
    }

    /// Quotes acceptable or disqualified
    pub async fn evaluated_count(&self) -> u32 {
        self.line.evaluated_count
    }

    pub async fn acceptable_count(&self) -> u32 {
        self.line.acceptable_count
    }

    pub async fn disqualified_count(&self) -> u32 {
        self.line.disqualified_count
    }

    /// Every one of its quotes is acceptable or disqualified; false for a line with no quotes
    pub async fn is_evaluated(&self) -> bool {
        self.line.is_evaluated()
    }

    pub async fn preferred_quote_state(&self) -> TenderPreferredQuoteState {
        self.line.preferred_quote_state.into()
    }

    pub async fn preferred_quote(&self) -> Option<TenderEvaluationQuoteNode> {
        self.line
            .preferred_quote()
            .cloned()
            .map(|quote| TenderEvaluationQuoteNode { quote })
    }

    /// The preferred quote has a quote beside it, not disqualified, with a lower unit cost
    pub async fn preferred_is_not_cheapest(&self) -> bool {
        self.line.preferred_is_not_cheapest
    }

    /// The shelf life the supply conditions ask for, in whole months; empty when they name none
    /// that can be read
    pub async fn required_shelf_life_months(&self) -> Option<i32> {
        self.line.required_shelf_life_months
    }
}

/// A quote with its figures. Amounts in the store's currency are empty when the tender has no
/// rate for the quote's currency; figures are never rounded
pub struct TenderEvaluationQuoteNode {
    quote: EvaluationQuote,
}

#[Object]
impl TenderEvaluationQuoteNode {
    pub async fn id(&self) -> &str {
        &self.quote.quote.id
    }

    pub async fn tender_line_id(&self) -> &str {
        &self.quote.quote.tender_line_id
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

    pub async fn supplier_reference(&self) -> &Option<String> {
        &self.quote.quote.supplier_reference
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

    /// One of its line's lowest quotes: the lowest unit cost among the quotes not disqualified,
    /// on a line with at least two of them. The price adjustment isn't compared
    pub async fn is_lowest(&self) -> bool {
        self.quote.is_lowest
    }

    pub async fn evaluator_comment(&self) -> &Option<String> {
        &self.quote.quote.evaluator_comment
    }

    pub async fn offered_number_of_packs(&self) -> f64 {
        self.quote.quote.offered_number_of_packs
    }

    pub async fn offered_pack_size(&self) -> f64 {
        self.quote.quote.offered_pack_size
    }

    /// Offered pack size × offered number of packs, in units of the item
    pub async fn offered_quantity(&self) -> f64 {
        self.quote.figures.offered_quantity
    }

    /// In the quote's currency
    pub async fn price_per_pack(&self) -> f64 {
        self.quote.quote.price_per_pack
    }

    pub async fn currency_id(&self) -> &str {
        &self.quote.quote.currency_id
    }

    pub async fn currency_code(&self) -> &str {
        &self.quote.currency_code
    }

    /// The rate the quote converts to the store's currency at: 1 in the store's own currency
    pub async fn rate(&self) -> Option<f64> {
        self.quote.figures.rate
    }

    pub async fn price_per_pack_in_store_currency(&self) -> Option<f64> {
        self.quote.figures.price_per_pack_in_store_currency
    }

    /// Price per pack in the store's currency ÷ offered pack size
    pub async fn unit_cost(&self) -> Option<f64> {
        self.quote.figures.unit_cost
    }

    /// A percentage added to, or taken off, the price for comparing
    pub async fn price_adjustment_percent(&self) -> f64 {
        self.quote.quote.price_adjustment_percent
    }

    /// Unit cost × (1 + price adjustment ÷ 100)
    pub async fn adjusted_unit_cost(&self) -> Option<f64> {
        self.quote.figures.adjusted_unit_cost
    }

    /// Price per pack × offered number of packs
    pub async fn total_in_quote_currency(&self) -> f64 {
        self.quote.figures.total_in_quote_currency
    }

    pub async fn total_in_store_currency(&self) -> Option<f64> {
        self.quote.figures.total_in_store_currency
    }

    pub async fn shelf_life(&self) -> &str {
        &self.quote.quote.shelf_life
    }

    /// The shelf life in whole months: to the expiry date from today when one is given
    /// (negative once it has passed), otherwise the period given. Empty when it can't be read
    pub async fn shelf_life_months(&self) -> Option<i32> {
        self.quote.shelf_life_months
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

    /// The quote's own documents: its photos and attachments for this line
    pub async fn documents_count(&self) -> u32 {
        self.quote.documents_count
    }

    /// The supplier's documents, for the whole quote
    pub async fn supplier_documents_count(&self) -> u32 {
        self.quote.supplier_documents_count
    }
}
