use async_graphql::*;
use chrono::{DateTime, NaiveDate, Utc};
use graphql_core::{
    ContextExt,
    simple_generic_errors::{NodeError, NodeErrorInterface},
    standard_graphql_error::{StandardGraphqlError, validate_auth},
};
use graphql_types::types::CurrencyNode;
use repository::Currency;
use service::{
    auth::{Resource, ResourceAccessRequest},
    tender_exchange_rate::{
        GetTenderExchangeRatesError as ServiceError, TenderExchangeRateDetail, TenderExchangeRates,
    },
};

/// A tender's exchange rates, as the Exchange rates window shows them
pub struct TenderExchangeRatesNode {
    pub rates: TenderExchangeRates,
}

#[Object]
impl TenderExchangeRatesNode {
    pub async fn tender_id(&self) -> &str {
        &self.rates.tender.id
    }

    /// When the tender's exchange rates were last confirmed; empty until they are, and again
    /// when a quote adds a rate no one has checked
    pub async fn exchange_rates_confirmed_datetime(&self) -> Option<DateTime<Utc>> {
        self.rates
            .tender
            .exchange_rates_confirmed_datetime
            .map(|datetime| DateTime::<Utc>::from_naive_utc_and_offset(datetime, Utc))
    }

    /// In currency code order. The home currency has none: a quote in it converts at 1
    pub async fn nodes(&self) -> Vec<TenderExchangeRateNode> {
        self.rates
            .rates
            .iter()
            .map(|detail| TenderExchangeRateNode {
                detail: detail.clone(),
            })
            .collect()
    }
}

/// The rate the tender converts one currency at
pub struct TenderExchangeRateNode {
    detail: TenderExchangeRateDetail,
}

#[Object]
impl TenderExchangeRateNode {
    pub async fn id(&self) -> &str {
        &self.detail.rate.id
    }

    pub async fn currency_id(&self) -> &str {
        &self.detail.rate.currency_id
    }

    /// The currency, with open mSupply's own current rate and date for it
    pub async fn currency(&self) -> CurrencyNode {
        CurrencyNode::from_domain(Currency {
            currency_row: self.detail.currency.clone(),
        })
    }

    /// How much one unit of the currency is worth in the store's currency
    pub async fn rate(&self) -> f64 {
        self.detail.rate.rate
    }

    /// The date the rate was set
    pub async fn rate_date(&self) -> NaiveDate {
        self.detail.rate.rate_date
    }

    /// How many of the tender's quotes are in this currency
    pub async fn quote_count(&self) -> u32 {
        self.detail.quote_count
    }
}

#[derive(Union)]
pub enum TenderExchangeRatesResponse {
    Error(NodeError),
    Response(TenderExchangeRatesNode),
}

pub(super) fn get_tender_exchange_rates(
    ctx: &Context<'_>,
    store_id: &str,
    tender_id: &str,
) -> Result<TenderExchangeRatesResponse> {
    let user = validate_auth(
        ctx,
        &ResourceAccessRequest {
            resource: Resource::QueryTender,
            store_id: Some(store_id.to_string()),
            require_central_standalone: false,
        },
    )?;
    let service_provider = ctx.service_provider();
    let service_context = service_provider.context(store_id.to_string(), user.user_id)?;

    match service_provider
        .tender_exchange_rate_service
        .get_tender_exchange_rates(&service_context, store_id, tender_id)
    {
        Ok(rates) => Ok(TenderExchangeRatesResponse::Response(
            TenderExchangeRatesNode { rates },
        )),
        // A tender in another store isn't one this store can see.
        Err(ServiceError::TenderDoesNotExist | ServiceError::NotThisStoreTender) => {
            Ok(TenderExchangeRatesResponse::Error(NodeError {
                error: NodeErrorInterface::record_not_found(),
            }))
        }
        Err(error @ ServiceError::DatabaseError(_)) => {
            Err(StandardGraphqlError::InternalError(format!("{error:?}")).extend())
        }
    }
}
