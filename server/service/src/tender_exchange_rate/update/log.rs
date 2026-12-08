use std::collections::{BTreeMap, HashMap};

use chrono::NaiveDate;
use repository::{
    CurrencyRowRepository, RepositoryError, StorageConnection, TenderExchangeRateRow,
};
use serde::Serialize;

/// A rate as the "exchange rates confirmed" entry holds it.
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "kebab-case")]
struct RateLog {
    rate: f64,
    rate_date: NaiveDate,
}

/// The "exchange rates confirmed" entry: each rate that changed, by currency code, with its old
/// and new rate and date. When no rate changed it holds none.
pub(super) struct ExchangeRatesLog {
    from: BTreeMap<String, RateLog>,
    to: BTreeMap<String, RateLog>,
}

impl ExchangeRatesLog {
    pub(super) fn new(
        connection: &StorageConnection,
        changed: &[(TenderExchangeRateRow, TenderExchangeRateRow)],
    ) -> Result<Self, RepositoryError> {
        let currency_ids: Vec<String> = changed
            .iter()
            .map(|(old, _)| old.currency_id.clone())
            .collect();
        let codes: HashMap<String, String> = CurrencyRowRepository::new(connection)
            .find_many_by_id(&currency_ids)?
            .into_iter()
            .map(|currency| (currency.id, currency.code))
            .collect();

        let mut log = ExchangeRatesLog {
            from: BTreeMap::new(),
            to: BTreeMap::new(),
        };
        for (old, new) in changed {
            let code = codes
                .get(&old.currency_id)
                .cloned()
                .unwrap_or_else(|| old.currency_id.clone());
            log.from.insert(code.clone(), RateLog::from(old));
            log.to.insert(code, RateLog::from(new));
        }
        Ok(log)
    }

    /// The entry's `changed_from` and `changed_to`, both empty when no rate changed.
    pub(super) fn to_json(&self) -> (Option<String>, Option<String>) {
        if self.to.is_empty() {
            return (None, None);
        }
        (
            serde_json::to_string(&self.from).ok(),
            serde_json::to_string(&self.to).ok(),
        )
    }
}

impl From<&TenderExchangeRateRow> for RateLog {
    fn from(rate: &TenderExchangeRateRow) -> Self {
        RateLog {
            rate: rate.rate,
            rate_date: rate.rate_date,
        }
    }
}
