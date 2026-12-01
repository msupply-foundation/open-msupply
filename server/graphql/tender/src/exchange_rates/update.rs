use async_graphql::*;
use chrono::NaiveDate;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{RecordBelongsToAnotherStore, RecordNotFound},
    standard_graphql_error::StandardGraphqlError::{BadUserInput, InternalError},
};
use service::tender_exchange_rate::{
    TenderExchangeRateChange, TenderExchangeRates, UpdateTenderExchangeRatesError as ServiceError,
    UpdateTenderExchangeRatesInput as ServiceInput,
};

use super::query::TenderExchangeRatesNode;
use crate::{
    errors::TenderIsFinalised, mutations::mutate_tender_context, queries::parse_time_zone,
};

#[derive(InputObject)]
pub struct UpdateTenderExchangeRatesInput {
    pub tender_id: String,
    /// The rates to set, at most one for each of the tender's currencies. A currency not listed
    /// keeps its rate
    pub rates: Vec<TenderExchangeRateInput>,
}

#[derive(InputObject)]
pub struct TenderExchangeRateInput {
    pub currency_id: String,
    /// More than 0
    pub rate: f64,
    /// Not later than today
    pub rate_date: NaiveDate,
}

impl UpdateTenderExchangeRatesInput {
    pub fn to_domain(self) -> ServiceInput {
        let UpdateTenderExchangeRatesInput { tender_id, rates } = self;
        ServiceInput {
            tender_id,
            rates: rates
                .into_iter()
                .map(
                    |TenderExchangeRateInput {
                         currency_id,
                         rate,
                         rate_date,
                     }| TenderExchangeRateChange {
                        currency_id,
                        rate,
                        rate_date,
                    },
                )
                .collect(),
        }
    }
}

/// Rates are taken when the tender reaches Responses Received
pub struct TenderHasNotReachedResponsesReceived;
#[Object]
impl TenderHasNotReachedResponsesReceived {
    pub async fn description(&self) -> &str {
        "The tender has no exchange rates until its quotes arrive"
    }
}

pub struct TenderHasNoExchangeRates;
#[Object]
impl TenderHasNoExchangeRates {
    pub async fn description(&self) -> &str {
        "The tender has no exchange rates to change"
    }
}

/// A rate of 0 or less, for the currency named
pub struct ExchangeRateNotPositive(pub String);
#[Object]
impl ExchangeRateNotPositive {
    pub async fn description(&self) -> &str {
        "An exchange rate must be more than 0"
    }

    pub async fn currency_id(&self) -> &str {
        &self.0
    }
}

/// A rate dated later than today, for the currency named
pub struct ExchangeRateDateAfterToday(pub String);
#[Object]
impl ExchangeRateDateAfterToday {
    pub async fn description(&self) -> &str {
        "An exchange rate can't be dated later than today"
    }

    pub async fn currency_id(&self) -> &str {
        &self.0
    }
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "&str"))]
pub enum UpdateTenderExchangeRatesErrorInterface {
    RecordNotFound(RecordNotFound),
    RecordBelongsToAnotherStore(RecordBelongsToAnotherStore),
    TenderHasNotReachedResponsesReceived(TenderHasNotReachedResponsesReceived),
    TenderHasNoExchangeRates(TenderHasNoExchangeRates),
    TenderIsFinalised(TenderIsFinalised),
    ExchangeRateNotPositive(ExchangeRateNotPositive),
    ExchangeRateDateAfterToday(ExchangeRateDateAfterToday),
}

#[derive(SimpleObject)]
pub struct UpdateTenderExchangeRatesError {
    pub error: UpdateTenderExchangeRatesErrorInterface,
}

#[derive(Union)]
pub enum UpdateTenderExchangeRatesResponse {
    Error(UpdateTenderExchangeRatesError),
    Response(TenderExchangeRatesNode),
}

pub(super) fn update_tender_exchange_rates(
    ctx: &Context<'_>,
    store_id: &str,
    input: UpdateTenderExchangeRatesInput,
    timezone_offset: Option<i32>,
) -> Result<UpdateTenderExchangeRatesResponse> {
    let service_context = mutate_tender_context(ctx, store_id)?;
    let time_zone = parse_time_zone(timezone_offset)?;
    map_response(
        ctx.service_provider()
            .tender_exchange_rate_service
            .update_tender_exchange_rates(
                &service_context,
                store_id,
                input.to_domain(),
                &time_zone,
            ),
    )
}

fn map_response(
    from: Result<TenderExchangeRates, ServiceError>,
) -> Result<UpdateTenderExchangeRatesResponse> {
    match from {
        Ok(rates) => Ok(UpdateTenderExchangeRatesResponse::Response(
            TenderExchangeRatesNode { rates },
        )),
        Err(error) => Ok(UpdateTenderExchangeRatesResponse::Error(
            UpdateTenderExchangeRatesError {
                error: map_error(error)?,
            },
        )),
    }
}

fn map_error(error: ServiceError) -> Result<UpdateTenderExchangeRatesErrorInterface> {
    use UpdateTenderExchangeRatesErrorInterface as Interface;
    let formatted_error = format!("{error:#?}");

    let structured = match error {
        ServiceError::TenderDoesNotExist => Interface::RecordNotFound(RecordNotFound),
        ServiceError::NotThisStoreTender => {
            Interface::RecordBelongsToAnotherStore(RecordBelongsToAnotherStore)
        }
        ServiceError::TenderHasNotReachedResponsesReceived => {
            Interface::TenderHasNotReachedResponsesReceived(TenderHasNotReachedResponsesReceived)
        }
        ServiceError::TenderHasNoExchangeRates => {
            Interface::TenderHasNoExchangeRates(TenderHasNoExchangeRates)
        }
        ServiceError::TenderIsFinalised => Interface::TenderIsFinalised(TenderIsFinalised),
        ServiceError::RateNotPositive(currency_id) => {
            Interface::ExchangeRateNotPositive(ExchangeRateNotPositive(currency_id))
        }
        ServiceError::RateDateAfterToday(currency_id) => {
            Interface::ExchangeRateDateAfterToday(ExchangeRateDateAfterToday(currency_id))
        }
        // The window lists each of the tender's currencies once, so these can't come from it.
        ServiceError::CurrencyNotOnTender(_) | ServiceError::CurrencyListedTwice(_) => {
            return Err(BadUserInput(formatted_error).extend());
        }
        ServiceError::UpdatedRecordNotFound | ServiceError::DatabaseError(_) => {
            return Err(InternalError(formatted_error).extend());
        }
    };

    Ok(structured)
}
