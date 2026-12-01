use repository::{TenderQuoteRow, TenderRow};
use serde::Serialize;

use super::super::write::LineIdentity;

/// A quote's evaluation as a "quote evaluated" log entry holds it: the details that changed,
/// each with its old and new value, and in its new values always the supplier and the tender
/// line, so the entry names what was judged (spec/procurement/evaluation/data.md).
#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
pub(super) struct QuoteEvaluationLog {
    supplier: String,
    #[serde(flatten)]
    line: LineIdentity,
    evaluation_outcome: String,
    preferred: bool,
    rank: Option<i32>,
    price_adjustment_percent: f64,
    evaluator_comment: Option<String>,
}

impl QuoteEvaluationLog {
    pub(super) fn new(
        supplier: &str,
        line: &LineIdentity,
        quote: &TenderQuoteRow,
    ) -> QuoteEvaluationLog {
        QuoteEvaluationLog {
            supplier: supplier.to_string(),
            line: line.clone(),
            evaluation_outcome: quote.evaluation_outcome.as_ref().to_string(),
            preferred: quote.is_preferred,
            rank: quote.rank,
            price_adjustment_percent: quote.price_adjustment_percent,
            evaluator_comment: quote.evaluator_comment.clone(),
        }
    }
}

/// The tender's status, as the entry for reaching a status holds it.
#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
pub(super) struct StatusLog {
    status: String,
}

impl From<&TenderRow> for StatusLog {
    fn from(tender: &TenderRow) -> Self {
        StatusLog {
            status: tender.status.as_ref().to_string(),
        }
    }
}
