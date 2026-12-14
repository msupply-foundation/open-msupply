use super::{CentralItemStoreJoinMutations, CentralItemStoreJoinQueries};
use graphql_core::test_helpers::{TestGraphqlSettings, run_test_gql_query, setup_graphql_test};
use repository::{
    ItemRow, ItemRowRepository, LocationRow, LocationRowRepository, mock::MockDataInserts,
};
use serde_json::{Value, json};
use service::sync::CentralServerConfig;

type Settings = TestGraphqlSettings<CentralItemStoreJoinQueries, CentralItemStoreJoinMutations>;

const NODE: &str = "id itemId storeId storeCode defaultSellPricePerPack margin ignoreForOrders
    defaultLocationId defaultLocationCode";

fn insert() -> String {
    format!(
        r#"mutation($storeId: String!, $input: InsertCentralItemStoreJoinInput!) {{
            insertItemStoreJoin(storeId: $storeId, input: $input) {{
                __typename
                ... on CentralItemStoreJoinNode {{ {NODE} }}
                ... on CentralItemStoreJoinError {{ error {{ __typename description }} }}
            }}
        }}"#
    )
}

fn update() -> String {
    format!(
        r#"mutation($storeId: String!, $input: UpdateCentralItemStoreJoinInput!) {{
            updateItemStoreJoin(storeId: $storeId, input: $input) {{
                __typename
                ... on CentralItemStoreJoinNode {{ {NODE} }}
                ... on CentralItemStoreJoinError {{ error {{ __typename description }} }}
            }}
        }}"#
    )
}

const DELETE: &str = r#"mutation($storeId: String!, $input: String!) {
    deleteItemStoreJoin(storeId: $storeId, id: $input) {
        __typename
        ... on DeleteResponse { id }
        ... on CentralItemStoreJoinError { error { __typename description } }
    }
}"#;

const LIST: &str = r#"query($storeId: String!, $input: String!) {
    itemStoreJoins(storeId: $storeId, itemId: $input) { totalCount nodes { id storeId } }
}"#;

async fn setup(db_name: &str) -> Settings {
    let (_, connection, _, settings) = setup_graphql_test(
        CentralItemStoreJoinQueries,
        CentralItemStoreJoinMutations,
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
    for (id, store_id) in [("shelf_a", "store_a"), ("shelf_b", "store_b")] {
        LocationRowRepository::new(&connection)
            .upsert_one(&LocationRow {
                id: id.to_string(),
                code: id.to_uppercase(),
                store_id: store_id.to_string(),
                ..Default::default()
            })
            .unwrap();
    }
    settings
}

async fn run(settings: &Settings, operation: &str, input: Value) -> Value {
    let variables = json!({ "storeId": "store_a", "input": input });
    run_test_gql_query(settings, operation, &Some(variables), None).await
}

fn in_store_b() -> Value {
    json!({
        "id": "para_b",
        "itemId": "para",
        "storeId": "store_b",
        "defaultSellPricePerPack": 2.5,
        "margin": 10.0,
        "ignoreForOrders": false,
        "defaultLocationId": "shelf_b",
    })
}

#[actix_rt::test]
async fn a_stores_settings_are_added_changed_listed_and_deleted() {
    let settings = setup("central_item_store_join_graphql_save").await;

    let added = run(&settings, &insert(), in_store_b()).await;
    let node = &added["data"]["insertItemStoreJoin"];
    assert_eq!(node["__typename"], "CentralItemStoreJoinNode", "{added}");
    assert_eq!(node["storeId"], "store_b");
    assert_eq!(node["defaultLocationCode"], "SHELF_B");

    // A field left out is kept, and one given as null is cleared.
    let changed = run(
        &settings,
        &update(),
        json!({ "id": "para_b", "ignoreForOrders": true, "defaultLocationId": { "value": null } }),
    )
    .await;
    let node = &changed["data"]["updateItemStoreJoin"];
    assert_eq!(node["ignoreForOrders"], true, "{changed}");
    assert_eq!(node["margin"], 10.0);
    assert_eq!(node["defaultLocationId"], Value::Null);
    assert_eq!(node["defaultLocationCode"], Value::Null);

    let listed = run(&settings, LIST, json!("para")).await;
    assert_eq!(
        listed["data"]["itemStoreJoins"],
        json!({ "totalCount": 1, "nodes": [{ "id": "para_b", "storeId": "store_b" }] }),
        "{listed}"
    );

    let deleted = run(&settings, DELETE, json!("para_b")).await;
    assert_eq!(
        deleted["data"]["deleteItemStoreJoin"],
        json!({ "__typename": "DeleteResponse", "id": "para_b" }),
        "{deleted}"
    );
    let listed = run(&settings, LIST, json!("para")).await;
    assert_eq!(listed["data"]["itemStoreJoins"]["totalCount"], 0);
}

#[actix_rt::test]
async fn each_rule_has_its_own_error() {
    let settings = setup("central_item_store_join_graphql_errors").await;
    run(&settings, &insert(), in_store_b()).await;
    let new = |changes: Value| {
        let mut join = in_store_b();
        join["id"] = json!("new");
        join["storeId"] = json!("store_a");
        join["defaultLocationId"] = json!("shelf_a");
        for (key, value) in changes.as_object().unwrap() {
            join[key] = value.clone();
        }
        join
    };

    for (operation, field, input, error) in [
        (
            insert(),
            "insertItemStoreJoin",
            in_store_b(),
            "RecordAlreadyExist",
        ),
        (
            insert(),
            "insertItemStoreJoin",
            new(json!({ "storeId": "store_b", "defaultLocationId": null })),
            "CentralItemStoreJoinDuplicate",
        ),
        (
            insert(),
            "insertItemStoreJoin",
            new(json!({ "itemId": "missing" })),
            "CentralItemDoesNotExist",
        ),
        (
            insert(),
            "insertItemStoreJoin",
            new(json!({ "storeId": "missing" })),
            "CentralItemStoreDoesNotExist",
        ),
        (
            insert(),
            "insertItemStoreJoin",
            new(json!({ "defaultLocationId": "missing" })),
            "CentralLocationDoesNotExist",
        ),
        (
            insert(),
            "insertItemStoreJoin",
            new(json!({ "defaultLocationId": "shelf_b" })),
            "CentralItemStoreJoinLocationInAnotherStore",
        ),
        (
            insert(),
            "insertItemStoreJoin",
            new(json!({ "defaultSellPricePerPack": -1.0 })),
            "CentralItemStoreJoinNegativePrice",
        ),
        (
            update(),
            "updateItemStoreJoin",
            json!({ "id": "missing" }),
            "RecordNotFound",
        ),
        (
            DELETE.to_string(),
            "deleteItemStoreJoin",
            json!("missing"),
            "RecordNotFound",
        ),
    ] {
        let result = run(&settings, &operation, input.clone()).await;
        assert_eq!(
            result["data"][field]["error"]["__typename"], error,
            "{input}: {result}"
        );
    }
}
