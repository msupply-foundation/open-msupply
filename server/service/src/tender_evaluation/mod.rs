//! A tender's evaluation: each quote's outcome, the lines' ranks and preferred quotes
//! (spec/procurement/evaluation).

pub mod evaluate_quote;
pub mod figures;
pub mod line;
pub mod lines;
pub mod read;
pub mod rerank;
pub mod shelf_life;
pub mod update_line;
pub mod write;

#[cfg(test)]
mod test_data;
#[cfg(test)]
mod test_preference;
#[cfg(test)]
mod write_test_data;

pub use evaluate_quote::{EvaluateTenderQuoteError, EvaluateTenderQuoteInput};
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
pub use rerank::{
    rerank_after_rate_change, rerank_line_after_cost_change, take_quote_out_of_ranks,
};
pub use update_line::{UpdateTenderLineEvaluationError, UpdateTenderLineEvaluationInput};
pub use write::{EvaluationWriteCheckError, check_evaluation_open};

use chrono::NaiveDate;

use crate::service_provider::ServiceContext;

pub trait TenderEvaluationServiceTrait: Sync + Send {
    /// The Evaluate tab's list of the tender's lines, with the tender's counts. In this and
    /// the methods below, `today` is the user's date, which a quote's shelf life is counted
    /// from when it is given as an expiry date.
    fn get_tender_evaluation_lines(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: TenderEvaluationLinesInput,
        today: NaiveDate,
    ) -> Result<TenderEvaluationLines, TenderEvaluationReadError> {
        lines::get_tender_evaluation_lines(ctx, store_id, input, today)
    }

    /// One tender line with its quotes, for its line page.
    fn get_tender_evaluation_line(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: TenderEvaluationLineInput,
        today: NaiveDate,
    ) -> Result<TenderEvaluationLineDetail, TenderEvaluationReadError> {
        line::get_tender_evaluation_line(ctx, store_id, input, today)
    }

    /// Judges a quote: its outcome, preferred mark, rank, price adjustment and evaluator
    /// comment. Returns its line.
    fn evaluate_tender_quote(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: EvaluateTenderQuoteInput,
        today: NaiveDate,
    ) -> Result<EvaluationLine, EvaluateTenderQuoteError> {
        evaluate_quote::evaluate_tender_quote(ctx, store_id, input, today)
    }

    /// Changes a tender line's evaluation note, or returns its ranks to cost order. Returns the
    /// line.
    fn update_tender_line_evaluation(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: UpdateTenderLineEvaluationInput,
        today: NaiveDate,
    ) -> Result<EvaluationLine, UpdateTenderLineEvaluationError> {
        update_line::update_tender_line_evaluation(ctx, store_id, input, today)
    }
}

pub struct TenderEvaluationService;
impl TenderEvaluationServiceTrait for TenderEvaluationService {}
