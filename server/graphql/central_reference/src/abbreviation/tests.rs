use super::{CentralAbbreviationMutations, CentralAbbreviationQueries};
use graphql_core::test_helpers::{TestGraphqlSettings, run_test_gql_query, setup_graphql_test};
use repository::mock::MockDataInserts;
use serde_json::{Value, json};
use service::sync::{CentralServerConfig, test_util_set_is_central_server};

type Settings = TestGraphqlSettings<CentralAbbreviationQueries, CentralAbbreviationMutations>;

// Queries go into a JSON string as they are, so they hold no double quotes: the store is a
// variable.
const INSERT: &str = r#"mutation($storeId: String!, $input: InsertCentralAbbreviationInput!) {
    insertAbbreviation(storeId: $storeId, input: $input) {
        __typename
        ... on CentralAbbreviationNode { id text expansion }
        ... on InsertCentralAbbreviationError { error { __typename description } }
    }
}"#;

const UPDATE: &str = r#"mutation($storeId: String!, $input: UpdateCentralAbbreviationInput!) {
    updateAbbreviation(storeId: $storeId, input: $input) {
        __typename
        ... on CentralAbbreviationNode { id text expansion }
        ... on UpdateCentralAbbreviationError { error { __typename description } }
    }
}"#;

const DELETE: &str = r#"mutation($storeId: String!, $input: String!) {
    deleteAbbreviation(storeId: $storeId, id: $input) {
        __typename
        ... on DeleteResponse { id }
        ... on DeleteCentralAbbreviationError { error { __typename description } }
    }
}"#;

const ABBREVIATIONS: &str = r#"query($storeId: String!) {
    abbreviations(storeId: $storeId) { totalCount nodes { id text expansion } }
}"#;

async fn setup(db_name: &str) -> Settings {
    let (_, _, _, settings) = setup_graphql_test(
        CentralAbbreviationQueries,
        CentralAbbreviationMutations,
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

fn abbreviation(id: &str, text: &str) -> Value {
    json!({ "id": id, "text": text, "expansion": "twice a day" })
}

#[actix_rt::test]
async fn an_abbreviation_is_added_changed_listed_and_deleted() {
    let settings = setup("central_abbreviation_graphql_save").await;

    let added = run(&settings, INSERT, abbreviation("bd", "bd")).await;
    assert_eq!(
        added["data"]["insertAbbreviation"],
        json!({
            "__typename": "CentralAbbreviationNode",
            "id": "bd",
            "text": "bd",
            "expansion": "twice a day",
        }),
        "{added}"
    );

    let changed = run(
        &settings,
        UPDATE,
        json!({ "id": "bd", "expansion": "two times a day" }),
    )
    .await;
    assert_eq!(
        changed["data"]["updateAbbreviation"],
        json!({
            "__typename": "CentralAbbreviationNode",
            "id": "bd",
            "text": "bd",
            "expansion": "two times a day",
        }),
        "{changed}"
    );

    let listed = run(&settings, ABBREVIATIONS, json!(null)).await;
    assert_eq!(
        listed["data"]["abbreviations"],
        json!({
            "totalCount": 1,
            "nodes": [{ "id": "bd", "text": "bd", "expansion": "two times a day" }],
        }),
        "{listed}"
    );

    let deleted = run(&settings, DELETE, json!("bd")).await;
    assert_eq!(
        deleted["data"]["deleteAbbreviation"],
        json!({ "__typename": "DeleteResponse", "id": "bd" }),
        "{deleted}"
    );
    let listed = run(&settings, ABBREVIATIONS, json!(null)).await;
    assert_eq!(listed["data"]["abbreviations"]["totalCount"], 0, "{listed}");
}

#[actix_rt::test]
async fn each_rule_has_its_own_error() {
    let settings = setup("central_abbreviation_graphql_errors").await;
    run(&settings, INSERT, abbreviation("bd", "bd")).await;
    run(&settings, INSERT, abbreviation("tds", "tds")).await;

    for (operation, field, input, error) in [
        (
            INSERT,
            "insertAbbreviation",
            abbreviation("bd", "bd"),
            "RecordAlreadyExist",
        ),
        (
            INSERT,
            "insertAbbreviation",
            abbreviation("a", " "),
            "CentralAbbreviationTextRequired",
        ),
        (
            INSERT,
            "insertAbbreviation",
            json!({ "id": "a", "text": "od", "expansion": "" }),
            "CentralAbbreviationExpansionRequired",
        ),
        (
            INSERT,
            "insertAbbreviation",
            abbreviation("a", "BD"),
            "UniqueValueViolation",
        ),
        (
            UPDATE,
            "updateAbbreviation",
            json!({ "id": "missing" }),
            "RecordNotFound",
        ),
        (
            UPDATE,
            "updateAbbreviation",
            json!({ "id": "tds", "text": "" }),
            "CentralAbbreviationTextRequired",
        ),
        (
            UPDATE,
            "updateAbbreviation",
            json!({ "id": "tds", "expansion": " " }),
            "CentralAbbreviationExpansionRequired",
        ),
        (
            UPDATE,
            "updateAbbreviation",
            json!({ "id": "tds", "text": "bd" }),
            "UniqueValueViolation",
        ),
        (
            DELETE,
            "deleteAbbreviation",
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

/// Central records come from legacy mSupply unless this server owns them, so every operation
/// is refused on a central server that doesn't.
#[actix_rt::test]
async fn only_a_central_server_that_owns_its_central_data_edits_abbreviations() {
    let settings = setup("central_abbreviation_graphql_not_standalone").await;
    test_util_set_is_central_server(true);

    for (operation, input) in [
        (INSERT, abbreviation("bd", "bd")),
        (UPDATE, json!({ "id": "bd" })),
        (DELETE, json!("bd")),
        (ABBREVIATIONS, json!(null)),
    ] {
        let result = run(&settings, operation, input).await;
        assert_eq!(
            result["errors"][0]["extensions"]["details"],
            "Only available on standalone central servers",
            "{operation}: {result}"
        );
    }
}
