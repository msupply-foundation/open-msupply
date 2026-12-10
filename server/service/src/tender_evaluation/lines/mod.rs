//! The Evaluate tab's list of tender lines (spec/procurement/evaluation/rules.md, "The list of
//! tender lines"): each line's preferred quote and counts, the tender's counts, the views and
//! the search.

use std::collections::HashSet;

use chrono::NaiveDate;
use repository::{EqualFilter, StringFilter, TenderLineFilter, TenderLineRepository};

use super::read::{
    EvaluationLine, PreferredQuoteState, TenderEvaluationReadError, tender_evaluation_lines,
};
use crate::service_provider::ServiceContext;

#[cfg(test)]
mod test;

/// Which of the tender's lines the list shows.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum TenderEvaluationLineView {
    /// Every line.
    #[default]
    AllLines,
    LinesWithNoQuotes,
    /// The lines with at least one quote not evaluated.
    QuotesStillToEvaluate,
    /// The lines with quotes the evaluators aren't done with: no preferred quote, and not every
    /// quote disqualified (`EvaluationLine::is_reviewed`).
    NotReviewed,
    /// The lines with quotes and no preferred quote.
    NoPreferredQuoteYet,
    /// The lines with a preferred quote and another quote, not disqualified, with a lower
    /// compared unit cost. ⚠️ VERIFY in the spec: a cheaper quote not yet evaluated counts, as
    /// the PRD has it.
    CheapestQuoteNotPreferred,
}

impl TenderEvaluationLineView {
    pub fn lists(&self, line: &EvaluationLine) -> bool {
        match self {
            TenderEvaluationLineView::AllLines => true,
            TenderEvaluationLineView::LinesWithNoQuotes => !line.has_quotes(),
            TenderEvaluationLineView::QuotesStillToEvaluate => {
                line.quotes.iter().any(|quote| !quote.is_evaluated())
            }
            TenderEvaluationLineView::NotReviewed => line.has_quotes() && !line.is_reviewed(),
            TenderEvaluationLineView::NoPreferredQuoteYet => {
                line.has_quotes() && line.preferred_quote().is_none()
            }
            TenderEvaluationLineView::CheapestQuoteNotPreferred => line.preferred_is_not_cheapest,
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct TenderEvaluationLinesInput {
    pub tender_id: String,
    /// All lines when not given.
    pub view: Option<TenderEvaluationLineView>,
    /// Narrows the list to the lines whose item code or name contains it.
    pub item_code_or_name: Option<String>,
}

/// The tender's counts, over all its lines whatever the view and search.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct TenderEvaluationSummary {
    pub line_count: u32,
    pub lines_with_no_quotes: u32,
    pub lines_with_quotes: u32,
    /// The lines with quotes whose every quote is acceptable or disqualified.
    pub evaluated_lines: u32,
    pub lines_with_preferred_quote: u32,
    /// The lines with at least one acceptable quote: a direct-contracting tender's summary
    /// counts these in place of the lines with a preferred quote.
    pub lines_with_acceptable_quote: u32,
    /// The lines the `NotReviewed` view lists.
    pub lines_not_reviewed: u32,
    /// The lines the `CheapestQuoteNotPreferred` view lists.
    pub lines_cheapest_not_preferred: u32,
    /// The lines the `NoPreferredQuoteYet` view lists.
    pub lines_no_preferred_quote_yet: u32,
    /// The lines the `QuotesStillToEvaluate` view lists.
    pub lines_quotes_still_to_evaluate: u32,
}

#[derive(Clone, Debug, PartialEq)]
pub struct TenderEvaluationLines {
    /// In line-number order.
    pub lines: Vec<EvaluationLine>,
    pub summary: TenderEvaluationSummary,
}

pub fn get_tender_evaluation_lines(
    ctx: &ServiceContext,
    store_id: &str,
    input: TenderEvaluationLinesInput,
    today: NaiveDate,
) -> Result<TenderEvaluationLines, TenderEvaluationReadError> {
    let (_, lines) = tender_evaluation_lines(ctx, store_id, &input.tender_id, today)?;
    let summary = summary(&lines);

    let searched: Option<HashSet<String>> = match input
        .item_code_or_name
        .filter(|search| !search.trim().is_empty())
    {
        Some(search) => Some(
            TenderLineRepository::new(&ctx.connection)
                .query_by_filter(
                    TenderLineFilter::new()
                        .tender_id(EqualFilter::equal_to(input.tender_id.clone()))
                        .item_code_or_name(StringFilter::like(search.trim())),
                )?
                .into_iter()
                .map(|line| line.id)
                .collect(),
        ),
        None => None,
    };
    let view = input.view.unwrap_or_default();
    let lines = lines
        .into_iter()
        .filter(|line| {
            searched
                .as_ref()
                .is_none_or(|searched| searched.contains(&line.line.id))
        })
        .filter(|line| view.lists(line))
        .collect();

    Ok(TenderEvaluationLines { lines, summary })
}

fn summary(lines: &[EvaluationLine]) -> TenderEvaluationSummary {
    let count = |listed: fn(&EvaluationLine) -> bool| {
        lines.iter().filter(|line| listed(line)).count() as u32
    };
    // Each Show option's count is what its view lists, so the two can't disagree.
    let view_count = |view: TenderEvaluationLineView| {
        lines.iter().filter(|line| view.lists(line)).count() as u32
    };
    TenderEvaluationSummary {
        line_count: lines.len() as u32,
        lines_with_no_quotes: view_count(TenderEvaluationLineView::LinesWithNoQuotes),
        lines_with_quotes: count(EvaluationLine::has_quotes),
        evaluated_lines: count(EvaluationLine::is_evaluated),
        lines_with_preferred_quote: count(|line| {
            line.preferred_quote_state == PreferredQuoteState::Preferred
        }),
        lines_with_acceptable_quote: count(|line| line.acceptable_count > 0),
        lines_not_reviewed: view_count(TenderEvaluationLineView::NotReviewed),
        lines_cheapest_not_preferred: view_count(
            TenderEvaluationLineView::CheapestQuoteNotPreferred,
        ),
        lines_no_preferred_quote_yet: view_count(TenderEvaluationLineView::NoPreferredQuoteYet),
        lines_quotes_still_to_evaluate: view_count(TenderEvaluationLineView::QuotesStillToEvaluate),
    }
}
