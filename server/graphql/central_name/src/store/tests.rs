use super::{CentralStoreMutations, CentralStoreQueries};
use graphql_core::test_helpers::{TestGraphqlSettings, run_test_gql_query, setup_graphql_test};
use repository::{SiteRow, SiteRowRepository, mock::MockDataInserts};
use serde_json::{Value, json};
use service::sync::{CentralServerConfig, test_util_set_is_central_server};

type Settings = TestGraphqlSettings<CentralStoreQueries, CentralStoreMutations>;

// Queries go into a JSON string as they are, so they hold no double quotes: the store is a
// variable.
const NODE: &str = "id code name siteId siteName storeMode isDisabled supplyingStoreId \
                    supplyingStoreCode supplyingStoreName";

fn insert() -> String {
    format!(
        r#"mutation($storeId: String!, $input: InsertCentralStoreInput!) {{
            insertStore(storeId: $storeId, input: $input) {{
                __typename
                ... on CentralStoreNode {{ {NODE} }}
                ... on InsertCentralStoreError {{ error {{ __typename description }} }}
            }}
        }}"#
    )
}

fn update() -> String {
    format!(
        r#"mutation($storeId: String!, $input: UpdateCentralStoreInput!) {{
            updateStore(storeId: $storeId, input: $input) {{
                __typename
                ... on CentralStoreNode {{ {NODE} }}
                ... on UpdateCentralStoreError {{ error {{ __typename description }} }}
            }}
        }}"#
    )
}

const STORES: &str = r#"query($storeId: String!) {
    stores(storeId: $storeId) { totalCount nodes { id code isDisabled } }
}"#;

const STORE: &str = r#"query($storeId: String!, $input: String!) {
    store(storeId: $storeId, id: $input) { id code name }
}"#;

async fn setup(db_name: &str) -> Settings {
    let (_, connection, _, settings) = setup_graphql_test(
        CentralStoreQueries,
        CentralStoreMutations,
        db_name,
        MockDataInserts::none().names().stores(),
    )
    .await;
    SiteRowRepository::new(&connection)
        .upsert(&SiteRow {
            id: 7,
            code: "S7".to_string(),
            name: "Site seven".to_string(),
            ..Default::default()
        })
        .unwrap();
    CentralServerConfig::set_standalone_central();
    settings
}

async fn run(settings: &Settings, operation: &str, input: Value) -> Value {
    let variables = json!({ "storeId": "store_a", "input": input });
    run_test_gql_query(settings, operation, &Some(variables), None).await
}

fn main_store() -> Value {
    json!({ "id": "main", "code": "MAIN", "name": "Main", "siteId": 7, "storeMode": "STORE" })
}

#[actix_rt::test]
async fn a_store_is_added_changed_and_listed() {
    let settings = setup("central_store_graphql_save").await;

    let added = run(&settings, &insert(), main_store()).await;
    assert_eq!(
        added["data"]["insertStore"],
        json!({
            "__typename": "CentralStoreNode",
            "id": "main",
            "code": "MAIN",
            "name": "Main",
            "siteId": 7,
            "siteName": "Site seven",
            "storeMode": "STORE",
            "isDisabled": false,
            "supplyingStoreId": null,
            "supplyingStoreCode": null,
            "supplyingStoreName": null,
        }),
        "{added}"
    );
    run(
        &settings,
        &insert(),
        json!({ "id": "ward", "code": "WARD", "name": "Ward", "siteId": 7, "storeMode": "DISPENSARY" }),
    )
    .await;

    let changed = run(
        &settings,
        &update(),
        json!({
            "id": "ward",
            "name": "Ward one",
            "isDisabled": true,
            "supplyingStoreId": { "value": "main" },
        }),
    )
    .await;
    assert_eq!(
        changed["data"]["updateStore"],
        json!({
            "__typename": "CentralStoreNode",
            "id": "ward",
            "code": "WARD",
            "name": "Ward one",
            "siteId": 7,
            "siteName": "Site seven",
            "storeMode": "DISPENSARY",
            "isDisabled": true,
            "supplyingStoreId": "main",
            "supplyingStoreCode": "MAIN",
            "supplyingStoreName": "Main",
        }),
        "{changed}"
    );

    let listed = run(&settings, STORES, json!(null)).await;
    let nodes = listed["data"]["stores"]["nodes"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    assert!(
        nodes.contains(&json!({ "id": "ward", "code": "WARD", "isDisabled": true })),
        "{listed}"
    );
    let one = run(&settings, STORE, json!("main")).await;
    assert_eq!(
        one["data"]["store"],
        json!({ "id": "main", "code": "MAIN", "name": "Main" }),
        "{one}"
    );
}

#[actix_rt::test]
async fn each_rule_has_its_own_error() {
    let settings = setup("central_store_graphql_errors").await;
    run(&settings, &insert(), main_store()).await;
    let with = |changes: Value| {
        let mut store = json!({ "id": "ward", "code": "WARD", "name": "Ward", "siteId": 7, "storeMode": "STORE" });
        if let (Some(store), Some(changes)) = (store.as_object_mut(), changes.as_object()) {
            store.extend(changes.clone());
        }
        store
    };

    for (operation, field, input, error) in [
        (insert(), "insertStore", main_store(), "RecordAlreadyExist"),
        (
            insert(),
            "insertStore",
            with(json!({ "code": "" })),
            "CentralStoreCodeRequired",
        ),
        (
            insert(),
            "insertStore",
            with(json!({ "name": " " })),
            "CentralStoreNameRequired",
        ),
        (
            insert(),
            "insertStore",
            with(json!({ "code": "MAIN" })),
            "UniqueValueViolation",
        ),
        (
            insert(),
            "insertStore",
            with(json!({ "code": "invad" })),
            "CentralStoreCodeReserved",
        ),
        (
            insert(),
            "insertStore",
            with(json!({ "nameId": "name_store_a" })),
            "CentralStoreNameAlreadyExists",
        ),
        (
            insert(),
            "insertStore",
            with(json!({ "siteId": 99 })),
            "CentralStoreSiteNotFound",
        ),
        (
            insert(),
            "insertStore",
            with(json!({ "supplyingStoreId": "nowhere" })),
            "CentralStoreSupplyingStoreNotFound",
        ),
        (
            insert(),
            "insertStore",
            with(json!({ "supplyingStoreId": "ward" })),
            "CentralStoreSuppliesItself",
        ),
        (
            update(),
            "updateStore",
            json!({ "id": "missing" }),
            "RecordNotFound",
        ),
        (
            update(),
            "updateStore",
            json!({ "id": "main", "code": " " }),
            "CentralStoreCodeRequired",
        ),
        (
            update(),
            "updateStore",
            json!({ "id": "main", "siteId": 99 }),
            "CentralStoreSiteNotFound",
        ),
        (
            update(),
            "updateStore",
            json!({ "id": "main", "supplyingStoreId": { "value": "main" } }),
            "CentralStoreSuppliesItself",
        ),
    ] {
        let result = run(&settings, &operation, input.clone()).await;
        assert_eq!(
            result["data"][field]["error"]["__typename"], error,
            "{input}: {result}"
        );
    }
}

/// Central records come from legacy mSupply unless this server owns them, so every operation
/// is refused on a central server that doesn't.
#[actix_rt::test]
async fn only_a_central_server_that_owns_its_central_data_edits_stores() {
    let settings = setup("central_store_graphql_not_standalone").await;
    test_util_set_is_central_server(true);

    for (operation, input) in [
        (insert(), main_store()),
        (update(), json!({ "id": "main" })),
        (STORES.to_string(), json!(null)),
        (STORE.to_string(), json!("main")),
    ] {
        let result = run(&settings, &operation, input).await;
        assert_eq!(
            result["errors"][0]["extensions"]["details"],
            "Only available on standalone central servers",
            "{operation}: {result}"
        );
    }
}
