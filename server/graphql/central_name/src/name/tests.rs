use super::{CentralNameMutations, CentralNameQueries};
use graphql_core::test_helpers::{TestGraphqlSettings, run_test_gql_query, setup_graphql_test};
use repository::mock::{MockDataInserts, mock_store_a, mock_store_b};
use serde_json::{Value, json};
use service::sync::{CentralServerConfig, test_util_set_is_central_server};

type Settings = TestGraphqlSettings<CentralNameQueries, CentralNameMutations>;

// Queries go into a JSON string as they are, so they hold no double quotes: the store is a
// variable.
const INSERT: &str = r#"mutation($storeId: String!, $input: InsertCentralNameInput!) {
    insertName(storeId: $storeId, input: $input) {
        __typename
        ... on CentralNameNode { id code name type isCustomer isSupplier phone isStore storeCount }
        ... on InsertCentralNameError { error { __typename description } }
    }
}"#;

const UPDATE: &str = r#"mutation($storeId: String!, $input: UpdateCentralNameInput!) {
    updateName(storeId: $storeId, input: $input) {
        __typename
        ... on CentralNameNode { id code name type isCustomer isSupplier phone isStore storeCount }
        ... on UpdateCentralNameError { error { __typename description } }
    }
}"#;

const DELETE: &str = r#"mutation($storeId: String!, $input: String!) {
    deleteName(storeId: $storeId, id: $input) {
        __typename
        ... on DeleteResponse { id }
        ... on DeleteCentralNameError { error { __typename description } }
    }
}"#;

const NAMES: &str = r#"query($storeId: String!, $input: CentralNameFilterInput) {
    names(storeId: $storeId, filter: $input, sort: { key: name, desc: true }) {
        totalCount
        nodes { id isSupplier storeCount deletedDatetime }
    }
}"#;

const NAME: &str = r#"query($storeId: String!, $input: String!) {
    name(storeId: $storeId, id: $input) { id isStore storeId }
}"#;

const SET_VISIBILITY: &str = r#"mutation($storeId: String!, $input: SetCentralNameVisibilityInput!) {
    setNameVisibility(storeId: $storeId, input: $input) {
        __typename
        ... on CentralNameStoreJoinConnector {
            totalCount
            nodes { storeId storeCode nameIsCustomer nameIsSupplier }
        }
        ... on CentralNameStoreJoinError { error { __typename description } }
    }
}"#;

const INSERT_JOIN: &str = r#"mutation($storeId: String!, $input: InsertCentralNameStoreJoinInput!) {
    insertNameStoreJoin(storeId: $storeId, input: $input) {
        __typename
        ... on CentralNameStoreJoinNode { id storeId nameIsCustomer nameIsSupplier }
        ... on CentralNameStoreJoinError { error { __typename description } }
    }
}"#;

const UPDATE_JOIN: &str = r#"mutation($storeId: String!, $input: UpdateCentralNameStoreJoinInput!) {
    updateNameStoreJoin(storeId: $storeId, input: $input) {
        __typename
        ... on CentralNameStoreJoinNode { id storeId nameIsCustomer nameIsSupplier }
        ... on CentralNameStoreJoinError { error { __typename description } }
    }
}"#;

const DELETE_JOIN: &str = r#"mutation($storeId: String!, $input: String!) {
    deleteNameStoreJoin(storeId: $storeId, id: $input) {
        __typename
        ... on DeleteResponse { id }
        ... on CentralNameStoreJoinError { error { __typename description } }
    }
}"#;

const NAME_STORES: &str = r#"query($storeId: String!, $input: String!) {
    nameStores(storeId: $storeId, nameId: $input) { totalCount nodes { storeId } }
}"#;

async fn setup(db_name: &str) -> Settings {
    let (_, _, _, settings) = setup_graphql_test(
        CentralNameQueries,
        CentralNameMutations,
        db_name,
        MockDataInserts::none().names().stores().currencies(),
    )
    .await;
    CentralServerConfig::set_standalone_central();
    settings
}

async fn run(settings: &Settings, operation: &str, input: Value) -> Value {
    let variables = json!({ "storeId": "store_a", "input": input });
    run_test_gql_query(settings, operation, &Some(variables), None).await
}

fn clinic() -> Value {
    json!({
        "id": "clinic",
        "code": "CL1",
        "name": "Clinic",
        "type": "FACILITY",
        "isCustomer": true,
        "phone": "123",
    })
}

#[actix_rt::test]
async fn a_name_is_added_changed_seen_by_stores_listed_and_deleted() {
    let settings = setup("central_name_graphql_save").await;

    let added = run(&settings, INSERT, clinic()).await;
    assert_eq!(
        added["data"]["insertName"],
        json!({
            "__typename": "CentralNameNode",
            "id": "clinic",
            "code": "CL1",
            "name": "Clinic",
            "type": "FACILITY",
            "isCustomer": true,
            "isSupplier": false,
            "phone": "123",
            "isStore": false,
            "storeCount": 0,
        }),
        "{added}"
    );

    // A field left out is kept, and one given as null is cleared.
    let changed = run(
        &settings,
        UPDATE,
        json!({ "id": "clinic", "isSupplier": true, "phone": { "value": null } }),
    )
    .await;
    assert_eq!(
        changed["data"]["updateName"],
        json!({
            "__typename": "CentralNameNode",
            "id": "clinic",
            "code": "CL1",
            "name": "Clinic",
            "type": "FACILITY",
            "isCustomer": true,
            "isSupplier": true,
            "phone": null,
            "isStore": false,
            "storeCount": 0,
        }),
        "{changed}"
    );

    let (store_a, store_b) = (mock_store_a().id, mock_store_b().id);
    let seen = run(
        &settings,
        SET_VISIBILITY,
        json!({ "nameId": "clinic", "storeIds": [store_a, store_b] }),
    )
    .await;
    let seen = &seen["data"]["setNameVisibility"];
    assert_eq!(seen["totalCount"], 2, "{seen}");
    assert_eq!(seen["nodes"][0]["nameIsCustomer"], true, "{seen}");
    assert_eq!(seen["nodes"][0]["nameIsSupplier"], true, "{seen}");

    let one_left = run(
        &settings,
        SET_VISIBILITY,
        json!({ "nameId": "clinic", "storeIds": [store_b] }),
    )
    .await;
    assert_eq!(
        one_left["data"]["setNameVisibility"]["totalCount"], 1,
        "{one_left}"
    );

    let added_join = run(
        &settings,
        INSERT_JOIN,
        json!({ "id": "join", "nameId": "clinic", "storeId": store_a, "nameIsSupplier": false }),
    )
    .await;
    assert_eq!(
        added_join["data"]["insertNameStoreJoin"],
        json!({
            "__typename": "CentralNameStoreJoinNode",
            "id": "join",
            "storeId": store_a,
            "nameIsCustomer": true,
            "nameIsSupplier": false,
        }),
        "{added_join}"
    );
    let changed_join = run(
        &settings,
        UPDATE_JOIN,
        json!({ "id": "join", "nameIsCustomer": false }),
    )
    .await;
    assert_eq!(
        changed_join["data"]["updateNameStoreJoin"]["nameIsCustomer"], false,
        "{changed_join}"
    );
    let stores = run(&settings, NAME_STORES, json!("clinic")).await;
    assert_eq!(stores["data"]["nameStores"]["totalCount"], 2, "{stores}");
    let removed = run(&settings, DELETE_JOIN, json!("join")).await;
    assert_eq!(
        removed["data"]["deleteNameStoreJoin"],
        json!({ "__typename": "DeleteResponse", "id": "join" }),
        "{removed}"
    );

    let listed = run(&settings, NAMES, json!({ "search": "cl1" })).await;
    assert_eq!(
        listed["data"]["names"],
        json!({
            "totalCount": 1,
            "nodes": [{ "id": "clinic", "isSupplier": true, "storeCount": 1, "deletedDatetime": null }],
        }),
        "{listed}"
    );
    let store_name = run(&settings, NAME, json!(mock_store_a().name_id)).await;
    assert_eq!(
        store_name["data"]["name"],
        json!({ "id": mock_store_a().name_id, "isStore": true, "storeId": store_a }),
        "{store_name}"
    );

    let deleted = run(&settings, DELETE, json!("clinic")).await;
    assert_eq!(
        deleted["data"]["deleteName"],
        json!({ "__typename": "DeleteResponse", "id": "clinic" }),
        "{deleted}"
    );
    let listed = run(
        &settings,
        NAMES,
        json!({ "search": "cl1", "isDeleted": true }),
    )
    .await;
    assert_eq!(listed["data"]["names"]["totalCount"], 1, "{listed}");
}

#[actix_rt::test]
async fn each_rule_has_its_own_error() {
    let settings = setup("central_name_graphql_errors").await;
    run(&settings, INSERT, clinic()).await;
    let with = |changes: Value| {
        let mut name = json!({ "id": "other", "code": "CL2", "name": "Other", "type": "FACILITY" });
        if let (Some(name), Some(changes)) = (name.as_object_mut(), changes.as_object()) {
            name.extend(changes.clone());
        }
        name
    };
    let store_name = mock_store_a().name_id;

    for (operation, field, input, error) in [
        (INSERT, "insertName", clinic(), "RecordAlreadyExist"),
        (
            INSERT,
            "insertName",
            with(json!({ "code": " " })),
            "CentralNameCodeRequired",
        ),
        (
            INSERT,
            "insertName",
            with(json!({ "name": "" })),
            "CentralNameNameRequired",
        ),
        (
            INSERT,
            "insertName",
            with(json!({ "code": "CL1" })),
            "UniqueValueViolation",
        ),
        (
            INSERT,
            "insertName",
            with(json!({ "code": "invad" })),
            "CentralNameProtected",
        ),
        (
            INSERT,
            "insertName",
            with(json!({ "customData": "{" })),
            "CentralNameInvalidCustomData",
        ),
        (
            INSERT,
            "insertName",
            with(json!({ "freightFactor": 0.0 })),
            "CentralNameFreightFactorBelowMinimum",
        ),
        (
            INSERT,
            "insertName",
            with(json!({ "type": "STORE" })),
            "CentralNameStoreType",
        ),
        (
            INSERT,
            "insertName",
            with(json!({ "supplyingStoreId": "nowhere" })),
            "CentralNameSupplyingStoreNotFound",
        ),
        (
            INSERT,
            "insertName",
            with(json!({ "currencyId": "nowhere" })),
            "CentralNameCurrencyNotFound",
        ),
        (
            UPDATE,
            "updateName",
            json!({ "id": "missing" }),
            "RecordNotFound",
        ),
        (
            UPDATE,
            "updateName",
            json!({ "id": store_name, "name": "Renamed" }),
            "CentralNameIsStore",
        ),
        (
            UPDATE,
            "updateName",
            json!({ "id": "clinic", "type": "STORE" }),
            "CentralNameStoreType",
        ),
        (
            UPDATE,
            "updateName",
            json!({ "id": "clinic", "code": "" }),
            "CentralNameCodeRequired",
        ),
        (DELETE, "deleteName", json!("missing"), "RecordNotFound"),
        (DELETE, "deleteName", json!(store_name), "CentralNameInUse"),
        (
            SET_VISIBILITY,
            "setNameVisibility",
            json!({ "nameId": "missing", "storeIds": [] }),
            "RecordNotFound",
        ),
        (
            SET_VISIBILITY,
            "setNameVisibility",
            json!({ "nameId": "clinic", "storeIds": ["nowhere"] }),
            "CentralNameStoresNotFound",
        ),
        (
            INSERT_JOIN,
            "insertNameStoreJoin",
            json!({ "id": "a", "nameId": "clinic", "storeId": mock_store_a().id }),
            "CentralNameStoreJoinNode",
        ),
        (
            INSERT_JOIN,
            "insertNameStoreJoin",
            json!({ "id": "a", "nameId": "clinic", "storeId": mock_store_b().id }),
            "RecordAlreadyExist",
        ),
        (
            INSERT_JOIN,
            "insertNameStoreJoin",
            json!({ "id": "b", "nameId": "clinic", "storeId": mock_store_a().id }),
            "CentralNameStoreJoinDuplicate",
        ),
        (
            UPDATE_JOIN,
            "updateNameStoreJoin",
            json!({ "id": "missing" }),
            "RecordNotFound",
        ),
        (
            DELETE_JOIN,
            "deleteNameStoreJoin",
            json!("missing"),
            "RecordNotFound",
        ),
        (DELETE, "deleteName", json!("clinic"), "DeleteResponse"),
        (
            INSERT_JOIN,
            "insertNameStoreJoin",
            json!({ "id": "b", "nameId": "clinic", "storeId": mock_store_b().id }),
            "CentralNameDeleted",
        ),
    ] {
        let result = run(&settings, operation, input.clone()).await;
        let typename = match &result["data"][field]["error"]["__typename"] {
            Value::Null => &result["data"][field]["__typename"],
            error => error,
        };
        assert_eq!(typename, error, "{input}: {result}");
    }
}

/// Central records come from legacy mSupply unless this server owns them, so every operation
/// is refused on a central server that doesn't.
#[actix_rt::test]
async fn only_a_central_server_that_owns_its_central_data_edits_names() {
    let settings = setup("central_name_graphql_not_standalone").await;
    test_util_set_is_central_server(true);

    for (operation, input) in [
        (INSERT, clinic()),
        (UPDATE, json!({ "id": "clinic" })),
        (DELETE, json!("clinic")),
        (NAMES, json!(null)),
        (NAME, json!("clinic")),
        (NAME_STORES, json!("clinic")),
        (
            SET_VISIBILITY,
            json!({ "nameId": "clinic", "storeIds": [] }),
        ),
        (
            INSERT_JOIN,
            json!({ "id": "a", "nameId": "clinic", "storeId": "store_a" }),
        ),
        (UPDATE_JOIN, json!({ "id": "a" })),
        (DELETE_JOIN, json!("a")),
    ] {
        let result = run(&settings, operation, input).await;
        assert_eq!(
            result["errors"][0]["extensions"]["details"],
            "Only available on standalone central servers",
            "{operation}: {result}"
        );
    }
}
