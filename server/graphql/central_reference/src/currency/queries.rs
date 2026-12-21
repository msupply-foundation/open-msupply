use crate::validate;
use async_graphql::*;
use chrono::NaiveDate;
use graphql_core::{ContextExt, standard_graphql_error::StandardGraphqlError};
use repository::CurrencyRow;
use service::{auth::Resource, central_records::currency};

pub struct CentralCurrencyNode {
    pub currency: CurrencyRow,
}

#[Object]
impl CentralCurrencyNode {
    pub async fn id(&self) -> &str {
        &self.currency.id
    }

    pub async fn code(&self) -> &str {
        &self.currency.code
    }

    /// Against the home currency, whose own rate is 1.
    pub async fn rate(&self) -> f64 {
        self.currency.rate
    }

    pub async fn is_home_currency(&self) -> bool {
        self.currency.is_home_currency
    }

    /// When the currency last changed, in the time zone of the user who changed it.
    pub async fn date_updated(&self) -> Option<NaiveDate> {
        self.currency.date_updated
    }

    pub async fn is_active(&self) -> bool {
        self.currency.is_active
    }
}

#[derive(SimpleObject)]
pub struct CentralCurrencyConnector {
    pub total_count: u32,
    pub nodes: Vec<CentralCurrencyNode>,
}

pub fn currencies(ctx: &Context<'_>, store_id: &str) -> Result<CentralCurrencyConnector> {
    validate(ctx, Resource::QueryCentralRecords, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let currencies = currency::currencies(&service_context)
        .map_err(StandardGraphqlError::from_repository_error)?;
    Ok(CentralCurrencyConnector {
        total_count: currencies.len() as u32,
        nodes: currencies
            .into_iter()
            .map(|currency| CentralCurrencyNode { currency })
            .collect(),
    })
}
