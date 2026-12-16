//! A tender's exchange rates: what each quote currency is worth in the store's currency
//! (spec/procurement/evaluation/rules.md, "Exchange rates").
//!
//! A tender takes its rates from open mSupply's currencies when it reaches Responses Received
//! ([`seed_tender_exchange_rates`]), and a quote in a currency it has no rate for adds that
//! currency's ([`add_tender_exchange_rate_for_currency`]). From then on only a user changes them
//! ([`TenderExchangeRateServiceTrait::update_tender_exchange_rates`]).

use chrono::FixedOffset;

use crate::service_provider::ServiceContext;

mod query;
mod seed;
#[cfg(test)]
mod test_util;
#[cfg(test)]
mod tests;
mod update;

pub use query::{
    GetTenderExchangeRatesError, TenderExchangeRateDetail, TenderExchangeRates,
    load_tender_exchange_rates,
};
pub use seed::{add_tender_exchange_rate_for_currency, seed_tender_exchange_rates};
pub use update::{
    TenderExchangeRateChange, UpdateTenderExchangeRatesError, UpdateTenderExchangeRatesInput,
};

pub trait TenderExchangeRateServiceTrait: Sync + Send {
    /// The tender's rates, each with its currency and how many of the tender's quotes are in it.
    fn get_tender_exchange_rates(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        tender_id: &str,
    ) -> Result<TenderExchangeRates, GetTenderExchangeRatesError> {
        query::get_tender_exchange_rates(ctx, store_id, tender_id)
    }

    /// Changes the tender's rates and confirms them, all in one action. "Today", which no rate's
    /// date may be after, is counted in `time_zone`.
    fn update_tender_exchange_rates(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: UpdateTenderExchangeRatesInput,
        time_zone: &FixedOffset,
    ) -> Result<TenderExchangeRates, UpdateTenderExchangeRatesError> {
        update::update_tender_exchange_rates(ctx, store_id, input, time_zone)
    }
}

pub struct TenderExchangeRateService;
impl TenderExchangeRateServiceTrait for TenderExchangeRateService {}
