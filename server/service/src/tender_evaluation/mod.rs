//! A tender's evaluation: each quote's outcome, the lines' ranks and preferred quotes
//! (spec/procurement/evaluation).

pub mod figures;
pub mod line;
pub mod lines;
pub mod read;
pub mod rerank;

#[cfg(test)]
mod test_data;
#[cfg(test)]
mod test_preference;

pub use figures::{QuoteFigures, lowest_quote_ids, quote_figures, supplier_name_order};
pub use line::{
    TenderEvaluationLineDetail, TenderEvaluationLineInput, TenderEvaluationQuoteSort,
    TenderEvaluationQuoteSortField,
};
pub use lines::{
    TenderEvaluationLineView, TenderEvaluationLines, TenderEvaluationLinesInput,
    TenderEvaluationSummary,
};
pub use read::{EvaluationLine, EvaluationQuote, PreferredQuoteState, TenderEvaluationReadError};
pub use rerank::rerank_after_rate_change;

use crate::service_provider::ServiceContext;

pub trait TenderEvaluationServiceTrait: Sync + Send {
    /// The Evaluate tab's list of the tender's lines, with the tender's counts.
    fn get_tender_evaluation_lines(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: TenderEvaluationLinesInput,
    ) -> Result<TenderEvaluationLines, TenderEvaluationReadError> {
        lines::get_tender_evaluation_lines(ctx, store_id, input)
    }

    /// One tender line with its quotes, for its line page.
    fn get_tender_evaluation_line(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: TenderEvaluationLineInput,
    ) -> Result<TenderEvaluationLineDetail, TenderEvaluationReadError> {
        line::get_tender_evaluation_line(ctx, store_id, input)
    }
}

pub struct TenderEvaluationService;
impl TenderEvaluationServiceTrait for TenderEvaluationService {}
