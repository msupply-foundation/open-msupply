use super::{CentralItemCategoryMutations, CentralItemCategoryQueries};
use graphql_core::test_helpers::{TestGraphqlSettings, run_test_gql_query, setup_graphql_test};
use repository::{ItemRow, ItemRowRepository, mock::MockDataInserts};
use serde_json::{Value, json};
use service::sync::CentralServerConfig;

type Settings = TestGraphqlSettings<CentralItemCategoryQueries, CentralItemCategoryMutations>;

const INSERT: &str = r#"mutation($storeId: String!, $input: InsertCentralCategoryInput!) {
    insertCategory(storeId: $storeId, input: $input) {
        __typename
        ... on CentralCategoryNode { id name description parentId isDeleted }
        ... on CentralCategoryError { error { __typename description } }
    }
}"#;

const UPDATE: &str = r#"mutation($storeId: String!, $input: UpdateCentralCategoryInput!) {
    updateCategory(storeId: $storeId, input: $input) {
        __typename
        ... on CentralCategoryNode { id name description parentId isDeleted }
        ... on CentralCategoryError { error { __typename description } }
    }
}"#;

const CATEGORIES: &str = r#"query($storeId: String!) {
    categories(storeId: $storeId) { totalCount nodes { id name isDeleted } }
}"#;

const ASSIGN: &str = r#"mutation($storeId: String!, $input: CentralItemCategoryInput!) {
    assignItemCategory(storeId: $storeId, input: $input) {
        __typename
        ... on CentralItemCategoryJoinNode { id itemId categoryId isDeleted }
        ... on CentralItemCategoryError { error { __typename description } }
    }
}"#;

const UNASSIGN: &str = r#"mutation($storeId: String!, $input: CentralItemCategoryInput!) {
    unassignItemCategory(storeId: $storeId, input: $input) {
        __typename
        ... on CentralItemCategoryJoinNode { id itemId categoryId isDeleted }
        ... on CentralItemCategoryError { error { __typename description } }
    }
}"#;

async fn setup(db_name: &str) -> Settings {
    let (_, connection, _, settings) = setup_graphql_test(
        CentralItemCategoryQueries,
        CentralItemCategoryMutations,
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
async fn a_category_is_added_changed_listed_and_given_items() {
    let settings = setup("central_item_category_graphql_save").await;

    let added = run(
        &settings,
        INSERT,
        json!({ "id": "drugs", "name": "Drugs", "description": "Medicines" }),
    )
    .await;
    assert_eq!(
        added["data"]["insertCategory"],
        json!({
            "__typename": "CentralCategoryNode",
            "id": "drugs",
            "name": "Drugs",
            "description": "Medicines",
            "parentId": null,
            "isDeleted": false,
        }),
        "{added}"
    );
    run(
        &settings,
        INSERT,
        json!({ "id": "tabs", "name": "Tablets", "parentId": "drugs" }),
    )
    .await;

    let changed = run(
        &settings,
        UPDATE,
        json!({ "id": "tabs", "parentId": { "value": null }, "isDeleted": true }),
    )
    .await;
    assert_eq!(
        changed["data"]["updateCategory"],
        json!({
            "__typename": "CentralCategoryNode",
            "id": "tabs",
            "name": "Tablets",
            "description": null,
            "parentId": null,
            "isDeleted": true,
        }),
        "{changed}"
    );

    let listed = run(&settings, CATEGORIES, json!(null)).await;
    assert_eq!(
        listed["data"]["categories"],
        json!({
            "totalCount": 2,
            "nodes": [
                { "id": "drugs", "name": "Drugs", "isDeleted": false },
                { "id": "tabs", "name": "Tablets", "isDeleted": true },
            ],
        }),
        "{listed}"
    );

    let join = json!({ "itemId": "para", "categoryId": "drugs" });
    let assigned = run(&settings, ASSIGN, join.clone()).await;
    assert_eq!(
        assigned["data"]["assignItemCategory"],
        json!({
            "__typename": "CentralItemCategoryJoinNode",
            "id": "para-drugs",
            "itemId": "para",
            "categoryId": "drugs",
            "isDeleted": false,
        }),
        "{assigned}"
    );
    let unassigned = run(&settings, UNASSIGN, join.clone()).await;
    assert_eq!(
        unassigned["data"]["unassignItemCategory"]["isDeleted"], true,
        "{unassigned}"
    );
}

#[actix_rt::test]
async fn each_rule_has_its_own_error() {
    let settings = setup("central_item_category_graphql_errors").await;
    let drugs = json!({ "id": "drugs", "name": "Drugs" });
    run(&settings, INSERT, drugs.clone()).await;
    run(&settings, INSERT, json!({ "id": "gone", "name": "Gone" })).await;
    run(
        &settings,
        UPDATE,
        json!({ "id": "gone", "isDeleted": true }),
    )
    .await;

    for (operation, field, input, error) in [
        (INSERT, "insertCategory", drugs, "RecordAlreadyExist"),
        (
            INSERT,
            "insertCategory",
            json!({ "id": "b", "name": " " }),
            "CentralCategoryNameRequired",
        ),
        (
            INSERT,
            "insertCategory",
            json!({ "id": "b", "name": "DRUGS" }),
            "UniqueValueViolation",
        ),
        (
            INSERT,
            "insertCategory",
            json!({ "id": "b", "name": "B", "parentId": "gone" }),
            "CentralCategoryParentDoesNotExist",
        ),
        (
            UPDATE,
            "updateCategory",
            json!({ "id": "drugs", "parentId": { "value": "drugs" } }),
            "CentralCategoryParentLoop",
        ),
        (
            UPDATE,
            "updateCategory",
            json!({ "id": "missing" }),
            "RecordNotFound",
        ),
        (
            ASSIGN,
            "assignItemCategory",
            json!({ "itemId": "missing", "categoryId": "drugs" }),
            "CentralItemDoesNotExist",
        ),
        (
            ASSIGN,
            "assignItemCategory",
            json!({ "itemId": "para", "categoryId": "gone" }),
            "CentralCategoryDoesNotExist",
        ),
        (
            UNASSIGN,
            "unassignItemCategory",
            json!({ "itemId": "para", "categoryId": "drugs" }),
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
