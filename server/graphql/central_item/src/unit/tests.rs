use super::{CentralUnitMutations, CentralUnitQueries};
use graphql_core::test_helpers::{TestGraphqlSettings, run_test_gql_query, setup_graphql_test};
use repository::mock::MockDataInserts;
use serde_json::{Value, json};
use service::sync::{CentralServerConfig, test_util_set_is_central_server};

type Settings = TestGraphqlSettings<CentralUnitQueries, CentralUnitMutations>;

// Queries go into a JSON string as they are, so they hold no double quotes: the store is a
// variable.
const INSERT: &str = r#"mutation($storeId: String!, $input: InsertCentralUnitInput!) {
    insertUnit(storeId: $storeId, input: $input) {
        __typename
        ... on CentralUnitNode { id name description index isActive }
        ... on InsertCentralUnitError { error { __typename description } }
    }
}"#;

const UPDATE: &str = r#"mutation($storeId: String!, $input: UpdateCentralUnitInput!) {
    updateUnit(storeId: $storeId, input: $input) {
        __typename
        ... on CentralUnitNode { id name description index isActive }
        ... on UpdateCentralUnitError { error { __typename description } }
    }
}"#;

const UNITS: &str = r#"query($storeId: String!) {
    units(storeId: $storeId) { totalCount nodes { id name isActive } }
}"#;

async fn setup(db_name: &str) -> Settings {
    let (_, _, _, settings) = setup_graphql_test(
        CentralUnitQueries,
        CentralUnitMutations,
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
async fn a_unit_is_added_changed_and_listed() {
    let settings = setup("central_unit_graphql_save").await;

    let added = run(
        &settings,
        INSERT,
        json!({ "id": "tablet", "name": "Tablet", "description": "One tablet", "index": 1 }),
    )
    .await;
    assert_eq!(
        added["data"]["insertUnit"],
        json!({
            "__typename": "CentralUnitNode",
            "id": "tablet",
            "name": "Tablet",
            "description": "One tablet",
            "index": 1,
            "isActive": true,
        }),
        "{added}"
    );

    // A field left out is kept, and one given as null is cleared.
    let changed = run(
        &settings,
        UPDATE,
        json!({ "id": "tablet", "description": { "value": null }, "isActive": false }),
    )
    .await;
    assert_eq!(
        changed["data"]["updateUnit"],
        json!({
            "__typename": "CentralUnitNode",
            "id": "tablet",
            "name": "Tablet",
            "description": null,
            "index": 1,
            "isActive": false,
        }),
        "{changed}"
    );

    let listed = run(&settings, UNITS, json!(null)).await;
    assert_eq!(
        listed["data"]["units"],
        json!({
            "totalCount": 1,
            "nodes": [{ "id": "tablet", "name": "Tablet", "isActive": false }],
        }),
        "{listed}"
    );
}

#[actix_rt::test]
async fn each_rule_has_its_own_error() {
    let settings = setup("central_unit_graphql_errors").await;
    let tablet = json!({ "id": "tablet", "name": "Tablet", "index": 1 });
    run(&settings, INSERT, tablet.clone()).await;
    run(
        &settings,
        INSERT,
        json!({ "id": "vial", "name": "Vial", "index": 2 }),
    )
    .await;

    for (operation, field, input, error) in [
        (INSERT, "insertUnit", tablet, "RecordAlreadyExist"),
        (
            INSERT,
            "insertUnit",
            json!({ "id": "blank", "name": " ", "index": 1 }),
            "CentralUnitNameRequired",
        ),
        (
            INSERT,
            "insertUnit",
            json!({ "id": "second", "name": "tablet", "index": 1 }),
            "UniqueValueViolation",
        ),
        (
            UPDATE,
            "updateUnit",
            json!({ "id": "missing", "name": "Missing" }),
            "RecordNotFound",
        ),
        (
            UPDATE,
            "updateUnit",
            json!({ "id": "vial", "name": "" }),
            "CentralUnitNameRequired",
        ),
        (
            UPDATE,
            "updateUnit",
            json!({ "id": "vial", "name": "Tablet" }),
            "UniqueValueViolation",
        ),
    ] {
        let result = run(&settings, operation, input.clone()).await;
        assert_eq!(
            result["data"][field]["error"]["__typename"], error,
            "{input}: {result}"
        );
    }
}

/// Central records come from legacy mSupply unless this server owns them, so every operation
/// is refused on a central server that doesn't.
#[actix_rt::test]
async fn only_a_central_server_that_owns_its_central_data_edits_units() {
    let settings = setup("central_unit_graphql_not_standalone").await;
    test_util_set_is_central_server(true);

    for (operation, input) in [
        (
            INSERT,
            json!({ "id": "tablet", "name": "Tablet", "index": 1 }),
        ),
        (UPDATE, json!({ "id": "tablet" })),
        (UNITS, json!(null)),
    ] {
        let result = run(&settings, operation, input).await;
        assert_eq!(
            result["errors"][0]["extensions"]["details"],
            "Only available on standalone central servers",
            "{operation}: {result}"
        );
    }
}
