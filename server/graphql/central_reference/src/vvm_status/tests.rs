use super::{CentralVVMStatusMutations, CentralVVMStatusQueries};
use graphql_core::test_helpers::{TestGraphqlSettings, run_test_gql_query, setup_graphql_test};
use repository::{
    StorageConnection,
    mock::MockDataInserts,
    reason_option_row::{ReasonOptionRow, ReasonOptionRowRepository, ReasonOptionType},
};
use serde_json::{Value, json};
use service::sync::{CentralServerConfig, test_util_set_is_central_server};

type Settings = TestGraphqlSettings<CentralVVMStatusQueries, CentralVVMStatusMutations>;

// Queries go into a JSON string as they are, so they hold no double quotes: the store is a
// variable.
const INSERT: &str = r#"mutation($storeId: String!, $input: InsertCentralVVMStatusInput!) {
    insertVvmStatus(storeId: $storeId, input: $input) {
        __typename
        ... on CentralVVMStatusNode { id description code priority unusable reasonId isActive }
        ... on InsertCentralVVMStatusError { error { __typename description } }
    }
}"#;

const UPDATE: &str = r#"mutation($storeId: String!, $input: UpdateCentralVVMStatusInput!) {
    updateVvmStatus(storeId: $storeId, input: $input) {
        __typename
        ... on CentralVVMStatusNode { id description code priority unusable reasonId isActive }
        ... on UpdateCentralVVMStatusError { error { __typename description } }
    }
}"#;

const VVM_STATUSES: &str = r#"query($storeId: String!) {
    vvmStatuses(storeId: $storeId) { totalCount nodes { id code isActive } }
}"#;

async fn setup(db_name: &str) -> (StorageConnection, Settings) {
    let (_, connection, _, settings) = setup_graphql_test(
        CentralVVMStatusQueries,
        CentralVVMStatusMutations,
        db_name,
        MockDataInserts::none().names().stores(),
    )
    .await;
    CentralServerConfig::set_standalone_central();
    ReasonOptionRowRepository::new(&connection)
        .upsert_one(&ReasonOptionRow {
            id: "expired".to_string(),
            r#type: ReasonOptionType::ClosedVialWastage,
            is_active: true,
            reason: "VVM expired".to_string(),
        })
        .unwrap();
    (connection, settings)
}

async fn run(settings: &Settings, operation: &str, input: Value) -> Value {
    let variables = json!({ "storeId": "store_a", "input": input });
    run_test_gql_query(settings, operation, &Some(variables), None).await
}

fn status(id: &str, code: &str) -> Value {
    json!({ "id": id, "description": "Stage 1", "code": code, "priority": 1, "unusable": false })
}

#[actix_rt::test]
async fn a_vvm_status_is_added_changed_and_listed() {
    let (_, settings) = setup("central_vvm_status_graphql_save").await;

    let added = run(&settings, INSERT, status("vvm1", "VVM1")).await;
    assert_eq!(
        added["data"]["insertVvmStatus"],
        json!({
            "__typename": "CentralVVMStatusNode",
            "id": "vvm1",
            "description": "Stage 1",
            "code": "VVM1",
            "priority": 1,
            "unusable": false,
            "reasonId": null,
            "isActive": true,
        }),
        "{added}"
    );

    let changed = run(
        &settings,
        UPDATE,
        json!({ "id": "vvm1", "unusable": true, "reasonId": { "value": "expired" }, "isActive": false }),
    )
    .await;
    assert_eq!(
        changed["data"]["updateVvmStatus"],
        json!({
            "__typename": "CentralVVMStatusNode",
            "id": "vvm1",
            "description": "Stage 1",
            "code": "VVM1",
            "priority": 1,
            "unusable": true,
            "reasonId": "expired",
            "isActive": false,
        }),
        "{changed}"
    );

    let listed = run(&settings, VVM_STATUSES, json!(null)).await;
    assert_eq!(
        listed["data"]["vvmStatuses"],
        json!({ "totalCount": 1, "nodes": [{ "id": "vvm1", "code": "VVM1", "isActive": false }] }),
        "{listed}"
    );
}

#[actix_rt::test]
async fn each_rule_has_its_own_error() {
    let (_, settings) = setup("central_vvm_status_graphql_errors").await;
    run(&settings, INSERT, status("vvm1", "VVM1")).await;
    run(&settings, INSERT, status("vvm2", "VVM2")).await;

    for (operation, field, input, error) in [
        (
            INSERT,
            "insertVvmStatus",
            status("vvm1", "VVM1"),
            "RecordAlreadyExist",
        ),
        (
            INSERT,
            "insertVvmStatus",
            json!({ "id": "a", "description": " ", "code": "A", "priority": 1, "unusable": false }),
            "CentralVVMStatusDescriptionRequired",
        ),
        (
            INSERT,
            "insertVvmStatus",
            status("a", ""),
            "CentralVVMStatusCodeRequired",
        ),
        (
            INSERT,
            "insertVvmStatus",
            json!({ "id": "a", "description": "A", "code": "A", "priority": 1, "unusable": false, "reasonId": "missing" }),
            "CentralVVMStatusReasonNotFound",
        ),
        (
            INSERT,
            "insertVvmStatus",
            status("a", "VVM1"),
            "UniqueValueViolation",
        ),
        (
            UPDATE,
            "updateVvmStatus",
            json!({ "id": "missing" }),
            "RecordNotFound",
        ),
        (
            UPDATE,
            "updateVvmStatus",
            json!({ "id": "vvm2", "description": "" }),
            "CentralVVMStatusDescriptionRequired",
        ),
        (
            UPDATE,
            "updateVvmStatus",
            json!({ "id": "vvm2", "code": " " }),
            "CentralVVMStatusCodeRequired",
        ),
        (
            UPDATE,
            "updateVvmStatus",
            json!({ "id": "vvm2", "reasonId": { "value": "missing" } }),
            "CentralVVMStatusReasonNotFound",
        ),
        (
            UPDATE,
            "updateVvmStatus",
            json!({ "id": "vvm2", "code": "VVM1" }),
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
async fn only_a_central_server_that_owns_its_central_data_edits_vvm_statuses() {
    let (_, settings) = setup("central_vvm_status_graphql_not_standalone").await;
    test_util_set_is_central_server(true);

    for (operation, input) in [
        (INSERT, status("vvm1", "VVM1")),
        (UPDATE, json!({ "id": "vvm1" })),
        (VVM_STATUSES, json!(null)),
    ] {
        let result = run(&settings, operation, input).await;
        assert_eq!(
            result["errors"][0]["extensions"]["details"],
            "Only available on standalone central servers",
            "{operation}: {result}"
        );
    }
}
