use super::{CentralStorePreferenceMutations, CentralStorePreferenceQueries};
use graphql_core::test_helpers::{TestGraphqlSettings, run_test_gql_query, setup_graphql_test};
use repository::mock::{MockDataInserts, mock_store_b};
use serde_json::{Value, json};
use service::sync::{CentralServerConfig, test_util_set_is_central_server};

type Settings = TestGraphqlSettings<CentralStorePreferenceQueries, CentralStorePreferenceMutations>;

// Queries go into a JSON string as they are, so they hold no double quotes: the store is a
// variable.
const UPDATE: &str = r#"mutation($storeId: String!, $input: UpdateCentralStorePreferencesInput!) {
    updateStorePreferences(storeId: $storeId, input: $input) {
        __typename
        ... on CentralStorePreferenceNode { storeId packToOne monthsLeadTime monthsOverstock }
        ... on UpdateCentralStorePreferencesError {
            error {
                __typename
                description
                ... on CentralStorePreferenceMonthsNegative { field }
            }
        }
    }
}"#;

const PREFERENCES: &str = r#"query($storeId: String!, $input: String!) {
    storePreferences(storeId: $storeId, forStoreId: $input) {
        storeId packToOne monthsLeadTime monthsOverstock
    }
}"#;

async fn setup(db_name: &str) -> Settings {
    let (_, _, _, settings) = setup_graphql_test(
        CentralStorePreferenceQueries,
        CentralStorePreferenceMutations,
        db_name,
        MockDataInserts::none().names().stores(),
    )
    .await;
    CentralServerConfig::set_standalone_central();
    settings
}

async fn run(settings: &Settings, operation: &str, input: Value) -> Value {
    let variables = json!({ "storeId": "store_a", "input": input });
    run_test_gql_query(settings, operation, &Some(variables), None).await
}

#[actix_rt::test]
async fn preferences_start_at_the_defaults_and_are_changed() {
    let settings = setup("central_store_preference_graphql_save").await;
    let store_b = mock_store_b().id;

    let defaults = run(&settings, PREFERENCES, json!(store_b)).await;
    assert_eq!(
        defaults["data"]["storePreferences"],
        json!({ "storeId": store_b, "packToOne": false, "monthsLeadTime": 0.0, "monthsOverstock": 6.0 }),
        "{defaults}"
    );

    let changed = run(
        &settings,
        UPDATE,
        json!({ "storeId": store_b, "packToOne": true, "monthsLeadTime": 1.5 }),
    )
    .await;
    assert_eq!(
        changed["data"]["updateStorePreferences"],
        json!({
            "__typename": "CentralStorePreferenceNode",
            "storeId": store_b,
            "packToOne": true,
            "monthsLeadTime": 1.5,
            "monthsOverstock": 6.0,
        }),
        "{changed}"
    );
    let read = run(&settings, PREFERENCES, json!(store_b)).await;
    assert_eq!(
        read["data"]["storePreferences"]["monthsLeadTime"], 1.5,
        "{read}"
    );
    let missing = run(&settings, PREFERENCES, json!("missing")).await;
    assert_eq!(
        missing["data"]["storePreferences"],
        Value::Null,
        "{missing}"
    );
}

#[actix_rt::test]
async fn each_rule_has_its_own_error() {
    let settings = setup("central_store_preference_graphql_errors").await;
    let store_b = mock_store_b().id;

    for (input, error) in [
        (
            json!({ "storeId": "missing" }),
            json!({ "__typename": "RecordNotFound" }),
        ),
        (
            json!({ "storeId": store_b, "monthsUnderstock": -1 }),
            json!({ "__typename": "CentralStorePreferenceMonthsNegative", "field": "MONTHS_UNDERSTOCK" }),
        ),
        (
            json!({ "storeId": store_b, "monthlyConsumptionLookBackPeriod": 0 }),
            json!({ "__typename": "CentralStorePreferenceLookBackBelowOne" }),
        ),
    ] {
        let result = run(&settings, UPDATE, input.clone()).await;
        let found = &result["data"]["updateStorePreferences"]["error"];
        assert_eq!(
            found["__typename"], error["__typename"],
            "{input}: {result}"
        );
        if let Some(field) = error.get("field") {
            assert_eq!(&found["field"], field, "{input}: {result}");
        }
    }
}

/// Central records come from legacy mSupply unless this server owns them, so every operation
/// is refused on a central server that doesn't.
#[actix_rt::test]
async fn only_a_central_server_that_owns_its_central_data_edits_store_preferences() {
    let settings = setup("central_store_preference_graphql_not_standalone").await;
    test_util_set_is_central_server(true);

    for (operation, input) in [
        (UPDATE, json!({ "storeId": "store_b" })),
        (PREFERENCES, json!("store_b")),
    ] {
        let result = run(&settings, operation, input).await;
        assert_eq!(
            result["errors"][0]["extensions"]["details"],
            "Only available on standalone central servers",
            "{operation}: {result}"
        );
    }
}
