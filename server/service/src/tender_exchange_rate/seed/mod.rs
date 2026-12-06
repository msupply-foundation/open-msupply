use std::collections::HashSet;

use chrono::Utc;
use repository::{
    CurrencyFilter, CurrencyRepository, CurrencyRow, CurrencyRowRepository, RepositoryError,
    StorageConnection, TenderExchangeRateRow, TenderExchangeRateRowRepository, TenderRowRepository,
};
use util::uuid::uuid;

#[cfg(test)]
mod test;

/// Gives the tender a rate for every active currency other than the home currency, copied from
/// open mSupply's currencies, as it reaches Responses Received. A currency the tender already
/// has a rate for keeps it. Returns the rates added.
pub fn seed_tender_exchange_rates(
    connection: &StorageConnection,
    tender_id: &str,
) -> Result<Vec<TenderExchangeRateRow>, RepositoryError> {
    let currencies = CurrencyRepository::new(connection).query_by_filter(
        CurrencyFilter::new()
            .is_active(true)
            .is_home_currency(false),
    )?;

    let repository = TenderExchangeRateRowRepository::new(connection);
    let existing: HashSet<String> = repository
        .find_many_by_tender_id(tender_id)?
        .into_iter()
        .map(|rate| rate.currency_id)
        .collect();

    let mut added = Vec::new();
    for currency in currencies {
        let currency = currency.currency_row;
        if existing.contains(&currency.id) {
            continue;
        }
        let rate = copy_rate(tender_id, &currency);
        repository.upsert_one(&rate)?;
        added.push(rate);
    }
    Ok(added)
}

/// Gives the tender a rate for the currency of a quote being loaded or changed, copied from open
/// mSupply's, when it has none: active or not, though never for the home currency. The new rate
/// hasn't been checked, so the tender's rates are no longer confirmed. Returns the rate added, if
/// one was.
pub fn add_tender_exchange_rate_for_currency(
    connection: &StorageConnection,
    store_id: &str,
    tender_id: &str,
    currency_id: &str,
) -> Result<Option<TenderExchangeRateRow>, RepositoryError> {
    let currency = CurrencyRowRepository::new(connection)
        .find_one_by_id(currency_id)?
        .ok_or(RepositoryError::NotFound)?;
    if currency.is_home_currency {
        return Ok(None);
    }

    let repository = TenderExchangeRateRowRepository::new(connection);
    let has_rate = repository
        .find_many_by_tender_id(tender_id)?
        .iter()
        .any(|rate| rate.currency_id == currency_id);
    if has_rate {
        return Ok(None);
    }

    let tender_repository = TenderRowRepository::new(connection);
    // Read under the tender row's lock, as every change that writes the whole row back does.
    let tender = tender_repository
        .find_one_by_id_for_update(store_id, tender_id)?
        .ok_or(RepositoryError::NotFound)?;

    let rate = copy_rate(tender_id, &currency);
    repository.upsert_one(&rate)?;

    if tender.exchange_rates_confirmed_datetime.is_some() {
        tender_repository.upsert_one(&repository::TenderRow {
            exchange_rates_confirmed_datetime: None,
            ..tender
        })?;
    }
    Ok(Some(rate))
}

/// A rate for the tender copied from open mSupply's currency. A currency with no date takes the
/// day it was copied.
fn copy_rate(tender_id: &str, currency: &CurrencyRow) -> TenderExchangeRateRow {
    TenderExchangeRateRow {
        id: uuid(),
        tender_id: tender_id.to_string(),
        currency_id: currency.id.clone(),
        rate: currency.rate,
        rate_date: currency
            .date_updated
            .unwrap_or_else(|| Utc::now().date_naive()),
    }
}
