use chrono::{NaiveDate, Utc};
use repository::{
    CurrencyRow, CurrencyRowRepository, StorageConnection, TenderExchangeRateRowRepository,
    TenderRowRepository, TenderStatus,
    mock::{MockDataInserts, currency_a, currency_b, mock_store_a},
    test_db::setup_all,
};

use crate::{
    tender::test_util::tender_at_status,
    tender_exchange_rate::{
        add_tender_exchange_rate_for_currency, seed_tender_exchange_rates,
        test_util::{inactive_aud, nzd, seed_currencies},
    },
};

fn rates_by_currency(
    connection: &StorageConnection,
    tender_id: &str,
) -> Vec<(String, f64, NaiveDate)> {
    let mut rates: Vec<_> = TenderExchangeRateRowRepository::new(connection)
        .find_many_by_tender_id(tender_id)
        .unwrap()
        .into_iter()
        .map(|rate| (rate.currency_id, rate.rate, rate.rate_date))
        .collect();
    rates.sort_by(|a, b| a.0.cmp(&b.0));
    rates
}

#[actix_rt::test]
async fn seeding_copies_each_active_foreign_currency() {
    let (_, connection, _, _) = setup_all(
        "seeding_copies_each_active_foreign_currency",
        MockDataInserts::all(),
    )
    .await;
    seed_currencies(&connection);
    TenderRowRepository::new(&connection)
        .upsert_one(&tender_at_status(
            "tender",
            1,
            TenderStatus::ResponsesReceived,
        ))
        .unwrap();

    let today = Utc::now().date_naive();
    let added = seed_tender_exchange_rates(&connection, "tender").unwrap();
    assert_eq!(added.len(), 2);

    // Every active currency other than the home one, with open mSupply's rate and date, and the
    // day of copying when open mSupply's has no date. None for the home currency (currency A) or
    // for the inactive AUD.
    assert_eq!(
        rates_by_currency(&connection, "tender"),
        vec![
            (currency_b().id, 0.9, today),
            (nzd().id, 0.6, NaiveDate::from_ymd_opt(2026, 3, 15).unwrap()),
        ]
    );
    assert!(
        rates_by_currency(&connection, "tender")
            .iter()
            .all(|(currency_id, _, _)| *currency_id != currency_a().id)
    );
}

#[actix_rt::test]
async fn adding_a_quote_currency() {
    let (_, connection, _, _) = setup_all("adding_a_quote_currency", MockDataInserts::all()).await;
    seed_currencies(&connection);
    let tender_repository = TenderRowRepository::new(&connection);
    let confirmed_at = Utc::now().naive_utc();
    tender_repository
        .upsert_one(&repository::TenderRow {
            exchange_rates_confirmed_datetime: Some(confirmed_at),
            ..tender_at_status("tender", 1, TenderStatus::Evaluation)
        })
        .unwrap();
    seed_tender_exchange_rates(&connection, "tender").unwrap();

    // A currency the tender has a rate for adds nothing, and leaves the rates confirmed.
    assert_eq!(
        add_tender_exchange_rate_for_currency(&connection, &mock_store_a().id, "tender", &nzd().id)
            .unwrap(),
        None
    );
    // The home currency never has a rate.
    assert_eq!(
        add_tender_exchange_rate_for_currency(
            &connection,
            &mock_store_a().id,
            "tender",
            &currency_a().id
        )
        .unwrap(),
        None
    );
    let tender = tender_repository
        .find_one_by_id_any_store("tender")
        .unwrap()
        .unwrap();
    assert!(tender.exchange_rates_confirmed_datetime.is_some());

    // A currency that isn't active is added, with open mSupply's rate and date, and the rates
    // are no longer confirmed.
    let added = add_tender_exchange_rate_for_currency(
        &connection,
        &mock_store_a().id,
        "tender",
        &inactive_aud().id,
    )
    .unwrap()
    .unwrap();
    assert_eq!(
        (added.rate, added.rate_date),
        (0.65, NaiveDate::from_ymd_opt(2026, 2, 1).unwrap())
    );
    let tender = tender_repository
        .find_one_by_id_any_store("tender")
        .unwrap()
        .unwrap();
    assert_eq!(tender.exchange_rates_confirmed_datetime, None);
    assert_eq!(rates_by_currency(&connection, "tender").len(), 3);

    // On a tender with no rates yet (the load that moves it to Responses Received), the quote's
    // currency is added too.
    tender_repository
        .upsert_one(&tender_at_status("new", 2, TenderStatus::Advertised))
        .unwrap();
    add_tender_exchange_rate_for_currency(
        &connection,
        &mock_store_a().id,
        "new",
        &inactive_aud().id,
    )
    .unwrap()
    .unwrap();
    seed_tender_exchange_rates(&connection, "new").unwrap();
    assert_eq!(
        rates_by_currency(&connection, "new")
            .into_iter()
            .map(|(currency_id, _, _)| currency_id)
            .collect::<Vec<_>>(),
        vec![inactive_aud().id, currency_b().id, nzd().id]
    );
}

#[actix_rt::test]
async fn later_currency_changes_leave_the_tender_alone() {
    let (_, connection, _, _) = setup_all(
        "later_currency_changes_leave_the_tender_alone",
        MockDataInserts::all(),
    )
    .await;
    seed_currencies(&connection);
    TenderRowRepository::new(&connection)
        .upsert_one(&tender_at_status(
            "tender",
            1,
            TenderStatus::ResponsesReceived,
        ))
        .unwrap();
    seed_tender_exchange_rates(&connection, "tender").unwrap();
    let before = rates_by_currency(&connection, "tender");

    // covers: OMS-REG-PRCM-EVL-01.10
    // open mSupply's NZD rate changes, as sync from legacy mSupply changes it, and AUD becomes
    // active: the tender's rates are as they were.
    let repository = CurrencyRowRepository::new(&connection);
    repository
        .upsert_one(&CurrencyRow {
            rate: 0.75,
            date_updated: NaiveDate::from_ymd_opt(2026, 4, 1),
            ..nzd()
        })
        .unwrap();
    repository
        .upsert_one(&CurrencyRow {
            is_active: true,
            ..inactive_aud()
        })
        .unwrap();
    assert_eq!(rates_by_currency(&connection, "tender"), before);
    // Nor does a later quote in NZD refresh it.
    add_tender_exchange_rate_for_currency(&connection, &mock_store_a().id, "tender", &nzd().id)
        .unwrap();
    assert_eq!(rates_by_currency(&connection, "tender"), before);
    assert!(
        before
            .iter()
            .any(|(currency_id, rate, _)| *currency_id == nzd().id && *rate == 0.6)
    );
}
