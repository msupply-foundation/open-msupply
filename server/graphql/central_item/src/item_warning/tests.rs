use super::{CentralItemWarningMutations, CentralItemWarningQueries};
use graphql_core::test_helpers::{TestGraphqlSettings, run_test_gql_query, setup_graphql_test};
use repository::{ItemRow, ItemRowRepository, mock::MockDataInserts};
use serde_json::{Value, json};
use service::sync::CentralServerConfig;

type Settings = TestGraphqlSettings<CentralItemWarningQueries, CentralItemWarningMutations>;

const INSERT: &str = r#"mutation($storeId: String!, $input: InsertCentralWarningInput!) {
    insertWarning(storeId: $storeId, input: $input) {
        __typename
        ... on CentralWarningNode { id code warningText }
        ... on CentralWarningError { error { __typename description } }
    }
}"#;

const UPDATE: &str = r#"mutation($storeId: String!, $input: UpdateCentralWarningInput!) {
    updateWarning(storeId: $storeId, input: $input) {
        __typename
        ... on CentralWarningNode { id code warningText }
        ... on CentralWarningError { error { __typename description } }
    }
}"#;

const WARNINGS: &str = r#"query($storeId: String!) {
    warnings(storeId: $storeId) { totalCount nodes { id code } }
}"#;

const INSERT_JOIN: &str = r#"mutation($storeId: String!, $input: InsertCentralItemWarningJoinInput!) {
    insertItemWarningJoin(storeId: $storeId, input: $input) {
        __typename
        ... on CentralItemWarningJoinNode { id itemId warningId priority }
        ... on CentralItemWarningJoinError { error { __typename description } }
    }
}"#;

const UPDATE_JOIN: &str = r#"mutation($storeId: String!, $input: UpdateCentralItemWarningJoinInput!) {
    updateItemWarningJoin(storeId: $storeId, input: $input) {
        __typename
        ... on CentralItemWarningJoinNode { id itemId warningId priority }
        ... on CentralItemWarningJoinError { error { __typename description } }
    }
}"#;

async fn setup(db_name: &str) -> Settings {
    let (_, connection, _, settings) = setup_graphql_test(
        CentralItemWarningQueries,
        CentralItemWarningMutations,
        db_name,
        MockDataInserts::none().names().stores(),
    )
    .await;
    CentralServerConfig::set_standalone_central();
    ItemRowRepository::new(&connection)
        .upsert_one(&ItemRow {
            id: "para".to_string(),
            code: "PARA".to_string(),
            ..Default::default()
        })
        .unwrap();
    settings
}

async fn run(settings: &Settings, operation: &str, input: Value) -> Value {
    let variables = json!({ "storeId": "store_a", "input": input });
    run_test_gql_query(settings, operation, &Some(variables), None).await
}

#[actix_rt::test]
async fn a_warning_is_added_changed_listed_and_given_to_an_item() {
    let settings = setup("central_item_warning_graphql_save").await;

    let added = run(
        &settings,
        INSERT,
        json!({ "id": "drowsy", "code": "DROWSY", "warningText": "May cause drowsiness" }),
    )
    .await;
    assert_eq!(
        added["data"]["insertWarning"],
        json!({
            "__typename": "CentralWarningNode",
            "id": "drowsy",
            "code": "DROWSY",
            "warningText": "May cause drowsiness",
        }),
        "{added}"
    );
    let changed = run(
        &settings,
        UPDATE,
        json!({ "id": "drowsy", "warningText": "Drowsy" }),
    )
    .await;
    assert_eq!(
        changed["data"]["updateWarning"]["code"], "DROWSY",
        "{changed}"
    );
    let listed = run(&settings, WARNINGS, json!(null)).await;
    assert_eq!(
        listed["data"]["warnings"],
        json!({ "totalCount": 1, "nodes": [{ "id": "drowsy", "code": "DROWSY" }] }),
        "{listed}"
    );

    let joined = run(
        &settings,
        INSERT_JOIN,
        json!({ "id": "para_drowsy", "itemId": "para", "warningId": "drowsy", "priority": false }),
    )
    .await;
    assert_eq!(
        joined["data"]["insertItemWarningJoin"]["__typename"], "CentralItemWarningJoinNode",
        "{joined}"
    );
    let prioritised = run(
        &settings,
        UPDATE_JOIN,
        json!({ "id": "para_drowsy", "priority": true }),
    )
    .await;
    assert_eq!(
        prioritised["data"]["updateItemWarningJoin"],
        json!({
            "__typename": "CentralItemWarningJoinNode",
            "id": "para_drowsy",
            "itemId": "para",
            "warningId": "drowsy",
            "priority": true,
        }),
        "{prioritised}"
    );
}

#[actix_rt::test]
async fn each_rule_has_its_own_error() {
    let settings = setup("central_item_warning_graphql_errors").await;
    let drowsy = json!({ "id": "drowsy", "code": "DROWSY", "warningText": "Drowsy" });
    run(&settings, INSERT, drowsy.clone()).await;
    let join =
        json!({ "id": "para_drowsy", "itemId": "para", "warningId": "drowsy", "priority": false });
    run(&settings, INSERT_JOIN, join.clone()).await;

    for (operation, field, input, error) in [
        (INSERT, "insertWarning", drowsy, "RecordAlreadyExist"),
        (
            INSERT,
            "insertWarning",
            json!({ "id": "b", "code": "DROWSY", "warningText": "Again" }),
            "UniqueValueViolation",
        ),
        (
            UPDATE,
            "updateWarning",
            json!({ "id": "drowsy", "warningText": "" }),
            "CentralWarningTextRequired",
        ),
        (
            UPDATE,
            "updateWarning",
            json!({ "id": "missing" }),
            "RecordNotFound",
        ),
        (
            INSERT_JOIN,
            "insertItemWarningJoin",
            join,
            "RecordAlreadyExist",
        ),
        (
            INSERT_JOIN,
            "insertItemWarningJoin",
            json!({ "id": "b", "itemId": "para", "warningId": "drowsy", "priority": true }),
            "CentralItemAlreadyHasWarning",
        ),
        (
            INSERT_JOIN,
            "insertItemWarningJoin",
            json!({ "id": "b", "itemId": "missing", "warningId": "drowsy", "priority": true }),
            "CentralItemDoesNotExist",
        ),
        (
            INSERT_JOIN,
            "insertItemWarningJoin",
            json!({ "id": "b", "itemId": "para", "warningId": "missing", "priority": true }),
            "CentralWarningDoesNotExist",
        ),
        (
            UPDATE_JOIN,
            "updateItemWarningJoin",
            json!({ "id": "missing" }),
            "RecordNotFound",
        ),
    ] {
        let result = run(&settings, operation, input.clone()).await;
        assert_eq!(
            result["data"][field]["error"]["__typename"], error,
            "{input}: {result}"
        );
    }
}
