//! One tender line for its line page (spec/procurement/evaluation/ui-surface.md, EV2): its
//! quotes, sortable by a column of the quotes table, and its place among the lines with
//! quotes for the pager.

use std::cmp::Ordering;

use chrono::NaiveDate;

use repository::{TenderDeliveryMethod, TenderQuoteEvaluationOutcome, TenderRow};

use super::{
    figures::{compare_text, supplier_name_order},
    read::{EvaluationLine, EvaluationQuote, TenderEvaluationReadError, tender_evaluation_lines},
};
use crate::service_provider::ServiceContext;

#[cfg(test)]
mod test;

/// The columns of a line's quotes table, each sorting by the first fact its cell shows.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TenderEvaluationQuoteSortField {
    /// The supplier-name order (spec/procurement/evaluation/rules.md, "Comparing quotes").
    SupplierName,
    /// Manufacturer, then brand name.
    Product,
    /// Offered pack size.
    PackSize,
    /// Offered quantity.
    Quantity,
    /// Shelf life in months (spec/procurement/evaluation/rules.md, "Comparing quotes").
    ShelfLife,
    /// Manufacturer lead time plus delivery time, in weeks.
    DeliveryTime,
    /// Fastest first: air, road, then sea.
    DeliveryMethod,
    SupplierComment,
    SupplierReference,
    UnitCost,
    /// Total in the store's currency.
    Total,
    PriceAdjustment,
    AdjustedUnitCost,
    Rank,
    EvaluatorComment,
    /// Preferred, acceptable, not evaluated, then disqualified.
    Decision,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct TenderEvaluationQuoteSort {
    pub key: TenderEvaluationQuoteSortField,
    pub desc: Option<bool>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct TenderEvaluationLineInput {
    pub tender_id: String,
    pub tender_line_id: String,
    /// The supplier-name order when not given.
    pub sort: Option<TenderEvaluationQuoteSort>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct TenderEvaluationLineDetail {
    pub tender: TenderRow,
    /// The line, its quotes in the order asked for.
    pub line: EvaluationLine,
    /// The line's place among the tender's lines with quotes, from 1; none for a line with
    /// no quotes.
    pub position: Option<u32>,
    pub lines_with_quotes: u32,
    /// The lines with quotes either side of it, in line-number order, passing over lines
    /// with none.
    pub previous_line_id: Option<String>,
    pub next_line_id: Option<String>,
}

pub fn get_tender_evaluation_line(
    ctx: &ServiceContext,
    store_id: &str,
    input: TenderEvaluationLineInput,
    today: NaiveDate,
) -> Result<TenderEvaluationLineDetail, TenderEvaluationReadError> {
    let (tender, lines) = tender_evaluation_lines(ctx, store_id, &input.tender_id, today)?;

    let with_quotes: Vec<&EvaluationLine> = lines.iter().filter(|line| line.has_quotes()).collect();
    let index = with_quotes
        .iter()
        .position(|line| line.line.id == input.tender_line_id);
    let previous_line_id = index
        .and_then(|index| index.checked_sub(1))
        .map(|index| with_quotes[index].line.id.clone());
    let next_line_id = index
        .and_then(|index| with_quotes.get(index + 1))
        .map(|line| line.line.id.clone());
    let lines_with_quotes = with_quotes.len() as u32;

    let mut line = lines
        .into_iter()
        .find(|line| line.line.id == input.tender_line_id)
        .ok_or(TenderEvaluationReadError::TenderLineDoesNotExist)?;
    if let Some(sort) = input.sort {
        sort_quotes(&mut line.quotes, sort);
    }

    Ok(TenderEvaluationLineDetail {
        tender,
        line,
        position: index.map(|index| index as u32 + 1),
        lines_with_quotes,
        previous_line_id,
        next_line_id,
    })
}

/// Sorts a line's quotes by a column. Quotes alike in it follow in the supplier-name order,
/// whichever way the column runs, and a quote with no value in it (no rate, no rank, no
/// comment) is last either way.
pub fn sort_quotes(quotes: &mut [EvaluationQuote], sort: TenderEvaluationQuoteSort) {
    use TenderEvaluationQuoteSortField as Field;

    let desc = sort.desc.unwrap_or(false);
    let directed = |ordering: Ordering| if desc { ordering.reverse() } else { ordering };
    quotes.sort_by(|a, b| {
        let by_column = match sort.key {
            Field::SupplierName => Ordering::Equal,
            Field::Product => directed(
                compare_text(&a.quote.manufacturer, &b.quote.manufacturer).then_with(|| {
                    compare_text(
                        a.quote.brand_name.as_deref().unwrap_or(""),
                        b.quote.brand_name.as_deref().unwrap_or(""),
                    )
                }),
            ),
            Field::PackSize => directed(
                a.quote
                    .offered_pack_size
                    .total_cmp(&b.quote.offered_pack_size),
            ),
            Field::Quantity => directed(
                a.figures
                    .offered_quantity
                    .total_cmp(&b.figures.offered_quantity),
            ),
            Field::ShelfLife => by_number(
                a.shelf_life_months.map(f64::from),
                b.shelf_life_months.map(f64::from),
                desc,
            ),
            Field::DeliveryTime => directed(delivery_weeks(a).cmp(&delivery_weeks(b))),
            Field::DeliveryMethod => {
                directed(delivery_method_place(a).cmp(&delivery_method_place(b)))
            }
            Field::SupplierComment => {
                by_text(&a.quote.supplier_comment, &b.quote.supplier_comment, desc)
            }
            Field::SupplierReference => by_text(
                &a.quote.supplier_reference,
                &b.quote.supplier_reference,
                desc,
            ),
            Field::UnitCost => by_number(a.figures.unit_cost, b.figures.unit_cost, desc),
            Field::Total => by_number(
                a.figures.total_in_store_currency,
                b.figures.total_in_store_currency,
                desc,
            ),
            Field::PriceAdjustment => directed(
                a.quote
                    .price_adjustment_percent
                    .total_cmp(&b.quote.price_adjustment_percent),
            ),
            Field::AdjustedUnitCost => by_number(
                a.figures.adjusted_unit_cost,
                b.figures.adjusted_unit_cost,
                desc,
            ),
            Field::Rank => by_number(
                a.quote.rank.map(f64::from),
                b.quote.rank.map(f64::from),
                desc,
            ),
            Field::EvaluatorComment => {
                by_text(&a.quote.evaluator_comment, &b.quote.evaluator_comment, desc)
            }
            Field::Decision => directed(decision_place(a).cmp(&decision_place(b))),
        };
        let by_supplier_name = supplier_name_order(&a.supplier_name_key(), &b.supplier_name_key());
        // The supplier-name column runs either way; every other column's ties follow it A to Z.
        match sort.key {
            Field::SupplierName => directed(by_supplier_name),
            _ => by_column.then(by_supplier_name),
        }
    });
}

/// A number column, with no value last whichever way it runs.
fn by_number(a: Option<f64>, b: Option<f64>, desc: bool) -> Ordering {
    match (a, b) {
        (Some(a), Some(b)) if desc => b.total_cmp(&a),
        (Some(a), Some(b)) => a.total_cmp(&b),
        (Some(_), None) => Ordering::Less,
        (None, Some(_)) => Ordering::Greater,
        (None, None) => Ordering::Equal,
    }
}

/// A text column, with no text (or only spaces) last whichever way it runs.
fn by_text(a: &Option<String>, b: &Option<String>, desc: bool) -> Ordering {
    let text = |value: &Option<String>| {
        value
            .as_deref()
            .map(str::trim)
            .filter(|text| !text.is_empty())
            .map(str::to_lowercase)
    };
    match (text(a), text(b)) {
        (Some(a), Some(b)) if desc => b.cmp(&a),
        (Some(a), Some(b)) => a.cmp(&b),
        (Some(_), None) => Ordering::Less,
        (None, Some(_)) => Ordering::Greater,
        (None, None) => Ordering::Equal,
    }
}

fn delivery_weeks(quote: &EvaluationQuote) -> i32 {
    quote.quote.manufacturer_lead_time_weeks + quote.quote.delivery_time_weeks
}

/// The delivery methods, fastest first: air, road, sea, then none given.
fn delivery_method_place(quote: &EvaluationQuote) -> u8 {
    match quote.quote.delivery_method {
        Some(TenderDeliveryMethod::Air) => 0,
        Some(TenderDeliveryMethod::Road) => 1,
        Some(TenderDeliveryMethod::Sea) => 2,
        None => 3,
    }
}

fn decision_place(quote: &EvaluationQuote) -> u8 {
    match (quote.quote.is_preferred, quote.quote.evaluation_outcome) {
        (true, _) => 0,
        (false, TenderQuoteEvaluationOutcome::Acceptable) => 1,
        (false, TenderQuoteEvaluationOutcome::NotEvaluated) => 2,
        (false, TenderQuoteEvaluationOutcome::Disqualified) => 3,
    }
}
