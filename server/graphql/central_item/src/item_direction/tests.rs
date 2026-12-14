use super::{CentralItemDirectionMutations, CentralItemDirectionQueries};
use graphql_core::test_helpers::{TestGraphqlSettings, run_test_gql_query, setup_graphql_test};
use repository::{ItemRow, ItemRowRepository, mock::MockDataInserts};
use serde_json::{Value, json};
use service::sync::CentralServerConfig;

type Settings = TestGraphqlSettings<CentralItemDirectionQueries, CentralItemDirectionMutations>;

const INSERT: &str = r#"mutation($storeId: String!, $input: InsertCentralItemDirectionInput!) {
    insertItemDirection(storeId: $storeId, input: $input) {
        __typename
        ... on CentralItemDirectionNode { id itemId directions priority }
        ... on CentralItemDirectionError { error { __typename description } }
    }
}"#;

const UPDATE: &str = r#"mutation($storeId: String!, $input: UpdateCentralItemDirectionInput!) {
    updateItemDirection(storeId: $storeId, input: $input) {
        __typename
        ... on CentralItemDirectionNode { id itemId directions priority }
        ... on CentralItemDirectionError { error { __typename description } }
    }
}"#;

const DELETE: &str = r#"mutation($storeId: String!, $input: String!) {
    deleteItemDirection(storeId: $storeId, id: $input) {
        __typename
        ... on DeleteResponse { id }
        ... on CentralItemDirectionError { error { __typename description } }
    }
}"#;

const LIST: &str = r#"query($storeId: String!, $input: String!) {
    itemDirections(storeId: $storeId, itemId: $input) { totalCount nodes { id priority } }
}"#;

async fn setup(db_name: &str) -> Settings {
    let (_, connection, _, settings) = setup_graphql_test(
        CentralItemDirectionQueries,
        CentralItemDirectionMutations,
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
async fn a_direction_is_added_changed_listed_and_deleted() {
    let settings = setup("central_item_direction_graphql_save").await;

    let added = run(
        &settings,
        INSERT,
        json!({ "id": "twice", "itemId": "para", "directions": "Twice a day", "priority": 2 }),
    )
    .await;
    assert_eq!(
        added["data"]["insertItemDirection"],
        json!({
            "__typename": "CentralItemDirectionNode",
            "id": "twice",
            "itemId": "para",
            "directions": "Twice a day",
            "priority": 2,
        }),
        "{added}"
    );
    run(
        &settings,
        INSERT,
        json!({ "id": "once", "itemId": "para", "directions": "Once a day", "priority": 1 }),
    )
    .await;
    let changed = run(&settings, UPDATE, json!({ "id": "twice", "priority": 0 })).await;
    assert_eq!(
        changed["data"]["updateItemDirection"]["directions"], "Twice a day",
        "{changed}"
    );

    let listed = run(&settings, LIST, json!("para")).await;
    assert_eq!(
        listed["data"]["itemDirections"],
        json!({
            "totalCount": 2,
            "nodes": [{ "id": "twice", "priority": 0 }, { "id": "once", "priority": 1 }],
        }),
        "{listed}"
    );

    let deleted = run(&settings, DELETE, json!("once")).await;
    assert_eq!(
        deleted["data"]["deleteItemDirection"],
        json!({ "__typename": "DeleteResponse", "id": "once" }),
        "{deleted}"
    );
    let listed = run(&settings, LIST, json!("para")).await;
    assert_eq!(listed["data"]["itemDirections"]["totalCount"], 1);
}

#[actix_rt::test]
async fn each_rule_has_its_own_error() {
    let settings = setup("central_item_direction_graphql_errors").await;
    let twice =
        json!({ "id": "twice", "itemId": "para", "directions": "Twice a day", "priority": 1 });
    run(&settings, INSERT, twice.clone()).await;

    for (operation, field, input, error) in [
        (INSERT, "insertItemDirection", twice, "RecordAlreadyExist"),
        (
            INSERT,
            "insertItemDirection",
            json!({ "id": "b", "itemId": "missing", "directions": "Once", "priority": 1 }),
            "CentralItemDoesNotExist",
        ),
        (
            UPDATE,
            "updateItemDirection",
            json!({ "id": "twice", "directions": " " }),
            "CentralItemDirectionTextRequired",
        ),
        (
            UPDATE,
            "updateItemDirection",
            json!({ "id": "missing" }),
            "RecordNotFound",
        ),
        (
            DELETE,
            "deleteItemDirection",
            json!("missing"),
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
