use super::{CentralCurrencyMutations, CentralCurrencyQueries};
use graphql_core::test_helpers::{TestGraphqlSettings, run_test_gql_query, setup_graphql_test};
use repository::{
    PurchaseOrderRow, PurchaseOrderRowRepository, StorageConnection,
    mock::{MockDataInserts, mock_purchase_order_a},
};
use serde_json::{Value, json};
use service::sync::{CentralServerConfig, test_util_set_is_central_server};

type Settings = TestGraphqlSettings<CentralCurrencyQueries, CentralCurrencyMutations>;

// Queries go into a JSON string as they are, so they hold no double quotes: the store and the
// date are variables.
const INSERT: &str = r#"mutation($storeId: String!, $input: InsertCentralCurrencyInput!, $today: NaiveDate) {
    insertCurrency(storeId: $storeId, input: $input, today: $today) {
        __typename
        ... on CentralCurrencyNode { id code rate isHomeCurrency dateUpdated isActive }
        ... on InsertCentralCurrencyError { error { __typename description } }
    }
}"#;

const UPDATE: &str = r#"mutation($storeId: String!, $input: UpdateCentralCurrencyInput!, $today: NaiveDate) {
    updateCurrency(storeId: $storeId, input: $input, today: $today) {
        __typename
        ... on CentralCurrencyNode { id code rate isHomeCurrency dateUpdated isActive }
        ... on UpdateCentralCurrencyError { error { __typename description } }
    }
}"#;

const CURRENCIES: &str = r#"query($storeId: String!) {
    currencies(storeId: $storeId) { totalCount nodes { id code isHomeCurrency isActive } }
}"#;

async fn setup(db_name: &str) -> (StorageConnection, Settings) {
    let (_, connection, _, settings) = setup_graphql_test(
        CentralCurrencyQueries,
        CentralCurrencyMutations,
        db_name,
        MockDataInserts::none().names().stores(),
    )
    .await;
    CentralServerConfig::set_standalone_central();
    (connection, settings)
}

async fn run(settings: &Settings, operation: &str, input: Value) -> Value {
    let variables = json!({ "storeId": "store_a", "input": input, "today": "2026-12-14" });
    run_test_gql_query(settings, operation, &Some(variables), None).await
}

fn currency(id: &str, code: &str, rate: f64, is_home_currency: bool) -> Value {
    json!({ "id": id, "code": code, "rate": rate, "isHomeCurrency": is_home_currency })
}

#[actix_rt::test]
async fn a_currency_is_added_changed_and_listed() {
    let (_, settings) = setup("central_currency_graphql_save").await;

    let added = run(&settings, INSERT, currency("usd", "USD", 1.0, true)).await;
    assert_eq!(
        added["data"]["insertCurrency"],
        json!({
            "__typename": "CentralCurrencyNode",
            "id": "usd",
            "code": "USD",
            "rate": 1.0,
            "isHomeCurrency": true,
            "dateUpdated": "2026-12-14",
            "isActive": true,
        }),
        "{added}"
    );
    run(&settings, INSERT, currency("nzd", "NZD", 1.6, false)).await;

    // Made the home currency, NZD takes the flag from USD.
    let changed = run(
        &settings,
        UPDATE,
        json!({ "id": "nzd", "rate": 1.0, "isHomeCurrency": true }),
    )
    .await;
    assert_eq!(
        changed["data"]["updateCurrency"],
        json!({
            "__typename": "CentralCurrencyNode",
            "id": "nzd",
            "code": "NZD",
            "rate": 1.0,
            "isHomeCurrency": true,
            "dateUpdated": "2026-12-14",
            "isActive": true,
        }),
        "{changed}"
    );
    run(&settings, UPDATE, json!({ "id": "usd", "isActive": false })).await;

    let listed = run(&settings, CURRENCIES, json!(null)).await;
    assert_eq!(
        listed["data"]["currencies"],
        json!({
            "totalCount": 2,
            "nodes": [
                { "id": "nzd", "code": "NZD", "isHomeCurrency": true, "isActive": true },
                { "id": "usd", "code": "USD", "isHomeCurrency": false, "isActive": false },
            ],
        }),
        "{listed}"
    );
}

#[actix_rt::test]
async fn each_rule_has_its_own_error() {
    let (connection, settings) = setup("central_currency_graphql_errors").await;
    // With no home currency yet, a currency that isn't one is refused.
    let first = run(&settings, INSERT, currency("nzd", "NZD", 1.6, false)).await;
    assert_eq!(
        first["data"]["insertCurrency"]["error"]["__typename"], "CentralCurrencyNoHomeCurrency",
        "{first}"
    );
    run(&settings, INSERT, currency("usd", "USD", 1.0, true)).await;
    run(&settings, INSERT, currency("nzd", "NZD", 1.6, false)).await;

    for (operation, field, input, error) in [
        (
            INSERT,
            "insertCurrency",
            currency("usd", "USD", 1.0, true),
            "RecordAlreadyExist",
        ),
        (
            INSERT,
            "insertCurrency",
            currency("a", " ", 1.0, false),
            "CentralCurrencyCodeRequired",
        ),
        (
            INSERT,
            "insertCurrency",
            currency("a", "usd", 1.0, false),
            "CentralCurrencyCodeInvalid",
        ),
        (
            INSERT,
            "insertCurrency",
            currency("a", "AUD", 0.0, false),
            "CentralCurrencyRateNotPositive",
        ),
        (
            INSERT,
            "insertCurrency",
            currency("a", "AUD", 1.5, true),
            "CentralCurrencyHomeRateNotOne",
        ),
        (
            INSERT,
            "insertCurrency",
            currency("a", "NZD", 1.6, false),
            "UniqueValueViolation",
        ),
        (
            UPDATE,
            "updateCurrency",
            json!({ "id": "missing" }),
            "RecordNotFound",
        ),
        (
            UPDATE,
            "updateCurrency",
            json!({ "id": "usd", "isActive": false }),
            "CentralCurrencyHomeCurrencyInactive",
        ),
        (
            UPDATE,
            "updateCurrency",
            json!({ "id": "usd", "isHomeCurrency": false }),
            "CentralCurrencyNoHomeCurrency",
        ),
        (
            UPDATE,
            "updateCurrency",
            json!({ "id": "nzd", "code": "USD" }),
            "UniqueValueViolation",
        ),
    ] {
        let result = run(&settings, operation, input.clone()).await;
        assert_eq!(
            result["data"][field]["error"]["__typename"], error,
            "{input}: {result}"
        );
    }

    // Once a purchase order is valued in USD, it keeps the flag.
    PurchaseOrderRowRepository::new(&connection)
        .upsert_one(&PurchaseOrderRow {
            currency_id: Some("usd".to_string()),
            ..mock_purchase_order_a()
        })
        .unwrap();
    for (operation, field, input) in [
        (
            UPDATE,
            "updateCurrency",
            json!({ "id": "nzd", "rate": 1.0, "isHomeCurrency": true }),
        ),
        (INSERT, "insertCurrency", currency("aud", "AUD", 1.0, true)),
    ] {
        let result = run(&settings, operation, input.clone()).await;
        assert_eq!(
            result["data"][field]["error"],
            json!({
                "__typename": "CentralCurrencyHomeCurrencyInUse",
                "description": "Records are valued in the home currency, so it must stay the home currency",
            }),
            "{input}: {result}"
        );
    }
}

/// Central records come from legacy mSupply unless this server owns them, so every operation
/// is refused on a central server that doesn't.
#[actix_rt::test]
async fn only_a_central_server_that_owns_its_central_data_edits_currencies() {
    let (_, settings) = setup("central_currency_graphql_not_standalone").await;
    test_util_set_is_central_server(true);

    for (operation, input) in [
        (INSERT, currency("usd", "USD", 1.0, true)),
        (UPDATE, json!({ "id": "usd" })),
        (CURRENCIES, json!(null)),
    ] {
        let result = run(&settings, operation, input).await;
        assert_eq!(
            result["errors"][0]["extensions"]["details"],
            "Only available on standalone central servers",
            "{operation}: {result}"
        );
    }
}
