//! The tender line rejections a user can meet, beyond the tender's own status errors.

use async_graphql::*;

use super::types::TenderLineQuantityProblem;

/// The item isn't one visible in the store, so it can't be on the store's tenders
pub struct TenderLineItemNotVisible;
#[Object]
impl TenderLineItemNotVisible {
    pub async fn description(&self) -> &str {
        "The item isn't visible in this store"
    }
}

pub struct TenderLineInvalidQuantity(pub TenderLineQuantityProblem);
#[Object]
impl TenderLineInvalidQuantity {
    pub async fn description(&self) -> &str {
        "The line can't be saved with this quantity"
    }

    pub async fn problem(&self) -> TenderLineQuantityProblem {
        self.0
    }
}

/// The estimated price per unit is zero or more
pub struct TenderLineNegativeEstimatedPrice;
#[Object]
impl TenderLineNegativeEstimatedPrice {
    pub async fn description(&self) -> &str {
        "The estimated price can't be negative"
    }
}

/// Lines are moved to a number from 1 to the number of lines less the number moved, plus 1
pub struct TenderLineNumberOutOfRange {
    pub max: i64,
}
#[Object]
impl TenderLineNumberOutOfRange {
    pub async fn description(&self) -> &str {
        "The lines can't be moved to this line number"
    }

    /// The highest line number the lines can be moved to
    pub async fn max(&self) -> i64 {
        self.max
    }
}

/// A line to move isn't one of the tender's
pub struct TenderLineNotOnTender(pub String);
#[Object]
impl TenderLineNotOnTender {
    pub async fn description(&self) -> &str {
        "The line isn't one of the tender's"
    }

    pub async fn id(&self) -> &str {
        &self.0
    }
}
