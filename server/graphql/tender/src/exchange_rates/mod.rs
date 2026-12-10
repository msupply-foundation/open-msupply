//! A tender's exchange rates (spec/procurement/evaluation/rules.md, "Exchange rates"): the
//! rates the Exchange rates window shows, and changing and confirming them. Open mSupply's own
//! current rates, and which currency is the home one, come from the `currencies` query.

use async_graphql::*;

mod query;
#[cfg(test)]
mod tests;
mod update;

pub use query::{TenderExchangeRateNode, TenderExchangeRatesNode, TenderExchangeRatesResponse};
pub use update::{
    TenderExchangeRateInput, UpdateTenderExchangeRatesError,
    UpdateTenderExchangeRatesErrorInterface, UpdateTenderExchangeRatesInput,
    UpdateTenderExchangeRatesResponse,
};

#[derive(Default, Clone)]
pub struct TenderExchangeRateQueries;

#[Object]
impl TenderExchangeRateQueries {
    /// The tender's exchange rates, each with how many of its quotes are in that currency
    pub async fn tender_exchange_rates(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        tender_id: String,
    ) -> Result<TenderExchangeRatesResponse> {
        query::get_tender_exchange_rates(ctx, &store_id, &tender_id)
    }
}

#[derive(Default, Clone)]
pub struct TenderExchangeRateMutations;

#[Object]
impl TenderExchangeRateMutations {
    /// Changes the tender's exchange rates and confirms them, all in one action
    pub async fn update_tender_exchange_rates(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UpdateTenderExchangeRatesInput,
        #[graphql(desc = "Timezone offset, in hours, today is counted in: no rate is dated later")]
        timezone_offset: Option<i32>,
    ) -> Result<UpdateTenderExchangeRatesResponse> {
        update::update_tender_exchange_rates(ctx, &store_id, input, timezone_offset)
    }
}
