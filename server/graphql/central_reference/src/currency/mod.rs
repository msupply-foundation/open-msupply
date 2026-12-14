mod insert;
mod queries;
mod update;

use async_graphql::*;
use chrono::{Local, NaiveDate};
pub use insert::*;
pub use queries::*;
pub use update::*;

#[derive(Default, Clone)]
pub struct CentralCurrencyQueries;

#[Object]
impl CentralCurrencyQueries {
    /// Every currency, inactive ones too.
    pub async fn currencies(
        &self,
        ctx: &Context<'_>,
        store_id: String,
    ) -> Result<CentralCurrencyConnector> {
        currencies(ctx, &store_id)
    }
}

#[derive(Default, Clone)]
pub struct CentralCurrencyMutations;

#[Object]
impl CentralCurrencyMutations {
    /// Saved active. Made the home currency, it takes the flag from the one that had it.
    pub async fn insert_currency(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: InsertCentralCurrencyInput,
        #[graphql(
            desc = "The user's date in their own time zone, which the currency's dateUpdated is set to. Without it, the server's local date"
        )]
        today: Option<NaiveDate>,
    ) -> Result<InsertCentralCurrencyResponse> {
        insert_currency(ctx, &store_id, input, or_local_today(today))
    }

    /// Made the home currency, it takes the flag from the one that had it.
    pub async fn update_currency(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UpdateCentralCurrencyInput,
        #[graphql(
            desc = "The user's date in their own time zone, which the currency's dateUpdated is set to. Without it, the server's local date"
        )]
        today: Option<NaiveDate>,
    ) -> Result<UpdateCentralCurrencyResponse> {
        update_currency(ctx, &store_id, input, or_local_today(today))
    }
}

fn or_local_today(today: Option<NaiveDate>) -> NaiveDate {
    today.unwrap_or_else(|| Local::now().date_naive())
}

pub struct CentralCurrencyCodeRequired;
#[Object]
impl CentralCurrencyCodeRequired {
    pub async fn description(&self) -> &str {
        "A currency needs a code"
    }
}

pub struct CentralCurrencyCodeInvalid;
#[Object]
impl CentralCurrencyCodeInvalid {
    pub async fn description(&self) -> &str {
        "A currency's code is three capital letters, such as USD"
    }
}

pub struct CentralCurrencyRateNotPositive;
#[Object]
impl CentralCurrencyRateNotPositive {
    pub async fn description(&self) -> &str {
        "A currency's rate must be above 0"
    }
}

pub struct CentralCurrencyHomeRateNotOne;
#[Object]
impl CentralCurrencyHomeRateNotOne {
    pub async fn description(&self) -> &str {
        "The home currency's rate must be 1"
    }
}

pub struct CentralCurrencyHomeCurrencyInactive;
#[Object]
impl CentralCurrencyHomeCurrencyInactive {
    pub async fn description(&self) -> &str {
        "The home currency can't be inactive. Make another currency the home currency first"
    }
}

/// Invoices or purchase orders are valued in the home currency, so it must stay the home
/// currency.
pub struct CentralCurrencyHomeCurrencyInUse {
    pub home_currency_id: String,
}
#[Object]
impl CentralCurrencyHomeCurrencyInUse {
    pub async fn description(&self) -> &str {
        "Records are valued in the home currency, so it must stay the home currency"
    }

    /// The home currency that must keep the flag.
    pub async fn home_currency_id(&self) -> &str {
        &self.home_currency_id
    }
}

pub struct CentralCurrencyNoHomeCurrency;
#[Object]
impl CentralCurrencyNoHomeCurrency {
    pub async fn description(&self) -> &str {
        "One currency must be the home currency. Make another currency the home currency instead"
    }
}

#[cfg(test)]
mod tests;
