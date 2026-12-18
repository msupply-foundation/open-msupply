use super::{
    CentralCurrencyCodeInvalid, CentralCurrencyCodeRequired, CentralCurrencyHomeCurrencyInUse,
    CentralCurrencyHomeCurrencyInactive, CentralCurrencyHomeRateNotOne,
    CentralCurrencyNoHomeCurrency, CentralCurrencyNode, CentralCurrencyRateNotPositive,
};
use crate::validate;
use async_graphql::*;
use chrono::NaiveDate;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{RecordNotFound, UniqueValueKey, UniqueValueViolation},
    standard_graphql_error::StandardGraphqlError,
};
use service::{
    auth::Resource,
    central_records::currency::{SaveCurrencyError, UpdateCurrency, update_currency as update},
    currency::UpsertCurrencyError,
};

/// A field left out keeps its saved value.
#[derive(InputObject)]
pub struct UpdateCentralCurrencyInput {
    pub id: String,
    pub code: Option<String>,
    pub rate: Option<f64>,
    /// Set, it takes the flag from the currency that had it. Cleared, it's refused: another
    /// currency is made the home currency instead.
    pub is_home_currency: Option<bool>,
    /// A currency is never deleted, as invoices and orders are valued in it: it's made inactive.
    pub is_active: Option<bool>,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum UpdateCentralCurrencyErrorInterface {
    CurrencyDoesNotExist(RecordNotFound),
    CodeRequired(CentralCurrencyCodeRequired),
    CodeInvalid(CentralCurrencyCodeInvalid),
    RateNotPositive(CentralCurrencyRateNotPositive),
    HomeRateNotOne(CentralCurrencyHomeRateNotOne),
    HomeCurrencyInactive(CentralCurrencyHomeCurrencyInactive),
    /// This currency, or the one it would take the flag from, is the home currency and records
    /// are valued in it.
    HomeCurrencyInUse(CentralCurrencyHomeCurrencyInUse),
    /// The save would leave no home currency.
    NoHomeCurrency(CentralCurrencyNoHomeCurrency),
    /// Another active currency has the code.
    DuplicateCode(UniqueValueViolation),
}

#[derive(SimpleObject)]
pub struct UpdateCentralCurrencyError {
    pub error: UpdateCentralCurrencyErrorInterface,
}

#[derive(Union)]
pub enum UpdateCentralCurrencyResponse {
    Error(UpdateCentralCurrencyError),
    Response(CentralCurrencyNode),
}

pub fn update_currency(
    ctx: &Context<'_>,
    store_id: &str,
    input: UpdateCentralCurrencyInput,
    today: NaiveDate,
) -> Result<UpdateCentralCurrencyResponse> {
    validate(ctx, Resource::MutateCentralReferenceData, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let UpdateCentralCurrencyInput {
        id,
        code,
        rate,
        is_home_currency,
        is_active,
    } = input;
    let input = UpdateCurrency {
        id: id.clone(),
        code,
        rate,
        is_home_currency,
        is_active,
        today,
    };
    match update(&service_context, input) {
        Ok(currency) => Ok(UpdateCentralCurrencyResponse::Response(
            CentralCurrencyNode { currency },
        )),
        Err(error) => Ok(UpdateCentralCurrencyResponse::Error(
            UpdateCentralCurrencyError {
                error: map_error(error, id)?,
            },
        )),
    }
}

fn map_error(
    error: SaveCurrencyError,
    currency_id: String,
) -> Result<UpdateCentralCurrencyErrorInterface> {
    use StandardGraphqlError::*;
    use UpdateCentralCurrencyErrorInterface as Out;
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        SaveCurrencyError::CurrencyDoesNotExist => {
            return Ok(Out::CurrencyDoesNotExist(RecordNotFound));
        }
        SaveCurrencyError::Rule(UpsertCurrencyError::CodeRequired) => {
            return Ok(Out::CodeRequired(CentralCurrencyCodeRequired));
        }
        SaveCurrencyError::Rule(UpsertCurrencyError::CodeInvalid) => {
            return Ok(Out::CodeInvalid(CentralCurrencyCodeInvalid));
        }
        SaveCurrencyError::Rule(UpsertCurrencyError::RateNotPositive) => {
            return Ok(Out::RateNotPositive(CentralCurrencyRateNotPositive));
        }
        SaveCurrencyError::Rule(UpsertCurrencyError::HomeRateNotOne) => {
            return Ok(Out::HomeRateNotOne(CentralCurrencyHomeRateNotOne));
        }
        SaveCurrencyError::Rule(UpsertCurrencyError::HomeCurrencyInactive) => {
            return Ok(Out::HomeCurrencyInactive(
                CentralCurrencyHomeCurrencyInactive,
            ));
        }
        SaveCurrencyError::Rule(UpsertCurrencyError::HomeCurrencyInUse(_)) => {
            return Ok(Out::HomeCurrencyInUse(CentralCurrencyHomeCurrencyInUse {
                home_currency_id: currency_id,
            }));
        }
        SaveCurrencyError::Rule(UpsertCurrencyError::DuplicateCode { .. }) => {
            return Ok(Out::DuplicateCode(UniqueValueViolation(
                UniqueValueKey::Code,
            )));
        }
        SaveCurrencyError::HomeCurrencyCannotMove { home_id, .. } => {
            return Ok(Out::HomeCurrencyInUse(CentralCurrencyHomeCurrencyInUse {
                home_currency_id: home_id,
            }));
        }
        SaveCurrencyError::NoHomeCurrency => {
            return Ok(Out::NoHomeCurrency(CentralCurrencyNoHomeCurrency));
        }
        // An update never adds a currency
        SaveCurrencyError::CurrencyAlreadyExists => InternalError(formatted_error),
        SaveCurrencyError::DatabaseError(_) => InternalError(formatted_error),
    };

    Err(graphql_error.extend())
}
