//! The rejections evaluation's writes add to the tender's (spec/procurement/evaluation/rules.md,
//! "Editing by status", "Direct contracting", "Ranking quotes" and "Adjusted price").

use async_graphql::*;
use chrono::{DateTime, NaiveDateTime, Utc};

pub struct TenderEvaluationNotStarted;
#[Object]
impl TenderEvaluationNotStarted {
    pub async fn description(&self) -> &str {
        "The tender has no responses to evaluate yet"
    }
}

/// At Responses Received, evaluation opens once the response deadline has passed
pub struct TenderResponseDeadlineNotPassed {
    pub response_deadline: NaiveDateTime,
}
#[Object]
impl TenderResponseDeadlineNotPassed {
    pub async fn description(&self) -> &str {
        "Evaluation opens once the tender's response deadline has passed"
    }

    pub async fn response_deadline_datetime(&self) -> DateTime<Utc> {
        DateTime::from_naive_utc_and_offset(self.response_deadline, Utc)
    }
}

pub struct OutcomeNotAllowedForDirectContracting;
#[Object]
impl OutcomeNotAllowedForDirectContracting {
    pub async fn description(&self) -> &str {
        "A direct-contracting tender's quote can only be acceptable or not evaluated"
    }
}

pub struct PreferredQuoteMustBeAcceptable;
#[Object]
impl PreferredQuoteMustBeAcceptable {
    pub async fn description(&self) -> &str {
        "A preferred quote is acceptable, so it can't be given another outcome"
    }
}

pub struct RankedQuoteMustBeAcceptable;
#[Object]
impl RankedQuoteMustBeAcceptable {
    pub async fn description(&self) -> &str {
        "Only an acceptable quote has a rank"
    }
}

/// A rank given by hand must be from 1 to the number of the line's acceptable quotes
pub struct TenderQuoteRankOutOfRange {
    pub acceptable_quote_count: i32,
}
#[Object]
impl TenderQuoteRankOutOfRange {
    pub async fn description(&self) -> &str {
        "The rank must be from 1 to the number of the line's acceptable quotes"
    }

    /// The highest rank the line's quotes can be given
    pub async fn acceptable_quote_count(&self) -> i32 {
        self.acceptable_quote_count
    }
}

/// A line's preferred quote is ranked 1: it can't be given another rank, and no other quote
/// can be given 1
pub struct PreferredQuoteRanksFirst;
#[Object]
impl PreferredQuoteRanksFirst {
    pub async fn description(&self) -> &str {
        "The line's preferred quote is ranked first"
    }
}

pub struct PriceAdjustmentTooLow;
#[Object]
impl PriceAdjustmentTooLow {
    pub async fn description(&self) -> &str {
        "A price adjustment must be more than -100%"
    }
}
