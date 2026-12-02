//! A tender has at most one rate for a currency (spec/procurement/rules.md, "A tender and its
//! parts"): the database holds it too (`tender/test_constraints.rs`), and taking, adding and
//! changing rates never needs it to. And the quote counts the Exchange rates window shows.

use std::collections::HashSet;

use chrono::Utc;
use repository::{
    StorageConnection, TenderExchangeRateRowRepository, TenderQuoteRowRepository,
    TenderRowRepository, TenderStatus, TenderSupplierAddedBy, TenderSupplierRowRepository,
    mock::{
        MockDataInserts, currency_a, currency_b, mock_name_a, mock_store_a, mock_user_account_a,
    },
    test_db::setup_all,
};

use crate::{
    service_provider::ServiceProvider,
    tender::test_util::{
        LineQuantity, tender_at_status, tender_line_row, tender_quote_row, tender_supplier_row,
    },
    tender_exchange_rate::{
        TenderExchangeRateChange, UpdateTenderExchangeRatesInput,
        add_tender_exchange_rate_for_currency, seed_tender_exchange_rates,
        test_util::{inactive_aud, nzd, seed_currencies},
    },
};

/// The tender's rates' currencies, asserting there is no currency twice.
fn one_rate_per_currency(connection: &StorageConnection, tender_id: &str) -> Vec<String> {
    let rates = TenderExchangeRateRowRepository::new(connection)
        .find_many_by_tender_id(tender_id)
        .unwrap();
    let currencies: HashSet<String> = rates.iter().map(|rate| rate.currency_id.clone()).collect();
    assert_eq!(currencies.len(), rates.len(), "{rates:#?}");
    let mut currencies: Vec<String> = currencies.into_iter().collect();
    currencies.sort();
    currencies
}

#[actix_rt::test]
async fn one_rate_per_currency_however_rates_arrive() {
    let (_, connection, connection_manager, _) = setup_all(
        "one_tender_rate_per_currency_however_rates_arrive",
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

    // covers: OMS-REG-PRCM-01.17
    // The quote currencies of a load, some taken by seeding too, each quoted more than once.
    for currency_id in [nzd().id, inactive_aud().id, nzd().id, inactive_aud().id] {
        add_tender_exchange_rate_for_currency(
            &connection,
            &mock_store_a().id,
            "tender",
            &currency_id,
        )
        .unwrap();
    }
    seed_tender_exchange_rates(&connection, "tender").unwrap();
    seed_tender_exchange_rates(&connection, "tender").unwrap();
    for currency_id in [currency_a().id, currency_b().id, nzd().id] {
        add_tender_exchange_rate_for_currency(
            &connection,
            &mock_store_a().id,
            "tender",
            &currency_id,
        )
        .unwrap();
    }
    let expected = vec![inactive_aud().id, currency_b().id, nzd().id];
    assert_eq!(one_rate_per_currency(&connection, "tender"), expected);

    // Changing the rates keeps one for each currency.
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let today = Utc::now().date_naive();
    service_provider
        .tender_exchange_rate_service
        .update_tender_exchange_rates(
            &context,
            &mock_store_a().id,
            UpdateTenderExchangeRatesInput {
                tender_id: "tender".to_string(),
                rates: expected
                    .iter()
                    .map(|currency_id| TenderExchangeRateChange {
                        currency_id: currency_id.clone(),
                        rate: 2.0,
                        rate_date: today,
                    })
                    .collect(),
            },
            &chrono::FixedOffset::east_opt(0).unwrap(),
        )
        .unwrap();
    assert_eq!(one_rate_per_currency(&connection, "tender"), expected);
}

#[actix_rt::test]
async fn quote_counts_per_currency() {
    let (_, connection, connection_manager, _) = setup_all(
        "tender_rate_quote_counts_per_currency",
        MockDataInserts::all(),
    )
    .await;
    seed_currencies(&connection);
    TenderRowRepository::new(&connection)
        .upsert_one(&tender_at_status("tender", 1, TenderStatus::Evaluation))
        .unwrap();
    for (number, line_id) in ["line_1", "line_2"].into_iter().enumerate() {
        repository::TenderLineRowRepository::new(&connection)
            .upsert_one(&tender_line_row(
                line_id,
                "tender",
                number as i64 + 1,
                &repository::mock::mock_item_a().id,
                LineQuantity::None,
            ))
            .unwrap();
    }
    TenderSupplierRowRepository::new(&connection)
        .upsert_one(&tender_supplier_row(
            "supplier",
            "tender",
            &mock_name_a().id,
            TenderSupplierAddedBy::User,
            None,
        ))
        .unwrap();
    // Two quotes in NZD, one in the home currency
    for (id, line_id, currency_id) in [
        ("quote_1", "line_1", nzd().id),
        ("quote_2", "line_2", nzd().id),
        ("quote_3", "line_2", currency_a().id),
    ] {
        TenderQuoteRowRepository::new(&connection)
            .upsert_one(&repository::TenderQuoteRow {
                currency_id,
                ..tender_quote_row(id, "supplier", line_id)
            })
            .unwrap();
    }
    seed_tender_exchange_rates(&connection, "tender").unwrap();

    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let rates = service_provider
        .tender_exchange_rate_service
        .get_tender_exchange_rates(&context, &mock_store_a().id, "tender")
        .unwrap();
    assert_eq!(
        rates
            .rates
            .iter()
            .map(|detail| (detail.currency.code.as_str(), detail.quote_count))
            .collect::<Vec<_>>(),
        vec![("EUR", 0), ("NZD", 2)]
    );
}
