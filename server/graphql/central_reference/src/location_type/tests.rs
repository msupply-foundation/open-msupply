use super::{CentralLocationTypeMutations, CentralLocationTypeQueries};
use graphql_core::test_helpers::{TestGraphqlSettings, run_test_gql_query, setup_graphql_test};
use repository::{ItemRow, ItemRowRepository, mock::MockDataInserts};
use serde_json::{Value, json};
use service::sync::{CentralServerConfig, test_util_set_is_central_server};

type Settings = TestGraphqlSettings<CentralLocationTypeQueries, CentralLocationTypeMutations>;

// Queries go into a JSON string as they are, so they hold no double quotes: the store is a
// variable.
const INSERT: &str = r#"mutation($storeId: String!, $input: InsertCentralLocationTypeInput!) {
    insertLocationType(storeId: $storeId, input: $input) {
        __typename
        ... on CentralLocationTypeNode { id code name minTemperature maxTemperature }
        ... on InsertCentralLocationTypeError { error { __typename description } }
    }
}"#;

const UPDATE: &str = r#"mutation($storeId: String!, $input: UpdateCentralLocationTypeInput!) {
    updateLocationType(storeId: $storeId, input: $input) {
        __typename
        ... on CentralLocationTypeNode { id code name minTemperature maxTemperature }
        ... on UpdateCentralLocationTypeError { error { __typename description } }
    }
}"#;

const DELETE: &str = r#"mutation($storeId: String!, $input: String!) {
    deleteLocationType(storeId: $storeId, id: $input) {
        __typename
        ... on DeleteResponse { id }
        ... on DeleteCentralLocationTypeError { error { __typename description } }
    }
}"#;

const LOCATION_TYPES: &str = r#"query($storeId: String!) {
    locationTypes(storeId: $storeId) { totalCount nodes { id code } }
}"#;

async fn setup(db_name: &str) -> (repository::StorageConnection, Settings) {
    let (_, connection, _, settings) = setup_graphql_test(
        CentralLocationTypeQueries,
        CentralLocationTypeMutations,
        db_name,
        MockDataInserts::none().names().stores().items(),
    )
    .await;
    CentralServerConfig::set_standalone_central();
    (connection, settings)
}

async fn run(settings: &Settings, operation: &str, input: Value) -> Value {
    let variables = json!({ "storeId": "store_a", "input": input });
    run_test_gql_query(settings, operation, &Some(variables), None).await
}

fn cold(id: &str, code: &str) -> Value {
    json!({ "id": id, "code": code, "name": "Cold room", "minTemperature": 2.0, "maxTemperature": 8.0 })
}

#[actix_rt::test]
async fn a_location_type_is_added_changed_listed_and_deleted() {
    let (_, settings) = setup("central_location_type_graphql_save").await;

    let added = run(&settings, INSERT, cold("cold", "COLD")).await;
    assert_eq!(
        added["data"]["insertLocationType"],
        json!({
            "__typename": "CentralLocationTypeNode",
            "id": "cold",
            "code": "COLD",
            "name": "Cold room",
            "minTemperature": 2.0,
            "maxTemperature": 8.0,
        }),
        "{added}"
    );

    let changed = run(
        &settings,
        UPDATE,
        json!({ "id": "cold", "maxTemperature": 10.0 }),
    )
    .await;
    assert_eq!(
        changed["data"]["updateLocationType"],
        json!({
            "__typename": "CentralLocationTypeNode",
            "id": "cold",
            "code": "COLD",
            "name": "Cold room",
            "minTemperature": 2.0,
            "maxTemperature": 10.0,
        }),
        "{changed}"
    );

    // The mock items bring location types of their own.
    let listed = run(&settings, LOCATION_TYPES, json!(null)).await;
    let nodes = listed["data"]["locationTypes"]["nodes"].as_array().cloned();
    assert!(
        nodes.is_some_and(|nodes| nodes.contains(&json!({ "id": "cold", "code": "COLD" }))),
        "{listed}"
    );

    let deleted = run(&settings, DELETE, json!("cold")).await;
    assert_eq!(
        deleted["data"]["deleteLocationType"],
        json!({ "__typename": "DeleteResponse", "id": "cold" }),
        "{deleted}"
    );
}

#[actix_rt::test]
async fn each_rule_has_its_own_error() {
    let (connection, settings) = setup("central_location_type_graphql_errors").await;
    run(&settings, INSERT, cold("cold", "COLD")).await;
    run(&settings, INSERT, cold("frozen", "FROZEN")).await;
    ItemRowRepository::new(&connection)
        .upsert_one(&ItemRow {
            id: "vaccine".to_string(),
            restricted_location_type_id: Some("cold".to_string()),
            ..Default::default()
        })
        .unwrap();

    for (operation, field, input, error) in [
        (
            INSERT,
            "insertLocationType",
            cold("cold", "COLD"),
            "RecordAlreadyExist",
        ),
        (
            INSERT,
            "insertLocationType",
            cold("blank", " "),
            "CentralLocationTypeCodeRequired",
        ),
        (
            INSERT,
            "insertLocationType",
            json!({ "id": "a", "code": "A", "name": "", "minTemperature": 2.0, "maxTemperature": 8.0 }),
            "CentralLocationTypeNameRequired",
        ),
        (
            INSERT,
            "insertLocationType",
            json!({ "id": "a", "code": "A", "name": "A", "minTemperature": 8.0, "maxTemperature": 2.0 }),
            "CentralLocationTypeMaxBelowMin",
        ),
        (
            INSERT,
            "insertLocationType",
            cold("second", "COLD"),
            "UniqueValueViolation",
        ),
        (
            UPDATE,
            "updateLocationType",
            json!({ "id": "missing" }),
            "RecordNotFound",
        ),
        (
            UPDATE,
            "updateLocationType",
            json!({ "id": "frozen", "code": "" }),
            "CentralLocationTypeCodeRequired",
        ),
        (
            UPDATE,
            "updateLocationType",
            json!({ "id": "frozen", "name": " " }),
            "CentralLocationTypeNameRequired",
        ),
        (
            UPDATE,
            "updateLocationType",
            json!({ "id": "frozen", "minTemperature": 20.0 }),
            "CentralLocationTypeMaxBelowMin",
        ),
        (
            UPDATE,
            "updateLocationType",
            json!({ "id": "frozen", "code": "COLD" }),
            "UniqueValueViolation",
        ),
        (
            DELETE,
            "deleteLocationType",
            json!("missing"),
            "RecordNotFound",
        ),
        (
            DELETE,
            "deleteLocationType",
            json!("cold"),
            "CentralLocationTypeInUse",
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
async fn only_a_central_server_that_owns_its_central_data_edits_location_types() {
    let (_, settings) = setup("central_location_type_graphql_not_standalone").await;
    test_util_set_is_central_server(true);

    for (operation, input) in [
        (INSERT, cold("cold", "COLD")),
        (UPDATE, json!({ "id": "cold" })),
        (DELETE, json!("cold")),
        (LOCATION_TYPES, json!(null)),
    ] {
        let result = run(&settings, operation, input).await;
        assert_eq!(
            result["errors"][0]["extensions"]["details"],
            "Only available on standalone central servers",
            "{operation}: {result}"
        );
    }
}
