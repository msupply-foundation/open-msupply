use std::collections::HashMap;

use repository::{
    CurrencyRow, CurrencyRowRepository, EqualFilter, RepositoryError, StorageConnection,
    TenderExchangeRateRow, TenderExchangeRateRowRepository, TenderQuoteFilter,
    TenderQuoteRepository, TenderRow,
};

use crate::{
    service_provider::ServiceContext,
    tender::common::{TenderLookupError, find_store_tender},
};

/// A tender's rates, as the Exchange rates window shows them.
#[derive(Debug, PartialEq)]
pub struct TenderExchangeRates {
    /// The tender, with when its rates were last confirmed.
    pub tender: TenderRow,
    /// In currency code order.
    pub rates: Vec<TenderExchangeRateDetail>,
}

/// One of the tender's rates.
#[derive(Debug, PartialEq, Clone)]
pub struct TenderExchangeRateDetail {
    pub rate: TenderExchangeRateRow,
    pub currency: CurrencyRow,
    /// How many of the tender's quotes are in this currency.
    pub quote_count: u32,
}

#[derive(Debug, PartialEq)]
pub enum GetTenderExchangeRatesError {
    TenderDoesNotExist,
    NotThisStoreTender,
    DatabaseError(RepositoryError),
}

pub(super) fn get_tender_exchange_rates(
    ctx: &ServiceContext,
    store_id: &str,
    tender_id: &str,
) -> Result<TenderExchangeRates, GetTenderExchangeRatesError> {
    let tender = find_store_tender(&ctx.connection, store_id, tender_id)?;
    Ok(load_tender_exchange_rates(&ctx.connection, tender)?)
}

/// The tender's rates, each with its currency and its count of the tender's quotes.
pub fn load_tender_exchange_rates(
    connection: &StorageConnection,
    tender: TenderRow,
) -> Result<TenderExchangeRates, RepositoryError> {
    let rows =
        TenderExchangeRateRowRepository::new(connection).find_many_by_tender_id(&tender.id)?;

    let currency_ids: Vec<String> = rows.iter().map(|row| row.currency_id.clone()).collect();
    let mut currencies: HashMap<String, CurrencyRow> = CurrencyRowRepository::new(connection)
        .find_many_by_id(&currency_ids)?
        .into_iter()
        .map(|currency| (currency.id.clone(), currency))
        .collect();

    let mut quote_counts: HashMap<String, u32> = HashMap::new();
    for quote in TenderQuoteRepository::new(connection).query_by_filter(
        TenderQuoteFilter::new().tender_id(EqualFilter::equal_to(tender.id.clone())),
    )? {
        *quote_counts.entry(quote.currency_id).or_default() += 1;
    }

    let mut rates = rows
        .into_iter()
        .map(|rate| {
            // The rate's currency is a foreign key, so it is always there.
            let currency = currencies
                .remove(&rate.currency_id)
                .ok_or(RepositoryError::NotFound)?;
            Ok(TenderExchangeRateDetail {
                quote_count: quote_counts.get(&rate.currency_id).copied().unwrap_or(0),
                rate,
                currency,
            })
        })
        .collect::<Result<Vec<_>, RepositoryError>>()?;
    rates.sort_by(|a, b| a.currency.code.cmp(&b.currency.code));

    Ok(TenderExchangeRates { tender, rates })
}

impl From<RepositoryError> for GetTenderExchangeRatesError {
    fn from(error: RepositoryError) -> Self {
        GetTenderExchangeRatesError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for GetTenderExchangeRatesError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            TenderLookupError::DoesNotExist => GetTenderExchangeRatesError::TenderDoesNotExist,
            TenderLookupError::NotThisStore => GetTenderExchangeRatesError::NotThisStoreTender,
            TenderLookupError::DatabaseError(error) => {
                GetTenderExchangeRatesError::DatabaseError(error)
            }
        }
    }
}
