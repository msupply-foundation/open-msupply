use super::{
    CentralCurrencyCodeInvalid, CentralCurrencyCodeRequired, CentralCurrencyHomeCurrencyInUse,
    CentralCurrencyHomeRateNotOne, CentralCurrencyNoHomeCurrency, CentralCurrencyNode,
    CentralCurrencyRateNotPositive,
};
use crate::validate;
use async_graphql::*;
use chrono::NaiveDate;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{RecordAlreadyExist, UniqueValueKey, UniqueValueViolation},
    standard_graphql_error::StandardGraphqlError,
};
use service::{
    auth::Resource,
    central_records::currency::{InsertCurrency, SaveCurrencyError, insert_currency as insert},
    currency::UpsertCurrencyError,
};

#[derive(InputObject)]
pub struct InsertCentralCurrencyInput {
    pub id: String,
    pub code: String,
    /// Against the home currency, whose own rate is 1.
    pub rate: f64,
    pub is_home_currency: bool,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum InsertCentralCurrencyErrorInterface {
    CurrencyAlreadyExists(RecordAlreadyExist),
    CodeRequired(CentralCurrencyCodeRequired),
    CodeInvalid(CentralCurrencyCodeInvalid),
    RateNotPositive(CentralCurrencyRateNotPositive),
    HomeRateNotOne(CentralCurrencyHomeRateNotOne),
    /// The new currency would take the flag from a home currency records are valued in.
    HomeCurrencyInUse(CentralCurrencyHomeCurrencyInUse),
    /// There's no home currency yet, and this isn't it.
    NoHomeCurrency(CentralCurrencyNoHomeCurrency),
    /// Another active currency has the code.
    DuplicateCode(UniqueValueViolation),
}

#[derive(SimpleObject)]
pub struct InsertCentralCurrencyError {
    pub error: InsertCentralCurrencyErrorInterface,
}

#[derive(Union)]
pub enum InsertCentralCurrencyResponse {
    Error(InsertCentralCurrencyError),
    Response(CentralCurrencyNode),
}

pub fn insert_currency(
    ctx: &Context<'_>,
    store_id: &str,
    input: InsertCentralCurrencyInput,
    today: NaiveDate,
) -> Result<InsertCentralCurrencyResponse> {
    validate(ctx, Resource::MutateCentralReferenceData, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let InsertCentralCurrencyInput {
        id,
        code,
        rate,
        is_home_currency,
    } = input;
    let input = InsertCurrency {
        id,
        code,
        rate,
        is_home_currency,
        today,
    };
    match insert(&service_context, input) {
        Ok(currency) => Ok(InsertCentralCurrencyResponse::Response(
            CentralCurrencyNode { currency },
        )),
        Err(error) => Ok(InsertCentralCurrencyResponse::Error(
            InsertCentralCurrencyError {
                error: map_error(error)?,
            },
        )),
    }
}

fn map_error(error: SaveCurrencyError) -> Result<InsertCentralCurrencyErrorInterface> {
    use InsertCentralCurrencyErrorInterface as Out;
    use StandardGraphqlError::*;
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        SaveCurrencyError::CurrencyAlreadyExists => {
            return Ok(Out::CurrencyAlreadyExists(RecordAlreadyExist));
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
        // A new currency is active, and was never the home currency
        SaveCurrencyError::Rule(UpsertCurrencyError::HomeCurrencyInactive)
        | SaveCurrencyError::Rule(UpsertCurrencyError::HomeCurrencyInUse(_)) => {
            InternalError(formatted_error)
        }
        // An insert never looks for a saved currency
        SaveCurrencyError::CurrencyDoesNotExist => InternalError(formatted_error),
        SaveCurrencyError::DatabaseError(_) => InternalError(formatted_error),
    };

    Err(graphql_error.extend())
}
