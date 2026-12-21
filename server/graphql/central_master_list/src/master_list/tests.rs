use super::{CentralMasterListMutations, CentralMasterListQueries};
use graphql_core::test_helpers::{TestGraphqlSettings, run_test_gql_query, setup_graphql_test};
use repository::mock::{
    MockDataInserts, mock_item_a, mock_item_b, mock_name_store_a, mock_store_a,
};
use serde_json::{Value, json};
use service::sync::{CentralServerConfig, test_util_set_is_central_server};

type Settings = TestGraphqlSettings<CentralMasterListQueries, CentralMasterListMutations>;

// Queries go into a JSON string as they are, so they hold no double quotes: the store and
// inputs are variables.
const LIST_FIELDS: &str = "id name code description isActive isDefaultPriceList discountPercentage isProgram lineCount nameCount";

fn insert_list() -> String {
    format!(
        r#"mutation($storeId: String!, $input: InsertCentralMasterListInput!) {{
            insertMasterList(storeId: $storeId, input: $input) {{
                __typename
                ... on CentralMasterListNode {{ {LIST_FIELDS} }}
                ... on InsertCentralMasterListError {{ error {{ __typename description }} }}
            }}
        }}"#
    )
}

fn update_list() -> String {
    format!(
        r#"mutation($storeId: String!, $input: UpdateCentralMasterListInput!) {{
            updateMasterList(storeId: $storeId, input: $input) {{
                __typename
                ... on CentralMasterListNode {{ {LIST_FIELDS} }}
                ... on UpdateCentralMasterListError {{ error {{ __typename description }} }}
            }}
        }}"#
    )
}

const LISTS: &str = r#"query($storeId: String!, $input: CentralMasterListFilterInput) {
    masterLists(storeId: $storeId, filter: $input) { totalCount nodes { id isActive lineCount nameCount } }
}"#;

const ONE_LIST: &str = r#"query($storeId: String!, $input: String!) {
    masterList(storeId: $storeId, id: $input) { id name }
}"#;

const LINE_FIELDS: &str = "id masterListId itemId itemCode itemName unit pricePerUnit";

fn insert_line() -> String {
    format!(
        r#"mutation($storeId: String!, $input: InsertCentralMasterListLineInput!) {{
            insertMasterListLine(storeId: $storeId, input: $input) {{
                __typename
                ... on CentralMasterListLineNode {{ {LINE_FIELDS} }}
                ... on InsertCentralMasterListLineError {{ error {{ __typename description }} }}
            }}
        }}"#
    )
}

fn update_line() -> String {
    format!(
        r#"mutation($storeId: String!, $input: UpdateCentralMasterListLineInput!) {{
            updateMasterListLine(storeId: $storeId, input: $input) {{
                __typename
                ... on CentralMasterListLineNode {{ {LINE_FIELDS} }}
                ... on UpdateCentralMasterListLineError {{ error {{ __typename description }} }}
            }}
        }}"#
    )
}

const DELETE_LINE: &str = r#"mutation($storeId: String!, $input: DeleteCentralMasterListLineInput!) {
    deleteMasterListLine(storeId: $storeId, input: $input) {
        __typename
        ... on DeleteResponse { id }
        ... on DeleteCentralMasterListLineError { error { __typename description } }
    }
}"#;

const LINES: &str = r#"query($storeId: String!, $input: String!) {
    masterListLines(
        storeId: $storeId,
        masterListId: $input,
        page: { first: 10 },
        sort: { key: code, desc: true }
    ) { totalCount nodes { itemId pricePerUnit } }
}"#;

const FILTERED_LINES: &str = r#"query($storeId: String!, $masterListId: String!, $input: CentralMasterListLineFilterInput) {
    masterListLines(storeId: $storeId, masterListId: $masterListId, filter: $input) {
        totalCount nodes { itemId }
    }
}"#;

const INSERT_JOIN: &str = r#"mutation($storeId: String!, $input: InsertCentralMasterListNameJoinInput!) {
    insertMasterListNameJoin(storeId: $storeId, input: $input) {
        __typename
        ... on CentralMasterListNameJoinNode { id masterListId nameId isStore storeId storeCode }
        ... on InsertCentralMasterListNameJoinError { error { __typename description } }
    }
}"#;

const DELETE_JOIN: &str = r#"mutation($storeId: String!, $input: DeleteCentralMasterListNameJoinInput!) {
    deleteMasterListNameJoin(storeId: $storeId, input: $input) {
        __typename
        ... on DeleteResponse { id }
        ... on DeleteCentralMasterListNameJoinError { error { __typename description } }
    }
}"#;

const JOINS: &str = r#"query($storeId: String!, $input: String!) {
    masterListNameJoins(storeId: $storeId, masterListId: $input) {
        totalCount nodes { id nameId nameCode nameName isStore storeId }
    }
}"#;

async fn setup(db_name: &str) -> Settings {
    let (_, _, _, settings) = setup_graphql_test(
        CentralMasterListQueries,
        CentralMasterListMutations,
        db_name,
        MockDataInserts::none().names().stores().units().items(),
    )
    .await;
    CentralServerConfig::set_standalone_central();
    settings
}

async fn run(settings: &Settings, operation: &str, input: Value) -> Value {
    run_with(settings, operation, json!({ "input": input })).await
}

/// With `variables` beside the store.
async fn run_with(settings: &Settings, operation: &str, mut variables: Value) -> Value {
    variables["storeId"] = json!("store_a");
    run_test_gql_query(settings, operation, &Some(variables), None).await
}

#[actix_rt::test]
async fn a_master_list_is_added_changed_and_listed() {
    let settings = setup("central_master_list_graphql_save").await;

    let added = run(
        &settings,
        &insert_list(),
        json!({ "id": "eml", "name": "Essential medicines", "code": "EML", "discountPercentage": 5.0 }),
    )
    .await;
    assert_eq!(
        added["data"]["insertMasterList"],
        json!({
            "__typename": "CentralMasterListNode",
            "id": "eml",
            "name": "Essential medicines",
            "code": "EML",
            "description": "",
            "isActive": true,
            "isDefaultPriceList": false,
            "discountPercentage": 5.0,
            "isProgram": false,
            "lineCount": 0,
            "nameCount": 0,
        }),
        "{added}"
    );

    // A field left out is kept, and one given as null is cleared.
    let changed = run(
        &settings,
        &update_list(),
        json!({ "id": "eml", "description": "Changed", "discountPercentage": { "value": null }, "isDefaultPriceList": true }),
    )
    .await;
    assert_eq!(
        changed["data"]["updateMasterList"],
        json!({
            "__typename": "CentralMasterListNode",
            "id": "eml",
            "name": "Essential medicines",
            "code": "EML",
            "description": "Changed",
            "isActive": true,
            "isDefaultPriceList": true,
            "discountPercentage": null,
            "isProgram": false,
            "lineCount": 0,
            "nameCount": 0,
        }),
        "{changed}"
    );

    // Its items.
    for (id, item_id) in [("line_a", mock_item_a().id), ("line_b", mock_item_b().id)] {
        let line = run(
            &settings,
            &insert_line(),
            json!({ "id": id, "masterListId": "eml", "itemId": item_id, "pricePerUnit": 2.5 }),
        )
        .await;
        assert_eq!(
            line["data"]["insertMasterListLine"]["__typename"], "CentralMasterListLineNode",
            "{line}"
        );
    }
    let priced = run(
        &settings,
        &update_line(),
        json!({ "id": "line_a", "pricePerUnit": { "value": 3.0 } }),
    )
    .await;
    assert_eq!(
        priced["data"]["updateMasterListLine"]["pricePerUnit"], 3.0,
        "{priced}"
    );
    assert_eq!(
        priced["data"]["updateMasterListLine"]["itemCode"],
        mock_item_a().code,
        "{priced}"
    );
    let lines = run(&settings, LINES, json!("eml")).await;
    let mut by_code_desc = [
        (mock_item_a().code, mock_item_a().id, 3.0),
        (mock_item_b().code, mock_item_b().id, 2.5),
    ];
    by_code_desc.sort_by(|a, b| b.0.to_lowercase().cmp(&a.0.to_lowercase()));
    assert_eq!(
        lines["data"]["masterListLines"],
        json!({
            "totalCount": 2,
            "nodes": by_code_desc
                .iter()
                .map(|(_, item_id, price)| json!({ "itemId": item_id, "pricePerUnit": price }))
                .collect::<Vec<_>>(),
        }),
        "{lines}"
    );
    let filtered = run_with(
        &settings,
        FILTERED_LINES,
        json!({ "masterListId": "eml", "input": { "itemCodeOrName": mock_item_a().code } }),
    )
    .await;
    assert_eq!(
        filtered["data"]["masterListLines"]["nodes"][0]["itemId"],
        mock_item_a().id,
        "{filtered}"
    );
    let deleted = run(&settings, DELETE_LINE, json!({ "id": "line_b" })).await;
    assert_eq!(
        deleted["data"]["deleteMasterListLine"],
        json!({ "__typename": "DeleteResponse", "id": "line_b" }),
        "{deleted}"
    );

    // The names it's given to.
    let joined = run(
        &settings,
        INSERT_JOIN,
        json!({ "id": "join_a", "masterListId": "eml", "nameId": mock_name_store_a().id }),
    )
    .await;
    assert_eq!(
        joined["data"]["insertMasterListNameJoin"],
        json!({
            "__typename": "CentralMasterListNameJoinNode",
            "id": "join_a",
            "masterListId": "eml",
            "nameId": mock_name_store_a().id,
            "isStore": true,
            "storeId": mock_store_a().id,
            "storeCode": mock_store_a().code,
        }),
        "{joined}"
    );
    let joins = run(&settings, JOINS, json!("eml")).await;
    assert_eq!(
        joins["data"]["masterListNameJoins"],
        json!({
            "totalCount": 1,
            "nodes": [{
                "id": "join_a",
                "nameId": mock_name_store_a().id,
                "nameCode": mock_name_store_a().code,
                "nameName": mock_name_store_a().name,
                "isStore": true,
                "storeId": mock_store_a().id,
            }],
        }),
        "{joins}"
    );

    // Listed with its counts, inactive too.
    run(
        &settings,
        &update_list(),
        json!({ "id": "eml", "isActive": false }),
    )
    .await;
    let listed = run(&settings, LISTS, json!(null)).await;
    assert_eq!(
        listed["data"]["masterLists"],
        json!({
            "totalCount": 1,
            "nodes": [{ "id": "eml", "isActive": false, "lineCount": 1, "nameCount": 1 }],
        }),
        "{listed}"
    );
    let active = run(&settings, LISTS, json!({ "isActive": true })).await;
    assert_eq!(active["data"]["masterLists"]["totalCount"], 0, "{active}");
    let one = run(&settings, ONE_LIST, json!("eml")).await;
    assert_eq!(
        one["data"]["masterList"],
        json!({ "id": "eml", "name": "Essential medicines" }),
        "{one}"
    );

    let unjoined = run(&settings, DELETE_JOIN, json!({ "id": "join_a" })).await;
    assert_eq!(
        unjoined["data"]["deleteMasterListNameJoin"],
        json!({ "__typename": "DeleteResponse", "id": "join_a" }),
        "{unjoined}"
    );
}

#[actix_rt::test]
async fn each_rule_has_its_own_error() {
    let settings = setup("central_master_list_graphql_errors").await;
    let eml = json!({ "id": "eml", "name": "Essential medicines", "code": "EML", "isDefaultPriceList": true });
    run(&settings, &insert_list(), eml.clone()).await;
    run(
        &settings,
        &insert_list(),
        json!({ "id": "clinic", "name": "Clinic" }),
    )
    .await;
    let line = json!({ "id": "line_a", "masterListId": "eml", "itemId": mock_item_a().id });
    run(&settings, &insert_line(), line.clone()).await;
    let join = json!({ "id": "join_a", "masterListId": "eml", "nameId": mock_name_store_a().id });
    run(&settings, INSERT_JOIN, join.clone()).await;

    let insert_list = insert_list();
    let update_list = update_list();
    let insert_line = insert_line();
    let update_line = update_line();
    let cases: Vec<(&str, &str, Value, &str)> = vec![
        // Lists
        (&insert_list, "insertMasterList", eml, "RecordAlreadyExist"),
        (
            &insert_list,
            "insertMasterList",
            json!({ "id": "blank", "name": " " }),
            "CentralMasterListNameRequired",
        ),
        (
            &insert_list,
            "insertMasterList",
            json!({ "id": "second", "name": "Essential medicines" }),
            "UniqueValueViolation",
        ),
        (
            &insert_list,
            "insertMasterList",
            json!({ "id": "second", "name": "Second", "code": "EML" }),
            "UniqueValueViolation",
        ),
        (
            &insert_list,
            "insertMasterList",
            json!({ "id": "second", "name": "Second", "discountPercentage": 120.0 }),
            "CentralMasterListDiscountOutOfRange",
        ),
        (
            &insert_list,
            "insertMasterList",
            json!({ "id": "second", "name": "Second", "isDefaultPriceList": true }),
            "CentralMasterListDefaultPriceListTaken",
        ),
        (
            &update_list,
            "updateMasterList",
            json!({ "id": "missing", "name": "Missing" }),
            "RecordNotFound",
        ),
        (
            &update_list,
            "updateMasterList",
            json!({ "id": "clinic", "name": "" }),
            "CentralMasterListNameRequired",
        ),
        (
            &update_list,
            "updateMasterList",
            json!({ "id": "clinic", "name": "Essential medicines" }),
            "UniqueValueViolation",
        ),
        (
            &update_list,
            "updateMasterList",
            json!({ "id": "clinic", "discountPercentage": { "value": -1.0 } }),
            "CentralMasterListDiscountOutOfRange",
        ),
        (
            &update_list,
            "updateMasterList",
            json!({ "id": "clinic", "isDefaultPriceList": true }),
            "CentralMasterListDefaultPriceListTaken",
        ),
        (
            &update_list,
            "updateMasterList",
            json!({ "id": "missing_program", "name": "Mine" }),
            "CentralMasterListProtected",
        ),
        // Lines
        (
            &insert_line,
            "insertMasterListLine",
            line,
            "RecordAlreadyExist",
        ),
        (
            &insert_line,
            "insertMasterListLine",
            json!({ "id": "line_b", "masterListId": "missing", "itemId": mock_item_a().id }),
            "CentralMasterListNotFound",
        ),
        (
            &insert_line,
            "insertMasterListLine",
            json!({ "id": "line_b", "masterListId": "eml", "itemId": "missing" }),
            "ForeignKeyError",
        ),
        (
            &insert_line,
            "insertMasterListLine",
            json!({ "id": "line_b", "masterListId": "eml", "itemId": mock_item_b().id, "pricePerUnit": -1.0 }),
            "CentralMasterListLineNegativePrice",
        ),
        (
            &insert_line,
            "insertMasterListLine",
            json!({ "id": "line_b", "masterListId": "eml", "itemId": mock_item_a().id }),
            "CentralMasterListLineDuplicate",
        ),
        (
            &insert_line,
            "insertMasterListLine",
            json!({ "id": "line_b", "masterListId": "missing_program", "itemId": mock_item_b().id }),
            "CentralMasterListProtected",
        ),
        (
            &update_line,
            "updateMasterListLine",
            json!({ "id": "missing" }),
            "RecordNotFound",
        ),
        (
            &update_line,
            "updateMasterListLine",
            json!({ "id": "line_a", "pricePerUnit": { "value": -1.0 } }),
            "CentralMasterListLineNegativePrice",
        ),
        (
            DELETE_LINE,
            "deleteMasterListLine",
            json!({ "id": "missing" }),
            "RecordNotFound",
        ),
        // Joins
        (
            INSERT_JOIN,
            "insertMasterListNameJoin",
            join,
            "RecordAlreadyExist",
        ),
        (
            INSERT_JOIN,
            "insertMasterListNameJoin",
            json!({ "id": "join_b", "masterListId": "missing", "nameId": mock_name_store_a().id }),
            "CentralMasterListNotFound",
        ),
        (
            INSERT_JOIN,
            "insertMasterListNameJoin",
            json!({ "id": "join_b", "masterListId": "eml", "nameId": "missing" }),
            "CentralMasterListNameNotFound",
        ),
        (
            INSERT_JOIN,
            "insertMasterListNameJoin",
            json!({ "id": "join_b", "masterListId": "eml", "nameId": mock_name_store_a().id }),
            "CentralMasterListNameJoinDuplicate",
        ),
        (
            DELETE_JOIN,
            "deleteMasterListNameJoin",
            json!({ "id": "missing" }),
            "RecordNotFound",
        ),
    ];
    for (operation, field, input, error) in cases {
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
async fn only_a_central_server_that_owns_its_central_data_edits_master_lists() {
    let settings = setup("central_master_list_graphql_not_standalone").await;
    test_util_set_is_central_server(true);

    for (operation, input) in [
        (insert_list(), json!({ "id": "eml", "name": "Essential" })),
        (update_list(), json!({ "id": "eml" })),
        (LISTS.to_string(), json!(null)),
        (ONE_LIST.to_string(), json!("eml")),
        (
            insert_line(),
            json!({ "id": "line", "masterListId": "eml", "itemId": mock_item_a().id }),
        ),
        (update_line(), json!({ "id": "line" })),
        (DELETE_LINE.to_string(), json!({ "id": "line" })),
        (LINES.to_string(), json!("eml")),
        (
            INSERT_JOIN.to_string(),
            json!({ "id": "join", "masterListId": "eml", "nameId": "name" }),
        ),
        (DELETE_JOIN.to_string(), json!({ "id": "join" })),
        (JOINS.to_string(), json!("eml")),
    ] {
        let result = run(&settings, &operation, input).await;
        assert_eq!(
            result["errors"][0]["extensions"]["details"],
            "Only available on standalone central servers",
            "{operation}: {result}"
        );
    }
}
