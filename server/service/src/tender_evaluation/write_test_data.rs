//! A tender ready to be judged, for the evaluation write tests.

use chrono::{Duration, NaiveDate, NaiveDateTime, SubsecRound, Utc};
use repository::{
    StorageConnection, TenderExchangeRateRowRepository, TenderLineRow, TenderLineRowRepository,
    TenderQuoteRow, TenderQuoteRowRepository, TenderRow, TenderRowRepository, TenderSourcingType,
    TenderStatus, TenderSupplierAddedBy, TenderSupplierRowRepository,
    mock::{currency_b, mock_item_a, mock_item_b, mock_name_a, mock_name_b, mock_name_c},
};

use crate::{
    service_provider::{ServiceContext, ServiceProvider},
    tender::test_util::{
        LineQuantity, tender_at_status, tender_exchange_rate_row, tender_line_row,
        tender_quote_row, tender_supplier_row,
    },
};

/// Line 1 (item A) holds the four quotes; line 2 (item B) has none.
pub(crate) const LINE_1: &str = "line_1";
pub(crate) const LINE_2: &str = "line_2";
/// The parts are named as [`part_id`] gives them. name_a's two quotes, then name_b's and name_c's, all on line 1 and not evaluated.
pub(crate) const QUOTES: [&str; 4] = ["quote_a1", "quote_a2", "quote_b", "quote_c"];

// Whole seconds: Postgres keeps a timestamp to the microsecond, so a deadline read back
// wouldn't equal one with nanoseconds.
pub(crate) fn a_minute_ago() -> NaiveDateTime {
    Utc::now().naive_utc().trunc_subsecs(0) - Duration::minutes(1)
}

pub(crate) fn in_an_hour() -> NaiveDateTime {
    Utc::now().naive_utc().trunc_subsecs(0) + Duration::hours(1)
}

/// A competitive tender at `status` whose response deadline is `response_deadline`, with
/// three invited suppliers (name_a, name_b, name_c) and two confirmed lines: line 1 for item A
/// with [`QUOTES`], line 2 for item B with none.
pub(crate) fn seed_judged_tender(
    connection: &StorageConnection,
    id: &str,
    status: TenderStatus,
    sourcing_type: TenderSourcingType,
    response_deadline: NaiveDateTime,
) -> TenderRow {
    let tender = TenderRow {
        sourcing_type,
        response_deadline_datetime: Some(response_deadline),
        ..tender_at_status(id, 1, status)
    };
    TenderRowRepository::new(connection)
        .upsert_one(&tender)
        .unwrap();
    let part = |name: &str| part_id(id, name);
    for (supplier, name_id) in [
        ("supplier_a", mock_name_a().id),
        ("supplier_b", mock_name_b().id),
        ("supplier_c", mock_name_c().id),
    ] {
        TenderSupplierRowRepository::new(connection)
            .upsert_one(&tender_supplier_row(
                &part(supplier),
                id,
                &name_id,
                TenderSupplierAddedBy::User,
                None,
            ))
            .unwrap();
    }
    for (line_id, number, item) in [(LINE_1, 1, mock_item_a()), (LINE_2, 2, mock_item_b())] {
        TenderLineRowRepository::new(connection)
            .upsert_one(&repository::TenderLineRow {
                // Copied onto the line when the tender was confirmed.
                item_name: Some(format!("{} (confirmed)", item.name)),
                ..tender_line_row(
                    &part(line_id),
                    id,
                    number,
                    &item.id,
                    LineQuantity::Packs {
                        pack_size: 20.0,
                        number_of_packs: 10,
                    },
                )
            })
            .unwrap();
    }
    for (quote, supplier) in
        QUOTES
            .iter()
            .zip(["supplier_a", "supplier_a", "supplier_b", "supplier_c"])
    {
        TenderQuoteRowRepository::new(connection)
            .upsert_one(&TenderQuoteRow {
                manufacturer: format!("Manufacturer {quote}"),
                ..tender_quote_row(&part(quote), &part(supplier), &part(LINE_1))
            })
            .unwrap();
    }
    tender
}

/// The id a part of the tender is seeded with, so two tenders in one database don't clash.
pub(crate) fn part_id(tender_id: &str, name: &str) -> String {
    format!("{tender_id}_{name}")
}

pub(crate) fn quote_row(connection: &StorageConnection, id: &str) -> TenderQuoteRow {
    TenderQuoteRowRepository::new(connection)
        .find_one_by_id_any_store(id)
        .unwrap()
        .unwrap()
}

pub(crate) fn tender(connection: &StorageConnection, id: &str) -> TenderRow {
    TenderRowRepository::new(connection)
        .find_one_by_id_any_store(id)
        .unwrap()
        .unwrap()
}

pub(crate) fn store_a_context(service_provider: &ServiceProvider) -> ServiceContext {
    use repository::mock::{mock_store_a, mock_user_account_a};
    service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap()
}

/// The tender's rate for EUR (currency B) in [`seed_priced_tender`], and its date.
pub(crate) const PRICED_EUR_RATE: f64 = 2.0;
pub(crate) fn priced_eur_rate_date() -> NaiveDate {
    NaiveDate::from_ymd_opt(2026, 1, 1).unwrap()
}

/// [`seed_judged_tender`] with prices that order its quotes by cost: quote_b in EUR at 1 per
/// pack of 20, at the tender's rate of [`PRICED_EUR_RATE`] a unit cost of 0.1; the other three in
/// the home currency at 4 per pack of 20, a unit cost of 0.2. So by cost: quote_b, then the
/// three at 0.2 by supplier name (name_a's two by manufacturer, quote_a1's first, then name_c's).
pub(crate) fn seed_priced_tender(
    connection: &StorageConnection,
    id: &str,
    status: TenderStatus,
    sourcing_type: TenderSourcingType,
    response_deadline: NaiveDateTime,
) -> TenderRow {
    let tender = seed_judged_tender(connection, id, status, sourcing_type, response_deadline);
    TenderExchangeRateRowRepository::new(connection)
        .upsert_one(&tender_exchange_rate_row(
            &part_id(id, "eur_rate"),
            id,
            &currency_b().id,
            PRICED_EUR_RATE,
            priced_eur_rate_date(),
        ))
        .unwrap();
    for quote in QUOTES {
        let row = quote_row(connection, &part_id(id, quote));
        let priced = if quote == "quote_b" {
            TenderQuoteRow {
                price_per_pack: 1.0,
                currency_id: currency_b().id,
                ..row
            }
        } else {
            TenderQuoteRow {
                price_per_pack: 4.0,
                ..row
            }
        };
        TenderQuoteRowRepository::new(connection)
            .upsert_one(&priced)
            .unwrap();
    }
    tender
}

/// Each of [`QUOTES`]' ranks, in that order.
pub(crate) fn ranks(connection: &StorageConnection, tender_id: &str) -> [Option<i32>; 4] {
    QUOTES.map(|quote| quote_row(connection, &part_id(tender_id, quote)).rank)
}

pub(crate) fn line_row(connection: &StorageConnection, id: &str) -> TenderLineRow {
    TenderLineRowRepository::new(connection)
        .find_one_by_id_any_store(id)
        .unwrap()
        .unwrap()
}
