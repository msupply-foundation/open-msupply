//! The rejections evaluation's writes add to the tender's (spec/procurement/evaluation/rules.md,
//! "Editing by status" and "Direct contracting").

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
