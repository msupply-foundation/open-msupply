use std::sync::{Arc, RwLock};

use actix_web::{
    guard,
    web::{self, Data},
};
use async_graphql::{EmptySubscription, Schema};
use async_graphql_actix_web::{GraphQLRequest, GraphQLResponse};
use chrono::{Duration, Timelike, Utc};
use graphql_core::{
    auth_data_from_request,
    loader::{LoaderRegistry, get_loaders},
    test_helpers::{TestGraphqlSettings, run_test_gql_query, setup_graphql_test_with_data},
};
use repository::{
    InvoiceLineRow, InvoiceLineRowRepository, InvoiceLineType, InvoiceRow, InvoiceRowRepository,
    InvoiceStatus, InvoiceType, ItemRow, ItemRowRepository, MasterListLineRow,
    MasterListNameJoinRow, MasterListRow, PermissionType, StorageConnection, TenderLineRow,
    TenderLineRowRepository, TenderRow, TenderRowRepository, TenderSourcingType, TenderStatus,
    UserAccountRow, UserPermissionRow,
    mock::{
        MockData, MockDataInserts, common::FullMockMasterList, mock_item_a, mock_item_b,
        mock_name_a, mock_store_a, mock_user_account_a,
    },
};
use serde_json::{Value, json};
use service::{
    auth_data::AuthData, service_provider::ServiceProvider, session_store::SessionStore,
    sync::test_util_set_is_central_server,
};
use util::date_with_months_offset;

use crate::{TenderMutations, TenderQueries};

type Settings = TestGraphqlSettings<TenderQueries, TenderMutations>;

const HIDDEN_ITEM: &str = "graphql_tender_hidden_item";

/// A master list of store A's name holding items A and B, so both are visible in store A.
fn store_a_items() -> FullMockMasterList {
    let list_id = "graphql_tender_line_items";
    FullMockMasterList {
        master_list: MasterListRow {
            id: list_id.to_string(),
            name: list_id.to_string(),
            code: list_id.to_string(),
            is_active: true,
            ..Default::default()
        },
        joins: vec![MasterListNameJoinRow {
            id: list_id.to_string(),
            master_list_id: list_id.to_string(),
            name_id: mock_store_a().name_id,
        }],
        lines: [mock_item_a(), mock_item_b()]
            .iter()
            .map(|item| MasterListLineRow {
                id: format!("{list_id}_{}", item.id),
                item_id: item.id.clone(),
                master_list_id: list_id.to_string(),
                ..Default::default()
            })
            .collect(),
    }
}

fn user(id: &str) -> UserAccountRow {
    UserAccountRow {
        id: id.to_string(),
        username: id.to_string(),
        ..Default::default()
    }
}

fn grants(user_id: &str, permissions: &[PermissionType]) -> Vec<UserPermissionRow> {
    permissions
        .iter()
        .map(|permission| UserPermissionRow {
            id: format!("{user_id}_{permission:?}"),
            user_id: user_id.to_string(),
            store_id: Some(mock_store_a().id),
            permission: permission.clone(),
            context_id: None,
        })
        .collect()
}

async fn setup(db_name: &str) -> (StorageConnection, Settings) {
    use PermissionType::*;
    let (_, connection, _, settings) = setup_graphql_test_with_data(
        TenderQueries::default(),
        TenderMutations::default(),
        db_name,
        MockDataInserts::all(),
        MockData {
            user_accounts: vec![user("dummy_user"), user("viewer"), user("editor")],
            user_permissions: [
                grants("viewer", &[StoreAccess, TenderQuery]),
                grants("editor", &[StoreAccess, TenderQuery, TenderMutate]),
            ]
            .concat(),
            items: vec![ItemRow {
                id: HIDDEN_ITEM.to_string(),
                name: HIDDEN_ITEM.to_string(),
                code: HIDDEN_ITEM.to_string(),
                ..Default::default()
            }],
            full_master_lists: vec![store_a_items()],
            ..Default::default()
        },
    )
    .await;
    test_util_set_is_central_server(true);
    (connection, settings)
}

fn tender(connection: &StorageConnection, status: TenderStatus) {
    let now = Utc::now().naive_utc().with_nanosecond(0).unwrap();
    let confirmed = status != TenderStatus::Planning;
    TenderRowRepository::new(connection)
        .upsert_one(&TenderRow {
            id: "tender".to_string(),
            store_id: mock_store_a().id,
            tender_number: 1,
            status,
            sourcing_type: TenderSourcingType::Competitive,
            created_datetime: now,
            created_by: mock_user_account_a().id,
            confirmed_datetime: confirmed.then_some(now),
            finalised_datetime: (status == TenderStatus::Finalised).then_some(now),
            ..Default::default()
        })
        .unwrap();
}

fn seed_line(connection: &StorageConnection, id: &str, number: i64, item_id: &str) {
    TenderLineRowRepository::new(connection)
        .upsert_one(&TenderLineRow {
            id: id.to_string(),
            tender_id: "tender".to_string(),
            line_number: number,
            item_id: item_id.to_string(),
            ..Default::default()
        })
        .unwrap();
}

async fn run(settings: &Settings, query: &str, variables: Value) -> Value {
    let response = run_test_gql_query(settings, query, &Some(variables), None).await;
    if let Some(errors) = response.get("errors") {
        panic!("Request failed: {errors:#}");
    }
    response["data"].clone()
}

const LINE_FIELDS: &str = r#"
    id lineNumber itemId itemCode itemName unitName productSpecifications
    packSize numberOfPacks totalQuantity supplyConditions internalComment
    estimatedPricePerUnit isIncomplete isDuplicate duplicateLineNumbers
"#;

fn insert_query() -> String {
    format!(
        r#"mutation insert($storeId: String!, $input: InsertTenderLineInput!) {{
            insertTenderLine(storeId: $storeId, input: $input) {{
                __typename
                ... on TenderLineNode {{ {LINE_FIELDS} }}
                ... on InsertTenderLineError {{
                    error {{
                        __typename description
                        ... on TenderLineInvalidQuantity {{ problem }}
                    }}
                }}
            }}
        }}"#
    )
}

fn update_query() -> String {
    format!(
        r#"mutation update($storeId: String!, $input: UpdateTenderLineInput!) {{
            updateTenderLine(storeId: $storeId, input: $input) {{
                __typename
                ... on TenderLineNode {{ {LINE_FIELDS} }}
                ... on UpdateTenderLineError {{
                    error {{
                        __typename description
                        ... on TenderLineInvalidQuantity {{ problem }}
                    }}
                }}
            }}
        }}"#
    )
}

fn lines_query() -> String {
    format!(
        r#"query lines($storeId: String!, $tenderId: String!, $filter: TenderLineFilterInput) {{
            tenderLines(storeId: $storeId, tenderId: $tenderId, filter: $filter) {{
                __typename
                ... on TenderLineConnector {{ totalCount nodes {{ {LINE_FIELDS} }} }}
                ... on NodeError {{ error {{ __typename description }} }}
            }}
        }}"#
    )
}

#[actix_rt::test]
async fn graphql_tender_lines_insert_update_and_list() {
    let (connection, settings) = setup("graphql_tender_lines_insert_update_and_list").await;
    tender(&connection, TenderStatus::Planning);
    let store_id = mock_store_a().id;
    let insert = |input: Value| {
        let settings = &settings;
        let store_id = store_id.clone();
        async move {
            run(
                settings,
                &insert_query(),
                json!({ "storeId": store_id, "input": input }),
            )
            .await["insertTenderLine"]
                .clone()
        }
    };

    let added = insert(json!({
        "id": "line_1", "tenderId": "tender", "itemId": mock_item_a().id,
        "quantity": { "packSize": 10.0, "numberOfPacks": 3.0 },
        "supplyConditions": "Cold chain", "internalComment": "Check the budget",
        "estimatedPricePerUnit": 1.5,
    }))
    .await;
    assert_eq!(added["__typename"], "TenderLineNode");
    assert_eq!(added["lineNumber"], 1);
    assert_eq!(added["itemCode"], mock_item_a().code);
    assert_eq!(added["itemName"], mock_item_a().name);
    assert_eq!(added["totalQuantity"], 30.0);
    assert_eq!(added["numberOfPacks"], 3);
    assert_eq!(added["supplyConditions"], "Cold chain");
    assert_eq!(added["estimatedPricePerUnit"], 1.5);
    assert_eq!(added["isIncomplete"], false);

    let second = insert(json!({
        "id": "line_2", "tenderId": "tender", "itemId": mock_item_a().id,
    }))
    .await;
    assert_eq!(second["lineNumber"], 2);
    assert_eq!(second["isIncomplete"], true);
    assert_eq!(second["duplicateLineNumbers"], json!([1]));

    // Each rejection is its own type.
    let hidden =
        insert(json!({ "id": "line_x", "tenderId": "tender", "itemId": HIDDEN_ITEM })).await;
    assert_eq!(hidden["error"]["__typename"], "TenderLineItemNotVisible");
    let not_whole = insert(json!({
        "id": "line_x", "tenderId": "tender", "itemId": mock_item_b().id,
        "quantity": { "packSize": 10.0, "numberOfPacks": 1.5 },
    }))
    .await;
    assert_eq!(
        not_whole["error"]["__typename"],
        "TenderLineInvalidQuantity"
    );
    assert_eq!(not_whole["error"]["problem"], "NUMBER_OF_PACKS_NOT_WHOLE");
    let again =
        insert(json!({ "id": "line_1", "tenderId": "tender", "itemId": mock_item_b().id })).await;
    assert_eq!(again["error"]["__typename"], "RecordAlreadyExist");
    // covers: OMS-REG-PRCM-ITM-04.9
    let negative = insert(json!({
        "id": "line_x", "tenderId": "tender", "itemId": mock_item_b().id,
        "estimatedPricePerUnit": -1.0,
    }))
    .await;
    assert_eq!(
        negative["error"]["__typename"],
        "TenderLineNegativeEstimatedPrice"
    );

    // The list, its marks and its filters.
    let list = |filter: Value| {
        let settings = &settings;
        let store_id = store_id.clone();
        async move {
            run(
                settings,
                &lines_query(),
                json!({ "storeId": store_id, "tenderId": "tender", "filter": filter }),
            )
            .await["tenderLines"]
                .clone()
        }
    };
    insert(json!({
        "id": "line_3", "tenderId": "tender", "itemId": mock_item_b().id,
        "quantity": { "totalQuantity": 40.0 },
    }))
    .await;
    let all = list(Value::Null).await;
    assert_eq!(all["totalCount"], 3);
    let ids = |connector: &Value| {
        connector["nodes"]
            .as_array()
            .unwrap()
            .iter()
            .map(|node| node["id"].as_str().unwrap().to_string())
            .collect::<Vec<_>>()
    };
    assert_eq!(ids(&all), ["line_1", "line_2", "line_3"]);
    assert_eq!(
        ids(&list(json!({ "isIncomplete": true })).await),
        ["line_2"]
    );
    assert_eq!(
        ids(&list(json!({ "isDuplicate": true })).await),
        ["line_1", "line_2"]
    );
    assert_eq!(
        ids(&list(json!({ "codeOrName": "ITEM B" })).await),
        ["line_3"]
    );
    let missing = run(
        &settings,
        &lines_query(),
        json!({ "storeId": store_id, "tenderId": "no_tender" }),
    )
    .await;
    assert_eq!(missing["tenderLines"]["__typename"], "NodeError");

    // Changing a line.
    let update = |input: Value| {
        let settings = &settings;
        let store_id = store_id.clone();
        async move {
            run(
                settings,
                &update_query(),
                json!({ "storeId": store_id, "input": input }),
            )
            .await["updateTenderLine"]
                .clone()
        }
    };
    let changed = update(json!({
        "id": "line_2",
        "quantity": { "packSize": 5.0, "numberOfPacks": 4.0, "totalQuantity": 20.0 },
        "internalComment": { "value": "Urgent" },
    }))
    .await;
    assert_eq!(changed["__typename"], "TenderLineNode");
    assert_eq!(changed["totalQuantity"], 20.0);
    assert_eq!(changed["internalComment"], "Urgent");
    let unmatched = update(json!({
        "id": "line_2",
        "quantity": { "packSize": 5.0, "numberOfPacks": 4.0, "totalQuantity": 21.0 },
    }))
    .await;
    assert_eq!(
        unmatched["error"]["problem"],
        "TOTAL_QUANTITY_DOES_NOT_MATCH_PACKS"
    );
    // covers: OMS-REG-PRCM-ITM-04.9
    let negative = update(json!({
        "id": "line_2",
        "internalComment": { "value": "Not saved" },
        "estimatedPricePerUnit": { "value": -1.0 },
    }))
    .await;
    assert_eq!(
        negative["error"]["__typename"],
        "TenderLineNegativeEstimatedPrice"
    );
    let free = update(json!({ "id": "line_2", "estimatedPricePerUnit": { "value": 0.0 } })).await;
    assert_eq!(free["estimatedPricePerUnit"], 0.0);
    assert_eq!(free["internalComment"], "Urgent");
    let missing_line = update(json!({ "id": "nope" })).await;
    assert_eq!(missing_line["error"]["__typename"], "RecordNotFound");

    tender(&connection, TenderStatus::Confirmed);
    let late =
        insert(json!({ "id": "line_4", "tenderId": "tender", "itemId": mock_item_b().id })).await;
    assert_eq!(late["error"]["__typename"], "TenderNotInPlanning");
    let late_quantity =
        update(json!({ "id": "line_2", "quantity": { "totalQuantity": 7.0 } })).await;
    assert_eq!(late_quantity["error"]["__typename"], "TenderNotInPlanning");
    let comment =
        update(json!({ "id": "line_2", "internalComment": { "value": "Still editable" } })).await;
    assert_eq!(comment["internalComment"], "Still editable");

    tender(&connection, TenderStatus::Finalised);
    let finalised = update(json!({ "id": "line_2", "internalComment": { "value": "No" } })).await;
    assert_eq!(finalised["error"]["__typename"], "TenderIsFinalised");
}

#[actix_rt::test]
async fn graphql_tender_lines_delete_move_and_import() {
    let (connection, settings) = setup("graphql_tender_lines_delete_move_and_import").await;
    tender(&connection, TenderStatus::Planning);
    let store_id = mock_store_a().id;
    for (id, number) in [("l1", 1), ("l2", 2), ("l3", 3), ("l4", 4)] {
        seed_line(&connection, id, number, &mock_item_a().id);
    }

    let delete = r#"mutation delete($storeId: String!, $ids: [String!]!) {
        deleteTenderLines(storeId: $storeId, ids: $ids) {
            id
            response {
                __typename
                ... on DeleteResponse { id }
                ... on DeleteTenderLineError { error { __typename description } }
            }
        }
    }"#;
    let deleted = run(
        &settings,
        delete,
        json!({ "storeId": store_id, "ids": ["l2", "nope"] }),
    )
    .await;
    assert_eq!(
        deleted["deleteTenderLines"],
        json!([
            { "id": "l2", "response": { "__typename": "DeleteResponse", "id": "l2" } },
            { "id": "nope", "response": { "__typename": "DeleteTenderLineError", "error": {
                "__typename": "RecordNotFound", "description": "Record does not exist" } } },
        ])
    );

    let move_lines = r#"mutation move($storeId: String!, $input: MoveTenderLinesInput!) {
        moveTenderLines(storeId: $storeId, input: $input) {
            __typename
            ... on TenderLineConnector { nodes { id lineNumber } }
            ... on MoveTenderLinesError {
                error {
                    __typename
                    ... on TenderLineNumberOutOfRange { max }
                    ... on TenderLineNotOnTender { id }
                }
            }
        }
    }"#;
    let moved = run(
        &settings,
        move_lines,
        json!({ "storeId": store_id, "input": { "tenderId": "tender", "ids": ["l4"], "lineNumber": 1 } }),
    )
    .await;
    assert_eq!(
        moved["moveTenderLines"]["nodes"],
        json!([
            { "id": "l4", "lineNumber": 1 },
            { "id": "l1", "lineNumber": 2 },
            { "id": "l3", "lineNumber": 3 },
        ])
    );
    let out_of_range = run(
        &settings,
        move_lines,
        json!({ "storeId": store_id, "input": { "tenderId": "tender", "ids": ["l4", "l1"], "lineNumber": 3 } }),
    )
    .await;
    assert_eq!(
        out_of_range["moveTenderLines"]["error"],
        json!({ "__typename": "TenderLineNumberOutOfRange", "max": 2 })
    );
    let not_on_tender = run(
        &settings,
        move_lines,
        json!({ "storeId": store_id, "input": { "tenderId": "tender", "ids": ["l2"], "lineNumber": 1 } }),
    )
    .await;
    assert_eq!(
        not_on_tender["moveTenderLines"]["error"],
        json!({ "__typename": "TenderLineNotOnTender", "id": "l2" })
    );

    let import = r#"mutation import($storeId: String!, $input: ImportTenderLinesInput!) {
        importTenderLines(storeId: $storeId, input: $input) {
            __typename
            ... on TenderLineConnector { nodes { id lineNumber totalQuantity } }
            ... on ImportTenderLinesError {
                error {
                    __typename
                    ... on ImportTenderLineRejected {
                        index id error { __typename }
                    }
                }
            }
        }
    }"#;
    let rows = |second_item: &str| {
        json!({
            "tenderId": "tender",
            "fileName": "items.csv",
            "lines": [
                { "id": "r1", "itemId": mock_item_b().id, "quantity": { "packSize": 10.0, "numberOfPacks": 3.0 } },
                { "id": "r2", "itemId": second_item, "quantity": { "totalQuantity": 5.0 } },
            ]
        })
    };
    let rejected = run(
        &settings,
        import,
        json!({ "storeId": store_id, "input": rows(HIDDEN_ITEM) }),
    )
    .await;
    assert_eq!(
        rejected["importTenderLines"]["error"],
        json!({ "__typename": "ImportTenderLineRejected", "index": 1, "id": "r2",
                "error": { "__typename": "TenderLineItemNotVisible" } })
    );
    let imported = run(
        &settings,
        import,
        json!({ "storeId": store_id, "input": rows(&mock_item_a().id) }),
    )
    .await;
    assert_eq!(
        imported["importTenderLines"]["nodes"],
        json!([
            { "id": "r1", "lineNumber": 4, "totalQuantity": 30.0 },
            { "id": "r2", "lineNumber": 5, "totalQuantity": 5.0 },
        ])
    );

    tender(&connection, TenderStatus::Confirmed);
    let late = run(
        &settings,
        move_lines,
        json!({ "storeId": store_id, "input": { "tenderId": "tender", "ids": ["l1"], "lineNumber": 1 } }),
    )
    .await;
    assert_eq!(
        late["moveTenderLines"]["error"]["__typename"],
        "TenderNotInPlanning"
    );
    let late_delete = run(
        &settings,
        delete,
        json!({ "storeId": store_id, "ids": ["l1"] }),
    )
    .await;
    assert_eq!(
        late_delete["deleteTenderLines"][0]["response"]["error"]["__typename"],
        "TenderNotInPlanning"
    );
    let late_import = run(
        &settings,
        import,
        json!({ "storeId": store_id, "input": rows(&mock_item_a().id) }),
    )
    .await;
    assert_eq!(
        late_import["importTenderLines"]["error"]["__typename"],
        "TenderNotInPlanning"
    );
}

#[actix_rt::test]
async fn graphql_tender_estimated_costs_with_quantities() {
    let (connection, settings) = setup("graphql_tender_estimated_costs_with_quantities").await;
    tender(&connection, TenderStatus::Planning);
    TenderLineRowRepository::new(&connection)
        .upsert_one(&TenderLineRow {
            id: "line".to_string(),
            tender_id: "tender".to_string(),
            line_number: 1,
            item_id: mock_item_a().id,
            pack_size: Some(10.0),
            number_of_packs: Some(3),
            total_quantity: Some(30.0),
            estimated_price_per_unit: Some(2.0),
            ..Default::default()
        })
        .unwrap();

    let query = r#"query costs($storeId: String!, $input: TenderEstimatedCostsInput!) {
        tenderEstimatedCosts(storeId: $storeId, input: $input) {
            ... on TenderEstimatedCostsNode {
                totalCost hasEstimatedPrices linesWithoutPrice
                lines { packSize numberOfPacks totalQuantity pricePerUnit predictedPricePerPack predictedCost }
            }
        }
    }"#;
    let costs = run(
        &settings,
        query,
        json!({ "storeId": mock_store_a().id, "input": { "tenderId": "tender", "basis": "ESTIMATED_PRICE" } }),
    )
    .await;
    assert_eq!(
        costs["tenderEstimatedCosts"],
        json!({
            "totalCost": 60.0,
            "hasEstimatedPrices": true,
            "linesWithoutPrice": 0,
            "lines": [{
                "packSize": 10.0, "numberOfPacks": 3, "totalQuantity": 30.0,
                "pricePerUnit": 2.0, "predictedPricePerPack": 20.0, "predictedCost": 60.0,
            }],
        })
    );
}

async fn graphql(
    schema: Data<Schema<TenderQueries, TenderMutations, EmptySubscription>>,
    http_req: actix_web::HttpRequest,
    req: GraphQLRequest,
) -> GraphQLResponse {
    let user_data = auth_data_from_request(&http_req, "test");
    schema
        .execute(req.into_inner().data(user_data))
        .await
        .into()
}

/// Runs the request as the user, with access control on.
async fn run_as(settings: &Settings, user_id: &str, query: &str, variables: Value) -> Value {
    let connection_manager = settings.connection_manager.clone();
    let service_provider = Data::new(ServiceProvider::new(connection_manager.clone()));
    let loaders = get_loaders(&connection_manager, service_provider.clone()).await;
    let auth_data = Data::new(AuthData {
        session_store: Arc::new(RwLock::new(SessionStore::new())),
        cookie_suffix: "test".to_string(),
        no_ssl: true,
        debug_no_access_control: false,
    });
    let token = auth_data.session_store.write().unwrap().create(user_id);
    let schema = Schema::build(
        settings.queries.clone(),
        settings.mutations.clone(),
        EmptySubscription,
    )
    .data(Data::new(connection_manager))
    .data(Data::new(LoaderRegistry { loaders }))
    .data(service_provider)
    .data(auth_data)
    .data(Data::new(settings.settings.clone()))
    .finish();
    let app = actix_web::test::init_service(
        actix_web::App::new()
            .app_data(Data::new(schema))
            .service(web::resource("/graphql").guard(guard::Post()).to(graphql)),
    )
    .await;
    let request = actix_web::test::TestRequest::post()
        .uri("/graphql")
        .insert_header(("Authorization", format!("Bearer {token}")))
        .set_json(json!({ "query": query, "variables": variables }))
        .to_request();
    actix_web::test::call_and_read_body_json(&app, request).await
}

#[actix_rt::test]
async fn graphql_tender_line_changes_need_create_and_edit_tenders() {
    let (connection, settings) =
        setup("graphql_tender_line_changes_need_create_and_edit_tenders").await;
    tender(&connection, TenderStatus::Planning);
    let variables = |id: &str| {
        json!({
            "storeId": mock_store_a().id,
            "input": { "id": id, "tenderId": "tender", "itemId": mock_item_a().id },
        })
    };

    // covers: OMS-REG-PRCM-ITM-02.8
    let refused = run_as(&settings, "viewer", &insert_query(), variables("by_viewer")).await;
    assert_eq!(refused["errors"][0]["message"], "Forbidden");
    assert!(
        TenderLineRowRepository::new(&connection)
            .find_one_by_id_any_store("by_viewer")
            .unwrap()
            .is_none()
    );
    let added = run_as(&settings, "editor", &insert_query(), variables("by_editor")).await;
    assert_eq!(
        added["data"]["insertTenderLine"]["__typename"],
        "TenderLineNode"
    );

    // Viewing tenders is enough to see the lines.
    let listed = run_as(
        &settings,
        "viewer",
        &lines_query(),
        json!({ "storeId": mock_store_a().id, "tenderId": "tender" }),
    )
    .await;
    assert_eq!(listed["data"]["tenderLines"]["totalCount"], 1);
}

// covers: OMS-REG-PRCM-ITM-11.9
// covers: OMS-REG-PRCM-ITM-11.12
#[actix_rt::test]
async fn graphql_tender_item_history() {
    let (connection, settings) = setup("graphql_tender_item_history").await;
    let item_id = "graphql_tender_history_item";
    ItemRowRepository::new(&connection)
        .upsert_one(&ItemRow {
            id: item_id.to_string(),
            name: item_id.to_string(),
            code: item_id.to_string(),
            ..Default::default()
        })
        .unwrap();
    // One purchase, at midday UTC on the first of last month: in the later period and the last
    // 12 months whenever the test runs. Today is counted at UTC+12, where it's sometimes
    // already next month, which leaves the purchase in the same periods.
    let today_utc = Utc::now().naive_utc();
    let today = (today_utc + Duration::hours(12)).date();
    let last_month = date_with_months_offset(&today_utc.date(), -1);
    let received = last_month.and_hms_opt(12, 0, 0).unwrap();
    InvoiceRowRepository::new(&connection)
        .upsert_one(&InvoiceRow {
            id: "history_purchase".to_string(),
            store_id: mock_store_a().id,
            name_id: mock_name_a().id,
            r#type: InvoiceType::InboundShipment,
            status: InvoiceStatus::Verified,
            created_datetime: received,
            received_datetime: Some(received),
            verified_datetime: Some(received),
            currency_rate: 1.0,
            ..Default::default()
        })
        .unwrap();
    InvoiceLineRowRepository::new(&connection)
        .upsert_one(&InvoiceLineRow {
            id: "history_purchase_line".to_string(),
            invoice_id: "history_purchase".to_string(),
            item_id: item_id.to_string(),
            item_name: item_id.to_string(),
            item_code: item_id.to_string(),
            r#type: InvoiceLineType::StockIn,
            pack_size: 10.0,
            cost_price_per_pack: 25.0,
            number_of_packs: 4.0,
            ..Default::default()
        })
        .unwrap();

    let query = r#"query history($storeId: String!, $itemId: String!, $timezoneOffset: Int) {
        tenderItemHistory(storeId: $storeId, itemId: $itemId, timezoneOffset: $timezoneOffset) {
            lastPackSize lastPurchasePricePerUnit averagePricePerUnit12Months
            averageMonthlyConsumption usedLast12Months usedPrior12Months
            daysOutOfStockLast12Months daysOutOfStockPrior12Months
            last12MonthsStart prior12MonthsStart
        }
    }"#;
    let variables = json!({
        "storeId": mock_store_a().id,
        "itemId": item_id,
        "timezoneOffset": 12,
    });
    let history = run_as(&settings, "viewer", query, variables.clone()).await;
    // Held since last month and never used: zeros for the later period, no data for the
    // earlier one or the AMC.
    assert_eq!(
        history["data"]["tenderItemHistory"],
        json!({
            "lastPackSize": 10.0,
            "lastPurchasePricePerUnit": 2.5,
            "averagePricePerUnit12Months": 2.5,
            "averageMonthlyConsumption": null,
            "usedLast12Months": 0.0,
            "usedPrior12Months": null,
            "daysOutOfStockLast12Months": 0.0,
            "daysOutOfStockPrior12Months": null,
            "last12MonthsStart": date_with_months_offset(&today, -12).to_string(),
            "prior12MonthsStart": date_with_months_offset(&today, -24).to_string(),
        })
    );

    // Viewing tenders is needed to see it.
    let refused = run_as(&settings, "dummy_user", query, variables).await;
    assert_eq!(refused["errors"][0]["message"], "Forbidden");
}
