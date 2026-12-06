use std::collections::{HashMap, HashSet};

use chrono::NaiveDate;
use repository::{TenderExchangeRateRow, TenderRow, TenderStatus};

use super::{TenderExchangeRateChange, UpdateTenderExchangeRatesError as Error};

/// Checks the change can be made, and returns each rate it changes, before and after. A rate
/// given with the rate and date it already has isn't a change, and a date it already has isn't
/// held to today.
pub(super) fn validate(
    tender: &TenderRow,
    rates: &[TenderExchangeRateRow],
    changes: &[TenderExchangeRateChange],
    today: NaiveDate,
) -> Result<Vec<(TenderExchangeRateRow, TenderExchangeRateRow)>, Error> {
    match tender.status {
        TenderStatus::Finalised => return Err(Error::TenderIsFinalised),
        TenderStatus::Planning | TenderStatus::Confirmed | TenderStatus::Advertised => {
            return Err(Error::TenderHasNotReachedResponsesReceived);
        }
        TenderStatus::ResponsesReceived
        | TenderStatus::Evaluation
        | TenderStatus::NegotiationAndAward => {}
    }
    if rates.is_empty() {
        return Err(Error::TenderHasNoExchangeRates);
    }

    let by_currency: HashMap<&str, &TenderExchangeRateRow> = rates
        .iter()
        .map(|rate| (rate.currency_id.as_str(), rate))
        .collect();
    let mut seen = HashSet::new();
    let mut changed = Vec::new();
    for change in changes {
        let currency_id = &change.currency_id;
        let current = by_currency
            .get(currency_id.as_str())
            .ok_or_else(|| Error::CurrencyNotOnTender(currency_id.clone()))?;
        if !seen.insert(currency_id.as_str()) {
            return Err(Error::CurrencyListedTwice(currency_id.clone()));
        }
        if change.rate.is_nan() || change.rate <= 0.0 {
            return Err(Error::RateNotPositive(currency_id.clone()));
        }
        // A date the rate already has isn't checked: it may be ahead of the caller's today, when
        // the seed dated it by the UTC day or a user further east saved theirs.
        if change.rate_date != current.rate_date && change.rate_date > today {
            return Err(Error::RateDateAfterToday(currency_id.clone()));
        }
        if change.rate != current.rate || change.rate_date != current.rate_date {
            changed.push((
                (*current).clone(),
                TenderExchangeRateRow {
                    rate: change.rate,
                    rate_date: change.rate_date,
                    ..(*current).clone()
                },
            ));
        }
    }
    Ok(changed)
}
