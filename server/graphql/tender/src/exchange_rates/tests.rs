use chrono::{Duration, NaiveDate, Timelike, Utc};
use graphql_core::test_helpers::{
    TestGraphqlSettings, run_test_gql_query, setup_graphql_test_with_data,
};
use repository::{
    CurrencyRow, StorageConnection, TenderExchangeRateRow, TenderExchangeRateRowRepository,
    TenderLineRow, TenderLineRowRepository, TenderQuoteRow, TenderQuoteRowRepository, TenderRow,
    TenderRowRepository, TenderSourcingType, TenderStatus, TenderSupplierRow,
    TenderSupplierRowRepository, UserAccountRow,
    mock::{
        MockData, MockDataInserts, currency_a, currency_b, mock_item_a, mock_name_a, mock_store_a,
        mock_store_b, mock_user_account_a,
    },
};
use serde_json::{Value, json};
use service::sync::test_util_set_is_central_server;

use crate::{TenderMutations, TenderQueries};

const TEST_USER: &str = "dummy_user";

fn nzd() -> CurrencyRow {
    CurrencyRow {
        id: "currency_nzd".to_string(),
        code: "NZD".to_string(),
        rate: 0.6,
        is_home_currency: false,
        date_updated: NaiveDate::from_ymd_opt(2026, 3, 15),
        is_active: true,
    }
}

async fn setup(
    db_name: &str,
) -> (
    StorageConnection,
    TestGraphqlSettings<TenderQueries, TenderMutations>,
) {
    let (_, connection, _, settings) = setup_graphql_test_with_data(
        TenderQueries::default(),
        TenderMutations::default(),
        db_name,
        MockDataInserts::all(),
        MockData {
            user_accounts: vec![UserAccountRow {
                id: TEST_USER.to_string(),
                username: TEST_USER.to_string(),
                ..Default::default()
            }],
            currencies: vec![nzd()],
            ..Default::default()
        },
    )
    .await;
    test_util_set_is_central_server(true);
    (connection, settings)
}

/// A tender in store A at `status`, with EUR at 0.9 and NZD at 0.6, a line, an invited supplier
/// and quotes: two in NZD and one in the home currency.
fn tender_with_rates(connection: &StorageConnection, id: &str, number: i64, status: TenderStatus) {
    let now = Utc::now().naive_utc().with_nanosecond(0).unwrap();
    TenderRowRepository::new(connection)
        .upsert_one(&TenderRow {
            id: id.to_string(),
            store_id: mock_store_a().id,
            tender_number: number,
            status,
            sourcing_type: TenderSourcingType::Competitive,
            created_datetime: now,
            created_by: mock_user_account_a().id,
            confirmed_datetime: Some(now),
            confirmed_by: Some(mock_user_account_a().id),
            finalised_datetime: (status == TenderStatus::Finalised).then_some(now),
            ..Default::default()
        })
        .unwrap();
    let part = |name: &str| format!("{id}_{name}");
    let rates = TenderExchangeRateRowRepository::new(connection);
    for (currency_id, rate, (y, m, d)) in [
        (currency_b().id, 0.9, (2026, 1, 1)),
        (nzd().id, 0.6, (2026, 3, 15)),
    ] {
        rates
            .upsert_one(&TenderExchangeRateRow {
                id: part(&currency_id),
                tender_id: id.to_string(),
                currency_id,
                rate,
                rate_date: NaiveDate::from_ymd_opt(y, m, d).unwrap(),
            })
            .unwrap();
    }
    TenderLineRowRepository::new(connection)
        .upsert_one(&TenderLineRow {
            id: part("line"),
            tender_id: id.to_string(),
            line_number: 1,
            item_id: mock_item_a().id,
            ..Default::default()
        })
        .unwrap();
    TenderSupplierRowRepository::new(connection)
        .upsert_one(&TenderSupplierRow {
            id: part("supplier"),
            tender_id: id.to_string(),
            supplier_name_id: mock_name_a().id,
            ..Default::default()
        })
        .unwrap();
    for (quote, currency_id) in [
        ("quote_1", nzd().id),
        ("quote_2", nzd().id),
        ("quote_3", currency_a().id),
    ] {
        TenderQuoteRowRepository::new(connection)
            .upsert_one(&TenderQuoteRow {
                id: part(quote),
                tender_supplier_id: part("supplier"),
                tender_line_id: part("line"),
                currency_id,
                ..Default::default()
            })
            .unwrap();
    }
}

async fn run(
    settings: &TestGraphqlSettings<TenderQueries, TenderMutations>,
    query: &str,
    variables: Value,
) -> Value {
    let response = run_test_gql_query(settings, query, &Some(variables), None).await;
    if let Some(errors) = response.get("errors") {
        panic!("Request failed: {errors:#}");
    }
    response["data"].clone()
}

const RATES_FIELDS: &str = r#"
    tenderId exchangeRatesConfirmedDatetime
    nodes { currencyId currency { code rate dateUpdated } rate rateDate quoteCount }
"#;

#[actix_rt::test]
async fn reading_a_tenders_rates() {
    let (connection, settings) = setup("graphql_tender_exchange_rates_query").await;
    tender_with_rates(&connection, "tender", 1, TenderStatus::Evaluation);

    let query = format!(
        r#"query rates($storeId: String!, $tenderId: String!) {{
            tenderExchangeRates(storeId: $storeId, tenderId: $tenderId) {{
                __typename
                ... on TenderExchangeRatesNode {{ {RATES_FIELDS} }}
                ... on NodeError {{ error {{ __typename }} }}
            }}
        }}"#
    );
    let data = run(
        &settings,
        &query,
        json!({ "storeId": mock_store_a().id, "tenderId": "tender" }),
    )
    .await;
    assert_eq!(
        data["tenderExchangeRates"],
        json!({
            "__typename": "TenderExchangeRatesNode",
            "tenderId": "tender",
            "exchangeRatesConfirmedDatetime": null,
            "nodes": [
                {
                    "currencyId": "currency_b",
                    "currency": { "code": "EUR", "rate": 0.9, "dateUpdated": null },
                    "rate": 0.9, "rateDate": "2026-01-01", "quoteCount": 0
                },
                {
                    "currencyId": "currency_nzd",
                    "currency": { "code": "NZD", "rate": 0.6, "dateUpdated": "2026-03-15" },
                    "rate": 0.6, "rateDate": "2026-03-15", "quoteCount": 2
                }
            ]
        })
    );

    // Another store's tender, like a missing one, isn't found
    TenderRowRepository::new(&connection)
        .upsert_one(&TenderRow {
            id: "elsewhere".to_string(),
            store_id: mock_store_b().id,
            tender_number: 1,
            created_by: mock_user_account_a().id,
            ..Default::default()
        })
        .unwrap();
    for tender_id in ["elsewhere", "missing"] {
        let data = run(
            &settings,
            &query,
            json!({ "storeId": mock_store_a().id, "tenderId": tender_id }),
        )
        .await;
        assert_eq!(
            data["tenderExchangeRates"]["error"]["__typename"], "RecordNotFound",
            "{tender_id}"
        );
    }
}

const UPDATE: &str = r#"mutation update($storeId: String!, $input: UpdateTenderExchangeRatesInput!) {
    updateTenderExchangeRates(storeId: $storeId, input: $input, timezoneOffset: 0) {
        __typename
        ... on TenderExchangeRatesNode {
            exchangeRatesConfirmedDatetime
            nodes { currencyId rate rateDate }
        }
        ... on UpdateTenderExchangeRatesError {
            error {
                __typename
                description
                ... on ExchangeRateNotPositive { currencyId }
                ... on ExchangeRateDateAfterToday { currencyId }
            }
        }
    }
}"#;

fn update_variables(tender_id: &str, rates: Value) -> Value {
    json!({
        "storeId": mock_store_a().id,
        "input": { "tenderId": tender_id, "rates": rates }
    })
}

#[actix_rt::test]
async fn changing_and_confirming_a_tenders_rates() {
    let (connection, settings) = setup("graphql_tender_exchange_rates_update").await;
    tender_with_rates(&connection, "tender", 1, TenderStatus::ResponsesReceived);
    let today = Utc::now().date_naive();

    let data = run(
        &settings,
        UPDATE,
        update_variables(
            "tender",
            json!([
                { "currencyId": "currency_b", "rate": 1.1, "rateDate": today.to_string() },
                { "currencyId": "currency_nzd", "rate": 0.6, "rateDate": "2026-03-15" }
            ]),
        ),
    )
    .await;
    let result = &data["updateTenderExchangeRates"];
    assert_eq!(result["__typename"], "TenderExchangeRatesNode");
    assert!(result["exchangeRatesConfirmedDatetime"].is_string());
    assert_eq!(
        result["nodes"],
        json!([
            { "currencyId": "currency_b", "rate": 1.1, "rateDate": today.to_string() },
            { "currencyId": "currency_nzd", "rate": 0.6, "rateDate": "2026-03-15" }
        ])
    );

    // Each rejection is its own error, naming the currency where there is one
    let error = |data: &Value| data["updateTenderExchangeRates"]["error"].clone();
    let data = run(
        &settings,
        UPDATE,
        update_variables(
            "tender",
            json!([{ "currencyId": "currency_nzd", "rate": 0, "rateDate": today.to_string() }]),
        ),
    )
    .await;
    assert_eq!(error(&data)["__typename"], "ExchangeRateNotPositive");
    assert_eq!(error(&data)["currencyId"], "currency_nzd");

    let tomorrow = (today + Duration::days(1)).to_string();
    let data = run(
        &settings,
        UPDATE,
        update_variables(
            "tender",
            json!([{ "currencyId": "currency_nzd", "rate": 0.7, "rateDate": tomorrow }]),
        ),
    )
    .await;
    assert_eq!(error(&data)["__typename"], "ExchangeRateDateAfterToday");
    assert_eq!(error(&data)["currencyId"], "currency_nzd");

    tender_with_rates(&connection, "advertised", 2, TenderStatus::Advertised);
    tender_with_rates(&connection, "finalised", 3, TenderStatus::Finalised);
    TenderRowRepository::new(&connection)
        .upsert_one(&TenderRow {
            id: "no_rates".to_string(),
            store_id: mock_store_a().id,
            tender_number: 4,
            status: TenderStatus::Evaluation,
            created_by: mock_user_account_a().id,
            ..Default::default()
        })
        .unwrap();
    for (tender_id, expected) in [
        ("advertised", "TenderHasNotReachedResponsesReceived"),
        ("finalised", "TenderIsFinalised"),
        ("no_rates", "TenderHasNoExchangeRates"),
        ("missing", "RecordNotFound"),
    ] {
        let data = run(&settings, UPDATE, update_variables(tender_id, json!([]))).await;
        assert_eq!(error(&data)["__typename"], expected, "{tender_id}");
    }
}
