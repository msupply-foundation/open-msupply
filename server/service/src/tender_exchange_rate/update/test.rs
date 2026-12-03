use chrono::{Duration, FixedOffset, NaiveDate, Utc};
use repository::{
    ActivityLogType, RepositoryError, StorageConnection, TenderExchangeRateRow,
    TenderExchangeRateRowRepository, TenderFinaliseReason, TenderLineRowRepository,
    TenderQuoteEvaluationOutcome, TenderQuoteRowRepository, TenderRowRepository, TenderStatus,
    TenderSupplierAddedBy, TenderSupplierRowRepository,
    mock::{
        MockDataInserts, currency_b, mock_item_a, mock_name_a, mock_store_a, mock_store_b,
        mock_user_account_a,
    },
    test_db::setup_all,
};
use serde_json::{Value, json};

use crate::{
    service_provider::{ServiceContext, ServiceProvider},
    tender::{
        FinaliseTenderInput,
        test_util::{
            LineQuantity, tender_at_status, tender_exchange_rate_row, tender_line_row, tender_logs,
            tender_quote_row, tender_supplier_row,
        },
        today_in_time_zone,
    },
    tender_evaluation::{EvaluateTenderQuoteInput, evaluate_quote::evaluate_tender_quote},
    tender_exchange_rate::{
        TenderExchangeRateChange, TenderExchangeRates, UpdateTenderExchangeRatesError as Error,
        UpdateTenderExchangeRatesInput,
        test_util::{nzd, seed_currencies},
    },
};

const EUR_DATE: (i32, u32, u32) = (2026, 1, 1);
const NZD_DATE: (i32, u32, u32) = (2026, 3, 15);

fn date((year, month, day): (i32, u32, u32)) -> NaiveDate {
    NaiveDate::from_ymd_opt(year, month, day).unwrap()
}

fn utc() -> FixedOffset {
    FixedOffset::east_opt(0).unwrap()
}

/// A tender at `status` with an EUR rate of 0.9 and an NZD rate of 0.6.
fn tender_with_rates(connection: &StorageConnection, id: &str, number: i64, status: TenderStatus) {
    TenderRowRepository::new(connection)
        .upsert_one(&tender_at_status(id, number, status))
        .unwrap();
    let repository = TenderExchangeRateRowRepository::new(connection);
    repository
        .upsert_one(&tender_exchange_rate_row(
            &format!("{id}_eur"),
            id,
            &currency_b().id,
            0.9,
            date(EUR_DATE),
        ))
        .unwrap();
    repository
        .upsert_one(&tender_exchange_rate_row(
            &format!("{id}_nzd"),
            id,
            &nzd().id,
            0.6,
            date(NZD_DATE),
        ))
        .unwrap();
}

fn change(currency_id: &str, rate: f64, rate_date: NaiveDate) -> TenderExchangeRateChange {
    TenderExchangeRateChange {
        currency_id: currency_id.to_string(),
        rate,
        rate_date,
    }
}

fn input(tender_id: &str, rates: Vec<TenderExchangeRateChange>) -> UpdateTenderExchangeRatesInput {
    UpdateTenderExchangeRatesInput {
        tender_id: tender_id.to_string(),
        rates,
    }
}

fn stored_rates(connection: &StorageConnection, tender_id: &str) -> Vec<(String, f64, NaiveDate)> {
    let mut rates: Vec<_> = TenderExchangeRateRowRepository::new(connection)
        .find_many_by_tender_id(tender_id)
        .unwrap()
        .into_iter()
        .map(
            |TenderExchangeRateRow {
                 currency_id,
                 rate,
                 rate_date,
                 ..
             }| (currency_id, rate, rate_date),
        )
        .collect();
    rates.sort_by(|a, b| a.0.cmp(&b.0));
    rates
}

struct Setup {
    connection: StorageConnection,
    service_provider: ServiceProvider,
    context: ServiceContext,
}

async fn setup(db_name: &str) -> Setup {
    let (_, connection, connection_manager, _) = setup_all(db_name, MockDataInserts::all()).await;
    seed_currencies(&connection);
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    Setup {
        connection,
        service_provider,
        context,
    }
}

impl Setup {
    fn update(&self, input: UpdateTenderExchangeRatesInput) -> Result<TenderExchangeRates, Error> {
        self.update_in(input, &utc())
    }

    fn update_in(
        &self,
        input: UpdateTenderExchangeRatesInput,
        time_zone: &FixedOffset,
    ) -> Result<TenderExchangeRates, Error> {
        self.service_provider
            .tender_exchange_rate_service
            .update_tender_exchange_rates(&self.context, &mock_store_a().id, input, time_zone)
    }
}

#[actix_rt::test]
async fn changing_and_confirming_rates() {
    let setup = setup("changing_and_confirming_tender_rates").await;
    let connection = &setup.connection;
    tender_with_rates(connection, "tender", 1, TenderStatus::Evaluation);
    let today = Utc::now().date_naive();

    // covers: OMS-REG-PRCM-EVL-01.5
    // covers: OMS-REG-PRCM-EVL-01.8
    // Both rates in one action: the EUR rate and date change, NZD is given unchanged.
    let before = Utc::now().naive_utc();
    let result = setup
        .update(input(
            "tender",
            vec![
                change(&currency_b().id, 1.1, today),
                change(&nzd().id, 0.6, date(NZD_DATE)),
            ],
        ))
        .unwrap();
    assert_eq!(
        stored_rates(connection, "tender"),
        vec![
            (currency_b().id, 1.1, today),
            (nzd().id, 0.6, date(NZD_DATE)),
        ]
    );
    let confirmed = result.tender.exchange_rates_confirmed_datetime.unwrap();
    assert!(confirmed >= before);
    assert_eq!(
        TenderRowRepository::new(connection)
            .find_one_by_id_any_store("tender")
            .unwrap()
            .unwrap()
            .exchange_rates_confirmed_datetime,
        Some(confirmed)
    );
    // The result is the tender's rates as they are now, in currency code order.
    assert_eq!(
        result
            .rates
            .iter()
            .map(|detail| (detail.currency.code.as_str(), detail.rate.rate))
            .collect::<Vec<_>>(),
        vec![("EUR", 1.1), ("NZD", 0.6)]
    );

    // covers: OMS-REG-PRCM-EVL-01.14
    // The entry holds only the rate that changed, by currency code, with its old and new rate
    // and date, and records who confirmed them.
    let logs = tender_logs(
        connection,
        "tender",
        ActivityLogType::TenderExchangeRatesConfirmed,
    );
    assert_eq!(logs.len(), 1);
    assert_eq!(logs[0].user_id, Some(mock_user_account_a().id));
    let from: Value = serde_json::from_str(logs[0].changed_from.as_deref().unwrap()).unwrap();
    let to: Value = serde_json::from_str(logs[0].changed_to.as_deref().unwrap()).unwrap();
    assert_eq!(
        from,
        json!({ "EUR": { "rate": 0.9, "rate-date": "2026-01-01" } })
    );
    assert_eq!(
        to,
        json!({ "EUR": { "rate": 1.1, "rate-date": today.to_string() } })
    );

    // covers: OMS-REG-PRCM-EVL-01.9
    // Confirming again with nothing changed records the new confirmation, and an entry holding
    // no rates.
    // The tender's rates last confirmed a week ago, as when a check is due again.
    let a_week_ago = confirmed - Duration::days(7);
    let tender_repository = TenderRowRepository::new(connection);
    let tender = tender_repository
        .find_one_by_id_any_store("tender")
        .unwrap()
        .unwrap();
    tender_repository
        .upsert_one(&repository::TenderRow {
            exchange_rates_confirmed_datetime: Some(a_week_ago),
            ..tender
        })
        .unwrap();
    let before = Utc::now().naive_utc();
    let result = setup.update(input("tender", vec![])).unwrap();
    assert!(result.tender.exchange_rates_confirmed_datetime.unwrap() >= before);
    let logs = tender_logs(
        connection,
        "tender",
        ActivityLogType::TenderExchangeRatesConfirmed,
    );
    assert_eq!(logs.len(), 2);
    assert_eq!(
        (logs[1].changed_from.clone(), logs[1].changed_to.clone()),
        (None, None)
    );
    assert_eq!(
        stored_rates(connection, "tender"),
        vec![
            (currency_b().id, 1.1, today),
            (nzd().id, 0.6, date(NZD_DATE)),
        ]
    );
}

#[actix_rt::test]
async fn rejected_rates_keep_nothing() {
    let setup = setup("rejected_tender_rates_keep_nothing").await;
    let connection = &setup.connection;
    tender_with_rates(connection, "tender", 1, TenderStatus::ResponsesReceived);
    let original = stored_rates(connection, "tender");
    let today = Utc::now().date_naive();

    let assert_unchanged = || {
        assert_eq!(stored_rates(connection, "tender"), original);
        let tender = TenderRowRepository::new(connection)
            .find_one_by_id_any_store("tender")
            .unwrap()
            .unwrap();
        assert_eq!(tender.exchange_rates_confirmed_datetime, None);
        assert!(
            tender_logs(
                connection,
                "tender",
                ActivityLogType::TenderExchangeRatesConfirmed
            )
            .is_empty()
        );
    };

    // covers: OMS-REG-PRCM-EVL-01.6
    for rate in [0.0, -0.5] {
        assert_eq!(
            setup.update(input("tender", vec![change(&nzd().id, rate, today)])),
            Err(Error::RateNotPositive(nzd().id)),
            "{rate}"
        );
    }
    assert_unchanged();

    // covers: OMS-REG-PRCM-EVL-01.7
    assert_eq!(
        setup.update(input(
            "tender",
            vec![change(&nzd().id, 0.7, today + Duration::days(1))]
        )),
        Err(Error::RateDateAfterToday(nzd().id))
    );
    assert_unchanged();

    // covers: OMS-REG-PRCM-EVL-01.18
    // A good EUR rate listed before a bad NZD one: neither is kept.
    assert_eq!(
        setup.update(input(
            "tender",
            vec![
                change(&currency_b().id, 1.2, today),
                change(&nzd().id, 0.0, today),
            ]
        )),
        Err(Error::RateNotPositive(nzd().id))
    );
    assert_eq!(
        setup.update(input(
            "tender",
            vec![
                change(&currency_b().id, 1.2, today),
                change(&nzd().id, 0.7, today + Duration::days(7)),
            ]
        )),
        Err(Error::RateDateAfterToday(nzd().id))
    );
    assert_unchanged();

    // A currency the tender has no rate for, or one listed twice, isn't a change it can make.
    assert_eq!(
        setup.update(input("tender", vec![change("currency_aud", 0.7, today)])),
        Err(Error::CurrencyNotOnTender("currency_aud".to_string()))
    );
    assert_eq!(
        setup.update(input(
            "tender",
            vec![change(&nzd().id, 0.7, today), change(&nzd().id, 0.8, today),]
        )),
        Err(Error::CurrencyListedTwice(nzd().id))
    );
    assert_unchanged();

    // Today itself is allowed, counted in the user's time zone.
    let far_east = FixedOffset::east_opt(14 * 3600).unwrap();
    let their_today = today_in_time_zone(&far_east);
    setup
        .update_in(
            input("tender", vec![change(&nzd().id, 0.7, their_today)]),
            &far_east,
        )
        .unwrap();
    assert_eq!(
        stored_rates(connection, "tender")[1],
        (nzd().id, 0.7, their_today)
    );
}

#[actix_rt::test]
async fn a_stored_date_ahead_of_today_is_not_rechecked() {
    let setup = setup("a_stored_tender_rate_date_ahead_of_today").await;
    let connection = &setup.connection;
    tender_with_rates(connection, "tender", 1, TenderStatus::ResponsesReceived);
    let today = Utc::now().date_naive();

    // A stored date ahead of the caller's today (seeded by the UTC day, or saved by a user
    // further east) isn't rejected when the rate is given with that date again.
    let tomorrow = today + Duration::days(1);
    let repository = TenderExchangeRateRowRepository::new(connection);
    let stored = repository
        .find_many_by_tender_id("tender")
        .unwrap()
        .into_iter()
        .find(|rate| rate.currency_id == nzd().id)
        .unwrap();
    repository
        .upsert_one(&TenderExchangeRateRow {
            rate_date: tomorrow,
            ..stored
        })
        .unwrap();
    let result = setup
        .update(input(
            "tender",
            vec![
                change(&currency_b().id, 0.9, date(EUR_DATE)),
                change(&nzd().id, 0.6, tomorrow),
            ],
        ))
        .unwrap();
    assert!(result.tender.exchange_rates_confirmed_datetime.is_some());
    assert_eq!(
        stored_rates(connection, "tender")[1],
        (nzd().id, 0.6, tomorrow)
    );
    // Giving it a different date after today is still rejected.
    assert_eq!(
        setup.update(input(
            "tender",
            vec![change(&nzd().id, 0.6, tomorrow + Duration::days(1))]
        )),
        Err(Error::RateDateAfterToday(nzd().id))
    );
}

#[actix_rt::test]
async fn when_rates_can_change() {
    let setup = setup("when_tender_rates_can_change").await;
    let connection = &setup.connection;
    let today = Utc::now().date_naive();
    let bump = |id: &str| input(id, vec![change(&nzd().id, 0.7, today)]);

    // covers: OMS-REG-PRCM-EVL-01.11
    for (number, status) in [
        TenderStatus::Planning,
        TenderStatus::Confirmed,
        TenderStatus::Advertised,
    ]
    .into_iter()
    .enumerate()
    {
        let id = format!("early_{number}");
        tender_with_rates(connection, &id, number as i64 + 1, status);
        assert_eq!(
            setup.update(bump(&id)),
            Err(Error::TenderHasNotReachedResponsesReceived),
            "{status:?}"
        );
    }

    // A tender with no rates has none to change.
    TenderRowRepository::new(connection)
        .upsert_one(&tender_at_status(
            "no_rates",
            10,
            TenderStatus::ResponsesReceived,
        ))
        .unwrap();
    assert_eq!(
        setup.update(input("no_rates", vec![])),
        Err(Error::TenderHasNoExchangeRates)
    );

    // A finalised tender's rates can't change.
    tender_with_rates(connection, "finalised", 11, TenderStatus::Finalised);
    assert_eq!(
        setup.update(bump("finalised")),
        Err(Error::TenderIsFinalised)
    );
    assert_eq!(
        stored_rates(connection, "finalised")[1],
        (nzd().id, 0.6, date(NZD_DATE))
    );

    // Open at Responses Received and Evaluation
    for (number, status) in [TenderStatus::ResponsesReceived, TenderStatus::Evaluation]
        .into_iter()
        .enumerate()
    {
        let id = format!("open_{number}");
        tender_with_rates(connection, &id, number as i64 + 20, status);
        setup.update(bump(&id)).unwrap();
        assert_eq!(stored_rates(connection, &id)[1], (nzd().id, 0.7, today));
    }

    // covers: OMS-REG-PRCM-EVL-01.20
    tender_with_rates(connection, "award", 30, TenderStatus::NegotiationAndAward);
    let result = setup.update(bump("award")).unwrap();
    assert!(result.tender.exchange_rates_confirmed_datetime.is_some());
    assert_eq!(stored_rates(connection, "award")[1], (nzd().id, 0.7, today));

    // Another store's tender, and one that doesn't exist
    tender_with_rates(connection, "elsewhere", 40, TenderStatus::Evaluation);
    TenderRowRepository::new(connection)
        .upsert_one(&repository::TenderRow {
            store_id: mock_store_b().id,
            ..tender_at_status("elsewhere", 40, TenderStatus::Evaluation)
        })
        .unwrap();
    assert_eq!(
        setup.update(bump("elsewhere")),
        Err(Error::TenderDoesNotExist)
    );
    assert_eq!(
        setup.update(bump("missing")),
        Err(Error::TenderDoesNotExist)
    );
}

#[actix_rt::test]
async fn confirming_rates_writes_back_only_the_confirmation() {
    let setup = setup("confirming_tender_rates_writes_back_only_the_confirmation").await;
    let connection = &setup.connection;
    tender_with_rates(connection, "tender", 1, TenderStatus::Evaluation);
    let tender_repository = TenderRowRepository::new(connection);
    let before = tender_repository
        .find_one_by_id_any_store("tender")
        .unwrap()
        .unwrap();

    // The tender is read under its row's lock and written back as read, so a status another
    // writer set (a first evaluation outcome moving it to Evaluation) is kept: everything but
    // the confirmation is unchanged.
    setup
        .update(input(
            "tender",
            vec![change(&nzd().id, 0.7, Utc::now().date_naive())],
        ))
        .unwrap();
    let after = tender_repository
        .find_one_by_id_any_store("tender")
        .unwrap()
        .unwrap();
    assert!(after.exchange_rates_confirmed_datetime.is_some());
    assert_eq!(
        after,
        repository::TenderRow {
            exchange_rates_confirmed_datetime: after.exchange_rates_confirmed_datetime,
            ..before
        }
    );
}

/// A rates confirmation and the first evaluation outcome on a tender in Responses Received,
/// handled at once as two requests are. Another transaction holds the tender row while the
/// outcome and then the confirmation start, so on Postgres both wait for it, in that order. The
/// confirmation's own reads come first: without the tender lock in the rates update it reads the
/// tender before the outcome moves it to Evaluation, and writing back that read puts the status
/// back to Responses Received. With the lock it reads the tender only once the outcome has
/// committed. SQLite runs one write transaction at a time, so there each runs whole.
#[actix_rt::test]
async fn confirming_rates_while_a_first_outcome_moves_the_tender_keeps_both() {
    let setup = setup("confirming_tender_rates_while_a_first_outcome_moves_it").await;
    let connection = &setup.connection;
    tender_with_rates(connection, "tender", 1, TenderStatus::ResponsesReceived);
    TenderSupplierRowRepository::new(connection)
        .upsert_one(&tender_supplier_row(
            "supplier",
            "tender",
            &mock_name_a().id,
            TenderSupplierAddedBy::User,
            None,
        ))
        .unwrap();
    TenderLineRowRepository::new(connection)
        .upsert_one(&tender_line_row(
            "line",
            "tender",
            1,
            &mock_item_a().id,
            LineQuantity::Packs {
                pack_size: 20.0,
                number_of_packs: 10,
            },
        ))
        .unwrap();
    TenderQuoteRowRepository::new(connection)
        .upsert_one(&tender_quote_row("quote", "supplier", "line"))
        .unwrap();

    // How long a request is given to reach the tender row and wait on it.
    const QUEUE_TIME: std::time::Duration = std::time::Duration::from_millis(500);
    let service_provider = &setup.service_provider;
    let context = || {
        service_provider
            .context(mock_store_a().id, mock_user_account_a().id)
            .unwrap()
    };
    let held = std::sync::Barrier::new(2);
    let today = Utc::now().date_naive();
    std::thread::scope(|scope| {
        let holder = scope.spawn(|| {
            context()
                .connection
                .transaction_sync(|connection| {
                    TenderRowRepository::new(connection)
                        .find_one_by_id_for_update(&mock_store_a().id, "tender")?;
                    held.wait();
                    std::thread::sleep(QUEUE_TIME * 2);
                    Ok::<_, RepositoryError>(())
                })
                .unwrap();
        });
        held.wait();
        let outcome = scope.spawn(|| {
            let context = context();
            evaluate_tender_quote(
                &context,
                &mock_store_a().id,
                EvaluateTenderQuoteInput {
                    tender_id: "tender".to_string(),
                    id: "quote".to_string(),
                    evaluation_outcome: Some(TenderQuoteEvaluationOutcome::Acceptable),
                    ..Default::default()
                },
                util::date_now(),
            )
        });
        std::thread::sleep(QUEUE_TIME);
        let confirmation = scope.spawn(|| {
            service_provider
                .tender_exchange_rate_service
                .update_tender_exchange_rates(
                    &context(),
                    &mock_store_a().id,
                    input("tender", vec![change(&nzd().id, 0.7, today)]),
                    &utc(),
                )
        });
        holder.join().unwrap();
        outcome.join().unwrap().unwrap();
        confirmation.join().unwrap().unwrap();
    });

    // The status the outcome set and the confirmation both stand.
    let tender = TenderRowRepository::new(connection)
        .find_one_by_id_any_store("tender")
        .unwrap()
        .unwrap();
    assert_eq!(tender.status, TenderStatus::Evaluation);
    assert!(tender.evaluation_datetime.is_some());
    assert!(tender.exchange_rates_confirmed_datetime.is_some());
    assert_eq!(
        stored_rates(connection, "tender")[1],
        (nzd().id, 0.7, today)
    );
    assert_eq!(
        tender_logs(connection, "tender", ActivityLogType::TenderEvaluation).len(),
        1
    );
    assert_eq!(
        tender_logs(
            connection,
            "tender",
            ActivityLogType::TenderExchangeRatesConfirmed
        )
        .len(),
        1
    );
}

/// Finalising a tender while its rates are being confirmed, handled at once as two requests are.
/// Another transaction holds the tender row while the confirmation and then the finalisation
/// start, so on Postgres both wait for it, in that order. Without the tender lock in finalising,
/// the finalisation reads the tender before the confirmation commits, and writing back that read
/// clears the confirmation. With the lock it reads the tender only once the confirmation has
/// committed. The finalisation can still go first: SQLite runs one write transaction at a time,
/// in no set order, and on a slow machine the finalisation can reach the row before the
/// confirmation does on Postgres too. Then the confirmation is refused because the tender is
/// finalised, which is also correct.
#[actix_rt::test]
async fn finalising_while_rates_are_confirmed_keeps_both() {
    let setup = setup("finalising_a_tender_while_its_rates_are_confirmed").await;
    let connection = &setup.connection;
    tender_with_rates(connection, "tender", 1, TenderStatus::Evaluation);

    // How long a request is given to reach the tender row and wait on it.
    const QUEUE_TIME: std::time::Duration = std::time::Duration::from_millis(500);
    let service_provider = &setup.service_provider;
    let context = || {
        service_provider
            .context(mock_store_a().id, mock_user_account_a().id)
            .unwrap()
    };
    let held = std::sync::Barrier::new(2);
    let today = Utc::now().date_naive();
    let confirmed = std::thread::scope(|scope| {
        let holder = scope.spawn(|| {
            context()
                .connection
                .transaction_sync(|connection| {
                    TenderRowRepository::new(connection)
                        .find_one_by_id_for_update(&mock_store_a().id, "tender")?;
                    held.wait();
                    std::thread::sleep(QUEUE_TIME * 2);
                    Ok::<_, RepositoryError>(())
                })
                .unwrap();
        });
        held.wait();
        let confirmation = scope.spawn(|| {
            service_provider
                .tender_exchange_rate_service
                .update_tender_exchange_rates(
                    &context(),
                    &mock_store_a().id,
                    input("tender", vec![change(&nzd().id, 0.7, today)]),
                    &utc(),
                )
        });
        std::thread::sleep(QUEUE_TIME);
        let finalisation = scope.spawn(|| {
            service_provider.tender_service.finalise_tender(
                &context(),
                &mock_store_a().id,
                FinaliseTenderInput {
                    id: "tender".to_string(),
                    reason: Some(TenderFinaliseReason::NoAcceptableQuotesReceived),
                    comment: None,
                },
            )
        });
        holder.join().unwrap();
        finalisation.join().unwrap().unwrap();
        confirmation.join().unwrap()
    });

    // The finalisation stands, and so does the confirmation whenever it was accepted.
    let tender = TenderRowRepository::new(connection)
        .find_one_by_id_any_store("tender")
        .unwrap()
        .unwrap();
    assert_eq!(tender.status, TenderStatus::Finalised);
    assert_eq!(
        tender.finalise_reason,
        Some(TenderFinaliseReason::NoAcceptableQuotesReceived)
    );
    match confirmed {
        Ok(_) => {
            assert!(tender.exchange_rates_confirmed_datetime.is_some());
            assert_eq!(
                stored_rates(connection, "tender")[1],
                (nzd().id, 0.7, today)
            );
        }
        Err(Error::TenderIsFinalised) => {}
        Err(error) => panic!("unexpected confirmation error: {error:?}"),
    }
}
