//! An item's history in the store, for the tender line window.

use async_graphql::*;
use chrono::NaiveDate;
use graphql_core::{
    ContextExt,
    standard_graphql_error::{StandardGraphqlError, validate_auth},
};
use service::{
    auth::{Resource, ResourceAccessRequest},
    tender_line::TenderItemHistory,
};

/// What the store has paid for an item, how much it uses and how often it ran out. A figure
/// with no data behind it is null, never 0.
pub struct TenderItemHistoryNode {
    pub history: TenderItemHistory,
}

#[Object]
impl TenderItemHistoryNode {
    /// Pack size of the item's most recent purchase, or null with none
    pub async fn last_pack_size(&self) -> Option<f64> {
        self.history.last_pack_size
    }

    /// Price per unit of the most recent purchase, in the store's currency, or null
    pub async fn last_purchase_price_per_unit(&self) -> Option<f64> {
        self.history.last_purchase_price_per_unit
    }

    /// Average price per unit over purchases received in the last 12 months, or null
    #[graphql(name = "averagePricePerUnit12Months")]
    pub async fn average_price_per_unit_12_months(&self) -> Option<f64> {
        self.history.average_price_per_unit_12_months
    }

    /// Average monthly consumption, as the item's stats give it for the store, or null when
    /// the item has no consumption recorded in the last 24 months
    pub async fn average_monthly_consumption(&self) -> Option<f64> {
        self.history.average_monthly_consumption
    }

    /// Units used in the 12 whole months to the end of last month, or null when the store has
    /// no record of the item in that period: no consumption in it and no stock movement of the
    /// item up to its end. 0 when the store had held the item and used none
    #[graphql(name = "usedLast12Months")]
    pub async fn used_last_12_months(&self) -> Option<f64> {
        self.history.last_12_months.used
    }

    /// Units used in the 12 months before those, or null likewise
    #[graphql(name = "usedPrior12Months")]
    pub async fn used_prior_12_months(&self) -> Option<f64> {
        self.history.prior_12_months.used
    }

    /// Whole days out of stock in the later period, or null when the store had no stock
    /// movement of the item up to its end (it never held the item). 0 when it was in stock
    /// every day. Days before the store first held the item aren't counted
    #[graphql(name = "daysOutOfStockLast12Months")]
    pub async fn days_out_of_stock_last_12_months(&self) -> Option<f64> {
        self.history.last_12_months.days_out_of_stock
    }

    /// Whole days out of stock in the earlier period, or null likewise
    #[graphql(name = "daysOutOfStockPrior12Months")]
    pub async fn days_out_of_stock_prior_12_months(&self) -> Option<f64> {
        self.history.prior_12_months.days_out_of_stock
    }

    /// First day of the later period, so the window can label it (e.g. Nov 2025 – Oct 2026)
    #[graphql(name = "last12MonthsStart")]
    pub async fn last_12_months_start(&self) -> NaiveDate {
        self.history.last_12_months.start
    }

    /// First day of the earlier period
    #[graphql(name = "prior12MonthsStart")]
    pub async fn prior_12_months_start(&self) -> NaiveDate {
        self.history.prior_12_months.start
    }
}

pub fn tender_item_history(
    ctx: &Context<'_>,
    store_id: &str,
    item_id: &str,
) -> Result<TenderItemHistoryNode> {
    validate_auth(
        ctx,
        &ResourceAccessRequest {
            resource: Resource::QueryTender,
            store_id: Some(store_id.to_string()),
            require_central_standalone: false,
        },
    )?;
    let service_provider = ctx.service_provider();
    let service_context = service_provider.basic_context()?;
    service_provider
        .tender_line_service
        .get_tender_item_history(&service_context, store_id, item_id)
        .map(|history| TenderItemHistoryNode { history })
        .map_err(|error| StandardGraphqlError::InternalError(format!("{error:?}")).extend())
}
