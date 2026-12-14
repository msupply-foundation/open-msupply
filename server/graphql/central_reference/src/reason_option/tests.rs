use super::{CentralReasonOptionMutations, CentralReasonOptionQueries};
use graphql_core::test_helpers::{TestGraphqlSettings, run_test_gql_query, setup_graphql_test};
use repository::mock::MockDataInserts;
use serde_json::{Value, json};
use service::sync::{CentralServerConfig, test_util_set_is_central_server};

type Settings = TestGraphqlSettings<CentralReasonOptionQueries, CentralReasonOptionMutations>;

// Queries go into a JSON string as they are, so they hold no double quotes: the store is a
// variable.
const INSERT: &str = r#"mutation($storeId: String!, $input: InsertCentralReasonOptionInput!) {
    insertReasonOption(storeId: $storeId, input: $input) {
        __typename
        ... on CentralReasonOptionNode { id type reason isActive }
        ... on InsertCentralReasonOptionError { error { __typename description } }
    }
}"#;

const UPDATE: &str = r#"mutation($storeId: String!, $input: UpdateCentralReasonOptionInput!) {
    updateReasonOption(storeId: $storeId, input: $input) {
        __typename
        ... on CentralReasonOptionNode { id type reason isActive }
        ... on UpdateCentralReasonOptionError { error { __typename description } }
    }
}"#;

const REASON_OPTIONS: &str = r#"query($storeId: String!) {
    reasonOptions(storeId: $storeId) { totalCount nodes { id type reason isActive } }
}"#;

async fn setup(db_name: &str) -> Settings {
    let (_, _, _, settings) = setup_graphql_test(
        CentralReasonOptionQueries,
        CentralReasonOptionMutations,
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

fn damaged(id: &str) -> Value {
    json!({ "id": id, "type": "RETURN_REASON", "reason": "Damaged" })
}

#[actix_rt::test]
async fn a_reason_is_added_changed_and_listed() {
    let settings = setup("central_reason_option_graphql_save").await;

    let added = run(&settings, INSERT, damaged("damaged")).await;
    assert_eq!(
        added["data"]["insertReasonOption"],
        json!({
            "__typename": "CentralReasonOptionNode",
            "id": "damaged",
            "type": "RETURN_REASON",
            "reason": "Damaged",
            "isActive": true,
        }),
        "{added}"
    );

    let changed = run(
        &settings,
        UPDATE,
        json!({ "id": "damaged", "type": "NEGATIVE_INVENTORY_ADJUSTMENT", "isActive": false }),
    )
    .await;
    assert_eq!(
        changed["data"]["updateReasonOption"],
        json!({
            "__typename": "CentralReasonOptionNode",
            "id": "damaged",
            "type": "NEGATIVE_INVENTORY_ADJUSTMENT",
            "reason": "Damaged",
            "isActive": false,
        }),
        "{changed}"
    );

    let listed = run(&settings, REASON_OPTIONS, json!(null)).await;
    assert_eq!(
        listed["data"]["reasonOptions"],
        json!({
            "totalCount": 1,
            "nodes": [{
                "id": "damaged",
                "type": "NEGATIVE_INVENTORY_ADJUSTMENT",
                "reason": "Damaged",
                "isActive": false,
            }],
        }),
        "{listed}"
    );
}

#[actix_rt::test]
async fn each_rule_has_its_own_error() {
    let settings = setup("central_reason_option_graphql_errors").await;
    run(&settings, INSERT, damaged("damaged")).await;
    run(
        &settings,
        INSERT,
        json!({ "id": "expired", "type": "RETURN_REASON", "reason": "Expired" }),
    )
    .await;

    for (operation, field, input, error) in [
        (
            INSERT,
            "insertReasonOption",
            damaged("damaged"),
            "RecordAlreadyExist",
        ),
        (
            INSERT,
            "insertReasonOption",
            json!({ "id": "blank", "type": "RETURN_REASON", "reason": " " }),
            "CentralReasonOptionReasonRequired",
        ),
        (
            INSERT,
            "insertReasonOption",
            damaged("second"),
            "UniqueValueViolation",
        ),
        (
            UPDATE,
            "updateReasonOption",
            json!({ "id": "missing" }),
            "RecordNotFound",
        ),
        (
            UPDATE,
            "updateReasonOption",
            json!({ "id": "expired", "reason": "" }),
            "CentralReasonOptionReasonRequired",
        ),
        (
            UPDATE,
            "updateReasonOption",
            json!({ "id": "expired", "reason": "damaged" }),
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
async fn only_a_central_server_that_owns_its_central_data_edits_reasons() {
    let settings = setup("central_reason_option_graphql_not_standalone").await;
    test_util_set_is_central_server(true);

    for (operation, input) in [
        (INSERT, damaged("damaged")),
        (UPDATE, json!({ "id": "damaged" })),
        (REASON_OPTIONS, json!(null)),
    ] {
        let result = run(&settings, operation, input).await;
        assert_eq!(
            result["errors"][0]["extensions"]["details"],
            "Only available on standalone central servers",
            "{operation}: {result}"
        );
    }
}
