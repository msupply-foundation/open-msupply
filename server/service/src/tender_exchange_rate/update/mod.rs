use chrono::{FixedOffset, NaiveDate, Utc};
use repository::{
    ActivityLogType, RepositoryError, TenderExchangeRateRowRepository, TenderRow,
    TenderRowRepository, TransactionError,
};

use crate::{
    activity_log::activity_log_entry,
    service_provider::ServiceContext,
    tender::{
        common::{TenderLookupError, find_store_tender},
        today_in_time_zone,
    },
    tender_evaluation::rerank_after_rate_change,
};

use super::query::{TenderExchangeRates, load_tender_exchange_rates};

mod log;
#[cfg(test)]
mod test;
mod validate;

use log::ExchangeRatesLog;
use validate::validate;

/// The tender's rates as the user has set them: each currency listed takes the rate and date
/// given, and a currency not listed keeps its own.
#[derive(PartialEq, Debug, Clone, Default)]
pub struct UpdateTenderExchangeRatesInput {
    pub tender_id: String,
    pub rates: Vec<TenderExchangeRateChange>,
}

#[derive(PartialEq, Debug, Clone)]
pub struct TenderExchangeRateChange {
    pub currency_id: String,
    pub rate: f64,
    pub rate_date: NaiveDate,
}

#[derive(PartialEq, Debug)]
pub enum UpdateTenderExchangeRatesError {
    TenderDoesNotExist,
    NotThisStoreTender,
    /// Rates are taken when the tender reaches Responses Received.
    TenderHasNotReachedResponsesReceived,
    /// The tender has no rates to change.
    TenderHasNoExchangeRates,
    /// The rates of a finalised tender can't change.
    TenderIsFinalised,
    /// The currency has no rate on the tender.
    CurrencyNotOnTender(String),
    /// The currency is listed more than once.
    CurrencyListedTwice(String),
    /// The currency's rate is 0 or less.
    RateNotPositive(String),
    /// The currency's rate is dated later than today.
    RateDateAfterToday(String),
    UpdatedRecordNotFound,
    DatabaseError(RepositoryError),
}

/// Changes the tender's rates and confirms them, all in one action: if any rate is rejected,
/// none is kept. Confirming records the date and time even when no rate changed
/// (spec/procurement/evaluation/rules.md, "Exchange rates").
pub(super) fn update_tender_exchange_rates(
    ctx: &ServiceContext,
    store_id: &str,
    input: UpdateTenderExchangeRatesInput,
    time_zone: &FixedOffset,
) -> Result<TenderExchangeRates, UpdateTenderExchangeRatesError> {
    ctx.connection
        .transaction_sync(|connection| {
            find_store_tender(connection, store_id, &input.tender_id)?;
            // Read under the tender row's lock, so the status and every column but the
            // confirmation are written back as they are: a first evaluation outcome moving the
            // tender to Evaluation waits for this change, or this one for it. The re-ranking
            // below runs under the same lock.
            let tender_repository = TenderRowRepository::new(connection);
            let tender = tender_repository
                .find_one_by_id_for_update(&input.tender_id)?
                .ok_or(UpdateTenderExchangeRatesError::TenderDoesNotExist)?;
            let rate_repository = TenderExchangeRateRowRepository::new(connection);
            let rates = rate_repository.find_many_by_tender_id(&tender.id)?;
            let changed = validate(&tender, &rates, &input.rates, today_in_time_zone(time_zone))?;

            let log = ExchangeRatesLog::new(connection, &changed)?;
            for (_, new) in &changed {
                rate_repository.upsert_one(new)?;
            }

            let confirmed = TenderRow {
                exchange_rates_confirmed_datetime: Some(Utc::now().naive_utc()),
                ..tender
            };
            tender_repository.upsert_one(&confirmed)?;

            let (changed_from, changed_to) = log.to_json();
            activity_log_entry(
                ctx,
                ActivityLogType::TenderExchangeRatesConfirmed,
                Some(confirmed.id.clone()),
                changed_from,
                changed_to,
            )?;

            rerank_after_rate_change(connection, &confirmed.id)?;

            let tender = tender_repository
                .find_one_by_id(&confirmed.id)?
                .ok_or(UpdateTenderExchangeRatesError::UpdatedRecordNotFound)?;
            Ok(load_tender_exchange_rates(connection, tender)?)
        })
        .map_err(|error: TransactionError<UpdateTenderExchangeRatesError>| error.to_inner_error())
}

impl From<RepositoryError> for UpdateTenderExchangeRatesError {
    fn from(error: RepositoryError) -> Self {
        UpdateTenderExchangeRatesError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for UpdateTenderExchangeRatesError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            TenderLookupError::DoesNotExist => UpdateTenderExchangeRatesError::TenderDoesNotExist,
            TenderLookupError::NotThisStore => UpdateTenderExchangeRatesError::NotThisStoreTender,
            TenderLookupError::DatabaseError(error) => {
                UpdateTenderExchangeRatesError::DatabaseError(error)
            }
        }
    }
}
