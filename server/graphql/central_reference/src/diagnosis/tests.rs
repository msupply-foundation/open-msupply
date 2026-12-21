use super::{CentralDiagnosisMutations, CentralDiagnosisQueries};
use graphql_core::test_helpers::{TestGraphqlSettings, run_test_gql_query, setup_graphql_test};
use repository::{
    InvoiceRow, InvoiceRowRepository, StorageConnection,
    mock::{MockDataInserts, mock_outbound_shipment_a},
};
use serde_json::{Value, json};
use service::sync::{CentralServerConfig, test_util_set_is_central_server};

type Settings = TestGraphqlSettings<CentralDiagnosisQueries, CentralDiagnosisMutations>;

// Queries go into a JSON string as they are, so they hold no double quotes: the store is a
// variable.
const INSERT: &str = r#"mutation($storeId: String!, $input: InsertCentralDiagnosisInput!) {
    insertDiagnosis(storeId: $storeId, input: $input) {
        __typename
        ... on CentralDiagnosisNode { id code description notes validTill }
        ... on InsertCentralDiagnosisError { error { __typename description } }
    }
}"#;

const UPDATE: &str = r#"mutation($storeId: String!, $input: UpdateCentralDiagnosisInput!) {
    updateDiagnosis(storeId: $storeId, input: $input) {
        __typename
        ... on CentralDiagnosisNode { id code description notes validTill }
        ... on UpdateCentralDiagnosisError { error { __typename description } }
    }
}"#;

const DELETE: &str = r#"mutation($storeId: String!, $input: String!) {
    deleteDiagnosis(storeId: $storeId, id: $input) {
        __typename
        ... on DeleteResponse { id }
        ... on DeleteCentralDiagnosisError { error { __typename description } }
    }
}"#;

const DIAGNOSES: &str = r#"query($storeId: String!) {
    diagnoses(storeId: $storeId) { totalCount nodes { id code validTill } }
}"#;

async fn setup(db_name: &str) -> (StorageConnection, Settings) {
    let (_, connection, _, settings) = setup_graphql_test(
        CentralDiagnosisQueries,
        CentralDiagnosisMutations,
        db_name,
        MockDataInserts::all(),
    )
    .await;
    CentralServerConfig::set_standalone_central();
    (connection, settings)
}

async fn run(settings: &Settings, operation: &str, input: Value) -> Value {
    let variables = json!({ "storeId": "store_a", "input": input });
    run_test_gql_query(settings, operation, &Some(variables), None).await
}

fn diagnosis(id: &str, code: &str) -> Value {
    json!({ "id": id, "code": code, "description": "Malaria", "notes": "Unspecified" })
}

#[actix_rt::test]
async fn a_diagnosis_is_added_changed_listed_and_deleted() {
    let (_, settings) = setup("central_diagnosis_graphql_save").await;

    let added = run(&settings, INSERT, diagnosis("b54", "B54")).await;
    assert_eq!(
        added["data"]["insertDiagnosis"],
        json!({
            "__typename": "CentralDiagnosisNode",
            "id": "b54",
            "code": "B54",
            "description": "Malaria",
            "notes": "Unspecified",
            "validTill": null,
        }),
        "{added}"
    );

    // Ended, and its notes cleared.
    let changed = run(
        &settings,
        UPDATE,
        json!({ "id": "b54", "notes": { "value": null }, "validTill": { "value": "2026-01-01" } }),
    )
    .await;
    assert_eq!(
        changed["data"]["updateDiagnosis"],
        json!({
            "__typename": "CentralDiagnosisNode",
            "id": "b54",
            "code": "B54",
            "description": "Malaria",
            "notes": null,
            "validTill": "2026-01-01",
        }),
        "{changed}"
    );

    // Ended ones are listed too.
    let listed = run(&settings, DIAGNOSES, json!(null)).await;
    let b54 = listed["data"]["diagnoses"]["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .find(|node| node["id"] == "b54")
        .cloned();
    assert_eq!(
        b54,
        Some(json!({ "id": "b54", "code": "B54", "validTill": "2026-01-01" })),
        "{listed}"
    );

    let deleted = run(&settings, DELETE, json!("b54")).await;
    assert_eq!(
        deleted["data"]["deleteDiagnosis"],
        json!({ "__typename": "DeleteResponse", "id": "b54" }),
        "{deleted}"
    );
}

#[actix_rt::test]
async fn each_rule_has_its_own_error() {
    let (connection, settings) = setup("central_diagnosis_graphql_errors").await;
    run(&settings, INSERT, diagnosis("b54", "B54")).await;
    run(&settings, INSERT, diagnosis("a01", "A01")).await;
    InvoiceRowRepository::new(&connection)
        .upsert_one(&InvoiceRow {
            diagnosis_id: Some("b54".to_string()),
            ..mock_outbound_shipment_a()
        })
        .unwrap();

    for (operation, field, input, error) in [
        (
            INSERT,
            "insertDiagnosis",
            diagnosis("b54", "B54"),
            "RecordAlreadyExist",
        ),
        (
            INSERT,
            "insertDiagnosis",
            diagnosis("a", " "),
            "CentralDiagnosisCodeRequired",
        ),
        (
            INSERT,
            "insertDiagnosis",
            json!({ "id": "a", "code": "A02", "description": "" }),
            "CentralDiagnosisDescriptionRequired",
        ),
        (
            INSERT,
            "insertDiagnosis",
            diagnosis("a", "B54"),
            "UniqueValueViolation",
        ),
        (
            UPDATE,
            "updateDiagnosis",
            json!({ "id": "missing" }),
            "RecordNotFound",
        ),
        (
            UPDATE,
            "updateDiagnosis",
            json!({ "id": "a01", "code": "" }),
            "CentralDiagnosisCodeRequired",
        ),
        (
            UPDATE,
            "updateDiagnosis",
            json!({ "id": "a01", "description": " " }),
            "CentralDiagnosisDescriptionRequired",
        ),
        (
            UPDATE,
            "updateDiagnosis",
            json!({ "id": "a01", "code": "B54" }),
            "UniqueValueViolation",
        ),
        (
            DELETE,
            "deleteDiagnosis",
            json!("missing"),
            "RecordNotFound",
        ),
        (
            DELETE,
            "deleteDiagnosis",
            json!("b54"),
            "CentralDiagnosisInUse",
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
async fn only_a_central_server_that_owns_its_central_data_edits_diagnoses() {
    let (_, settings) = setup("central_diagnosis_graphql_not_standalone").await;
    test_util_set_is_central_server(true);

    for (operation, input) in [
        (INSERT, diagnosis("b54", "B54")),
        (UPDATE, json!({ "id": "b54" })),
        (DELETE, json!("b54")),
        (DIAGNOSES, json!(null)),
    ] {
        let result = run(&settings, operation, input).await;
        assert_eq!(
            result["errors"][0]["extensions"]["details"],
            "Only available on standalone central servers",
            "{operation}: {result}"
        );
    }
}
