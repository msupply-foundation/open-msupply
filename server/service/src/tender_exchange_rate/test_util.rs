//! Test data for exchange rate tests.

use chrono::NaiveDate;
use repository::{CurrencyRow, CurrencyRowRepository, StorageConnection};

/// Open mSupply's currencies besides the mock ones: currency B (EUR, no date) is active, and so is
/// NZD, with a date; AUD isn't active.
pub(crate) fn seed_currencies(connection: &StorageConnection) {
    let repository = CurrencyRowRepository::new(connection);
    repository.upsert_one(&nzd()).unwrap();
    repository.upsert_one(&inactive_aud()).unwrap();
}

pub(crate) fn nzd() -> CurrencyRow {
    CurrencyRow {
        id: "currency_nzd".to_string(),
        code: "NZD".to_string(),
        rate: 0.6,
        is_home_currency: false,
        date_updated: NaiveDate::from_ymd_opt(2026, 3, 15),
        is_active: true,
    }
}

pub(crate) fn inactive_aud() -> CurrencyRow {
    CurrencyRow {
        id: "currency_aud".to_string(),
        code: "AUD".to_string(),
        rate: 0.65,
        is_home_currency: false,
        date_updated: NaiveDate::from_ymd_opt(2026, 2, 1),
        is_active: false,
    }
}
