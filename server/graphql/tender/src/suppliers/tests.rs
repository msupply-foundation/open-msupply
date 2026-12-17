use chrono::{Duration, Utc};
use graphql_core::test_helpers::{
    TestGraphqlSettings, run_test_gql_query, setup_graphql_test_with_data,
};
use repository::{
    NameRow, NameRowRepository, NameRowType, NameStoreJoinRepository, NameStoreJoinRow,
    StorageConnection, TenderAdvertisingRoute, TenderLineRow, TenderLineRowRepository,
    TenderQuoteEvaluationOutcome, TenderQuoteRow, TenderQuoteRowRepository, TenderRow,
    TenderRowRepository, TenderSourcingType, TenderStatus, TenderSupplierAddedBy,
    TenderSupplierRow, TenderSupplierRowRepository, UserAccountRow,
    mock::{MockData, MockDataInserts, currency_a, mock_item_a, mock_store_a, mock_user_account_a},
};
use serde_json::{Value, json};
use service::sync::test_util_set_is_central_server;

use crate::{TenderMutations, TenderQueries};

/// With access control off, GraphQL tests act as this user.
const TEST_USER: &str = "dummy_user";

const SUPPLIER_A: &str = "gql_supplier_a";
const SUPPLIER_B: &str = "gql_supplier_b";
const SUPPLIER_ON_HOLD: &str = "gql_supplier_on_hold";
/// Store C's name, a supplier of store A in the mock data.
const SUPPLIER_STORE: &str = "name_store_c";
const CUSTOMER_ONLY: &str = "gql_customer_only";

async fn setup(
    db_name: &str,
) -> (
    StorageConnection,
    TestGraphqlSettings<TenderQueries, TenderMutations>,
) {
    let (_, connection, _, settings) = setup_graphql_test_with_data(
        TenderQueries::default(),
        TenderMutations::default(),
        db_name,
        MockDataInserts::all(),
        MockData {
            user_accounts: vec![UserAccountRow {
                id: TEST_USER.to_string(),
                username: TEST_USER.to_string(),
                ..Default::default()
            }],
            ..Default::default()
        },
    )
    .await;
    test_util_set_is_central_server(true);
    for (id, code, on_hold, is_supplier) in [
        (SUPPLIER_A, "GSUPA", false, true),
        (SUPPLIER_B, "GSUPB", false, true),
        (SUPPLIER_ON_HOLD, "GHOLD", true, true),
        (CUSTOMER_ONLY, "GCUST", false, false),
    ] {
        NameRowRepository::new(&connection)
            .upsert_one(&NameRow {
                id: id.to_string(),
                name: format!("Name {code}"),
                code: code.to_string(),
                r#type: NameRowType::Facility,
                is_supplier: true,
                is_customer: true,
                on_hold,
                email: Some(format!("{code}@example.com")),
                ..Default::default()
            })
            .unwrap();
        NameStoreJoinRepository::new(&connection)
            .upsert_one(&NameStoreJoinRow {
                id: format!("{id}_join"),
                name_id: id.to_string(),
                store_id: mock_store_a().id,
                name_is_customer: !is_supplier,
                name_is_supplier: is_supplier,
                visible: true,
            })
            .unwrap();
    }
    (connection, settings)
}

fn tender(
    connection: &StorageConnection,
    id: &str,
    number: i64,
    status: TenderStatus,
    sourcing_type: TenderSourcingType,
) {
    let now = Utc::now().naive_utc();
    let confirmed = status != TenderStatus::Planning;
    TenderRowRepository::new(connection)
        .upsert_one(&TenderRow {
            id: id.to_string(),
            store_id: mock_store_a().id,
            tender_number: number,
            status,
            sourcing_type,
            advertising_route: Some(TenderAdvertisingRoute::Other),
            created_datetime: now,
            created_by: mock_user_account_a().id,
            confirmed_datetime: confirmed.then_some(now),
            confirmed_by: confirmed.then(|| mock_user_account_a().id),
            finalised_datetime: (status == TenderStatus::Finalised).then_some(now),
            ..Default::default()
        })
        .unwrap();
}

fn invited(connection: &StorageConnection, id: &str, tender_id: &str, name_id: &str) {
    TenderSupplierRowRepository::new(connection)
        .upsert_one(&TenderSupplierRow {
            id: id.to_string(),
            tender_id: tender_id.to_string(),
            supplier_name_id: name_id.to_string(),
            added_by: TenderSupplierAddedBy::User,
            ..Default::default()
        })
        .unwrap();
}

async fn run(
    settings: &TestGraphqlSettings<TenderQueries, TenderMutations>,
    query: &str,
    variables: Value,
) -> Value {
    let response = run_test_gql_query(settings, query, &Some(variables), None).await;
    if let Some(errors) = response.get("errors") {
        panic!("Request failed: {errors:#}");
    }
    response["data"].clone()
}

const ROUTE: &str = r#"mutation route($storeId: String!, $input: UpdateTenderAdvertisingRouteInput!) {
    updateTenderAdvertisingRoute(storeId: $storeId, input: $input) {
        __typename
        ... on TenderNode { id advertisingRoute }
        ... on UpdateTenderAdvertisingRouteError { error { __typename description } }
    }
}"#;

#[actix_rt::test]
async fn advertising_route() {
    let (connection, settings) = setup("graphql_tender_advertising_route").await;
    let competitive = TenderSourcingType::Competitive;
    tender(
        &connection,
        "planning",
        1,
        TenderStatus::Planning,
        competitive,
    );
    tender(
        &connection,
        "confirmed",
        2,
        TenderStatus::Confirmed,
        competitive,
    );
    tender(
        &connection,
        "advertised",
        3,
        TenderStatus::Advertised,
        competitive,
    );

    let change = |tender_id: &str, route: &str| json!({ "storeId": mock_store_a().id, "input": { "tenderId": tender_id, "advertisingRoute": route } });
    // covers: OMS-REG-PRCM-SRC-01.2
    let data = run(&settings, ROUTE, change("planning", "OTHER")).await;
    assert_eq!(
        data["updateTenderAdvertisingRoute"],
        json!({ "__typename": "TenderNode", "id": "planning", "advertisingRoute": "OTHER" })
    );
    // covers: OMS-REG-PRCM-SRC-01.4
    let data = run(&settings, ROUTE, change("planning", "HSH")).await;
    assert_eq!(
        data["updateTenderAdvertisingRoute"]["error"]["__typename"],
        "NotConnectedToHsh"
    );
    // covers: OMS-REG-PRCM-SRC-01.24
    let data = run(&settings, ROUTE, change("confirmed", "OTHER")).await;
    assert_eq!(
        data["updateTenderAdvertisingRoute"]["error"]["__typename"],
        "AdvertisingRouteLocked"
    );
    // covers: OMS-REG-PRCM-SRC-01.10
    let data = run(&settings, ROUTE, change("advertised", "OTHER")).await;
    assert_eq!(
        data["updateTenderAdvertisingRoute"]["error"]["__typename"],
        "AdvertisingRouteLocked"
    );
    let data = run(&settings, ROUTE, change("missing", "OTHER")).await;
    assert_eq!(
        data["updateTenderAdvertisingRoute"]["error"]["__typename"],
        "RecordNotFound"
    );

    let data = run(
        &settings,
        r#"query hsh($storeId: String!) { tenderHshConnected(storeId: $storeId) }"#,
        json!({ "storeId": mock_store_a().id }),
    )
    .await;
    assert_eq!(data["tenderHshConnected"], false);
}

const INSERT: &str = r#"mutation invite($storeId: String!, $input: InsertTenderSuppliersInput!) {
    insertTenderSuppliers(storeId: $storeId, input: $input) {
        __typename
        ... on TenderSupplierConnector {
            totalCount
            nodes { id addedBy dateSent canBeRemoved supplier { code } }
        }
        ... on InsertTenderSuppliersError {
            error {
                __typename description
                ... on NotASupplierOfStore { nameId }
                ... on SupplierIsAStore { nameId }
                ... on SupplierIsOnHold { nameId }
                ... on SupplierAlreadyInvited { nameId }
            }
        }
    }
}"#;

fn invite(tender_id: &str, suppliers: &[(&str, &str)]) -> Value {
    let suppliers: Vec<Value> = suppliers
        .iter()
        .map(|(id, name_id)| json!({ "id": id, "nameId": name_id }))
        .collect();
    json!({ "storeId": mock_store_a().id, "input": { "tenderId": tender_id, "suppliers": suppliers } })
}

#[actix_rt::test]
async fn insert_tender_suppliers() {
    let (connection, settings) = setup("graphql_insert_tender_suppliers").await;
    tender(
        &connection,
        "planning",
        1,
        TenderStatus::Planning,
        TenderSourcingType::Competitive,
    );
    tender(
        &connection,
        "direct",
        2,
        TenderStatus::Planning,
        TenderSourcingType::DirectContracting,
    );
    tender(
        &connection,
        "finalised",
        3,
        TenderStatus::Finalised,
        TenderSourcingType::Competitive,
    );

    // covers: OMS-REG-PRCM-SRC-02.1
    let data = run(
        &settings,
        INSERT,
        invite("planning", &[("ts_a", SUPPLIER_A), ("ts_b", SUPPLIER_B)]),
    )
    .await;
    assert_eq!(
        data["insertTenderSuppliers"],
        json!({
            "__typename": "TenderSupplierConnector",
            "totalCount": 2,
            "nodes": [
                { "id": "ts_a", "addedBy": "USER", "dateSent": null, "canBeRemoved": true, "supplier": { "code": "GSUPA" } },
                { "id": "ts_b", "addedBy": "USER", "dateSent": null, "canBeRemoved": true, "supplier": { "code": "GSUPB" } },
            ]
        })
    );

    let error = |data: &Value| data["insertTenderSuppliers"]["error"].clone();
    for (variables, typename, name_id) in [
        (
            invite("planning", &[("ts_x", SUPPLIER_A)]),
            "SupplierAlreadyInvited",
            Some(SUPPLIER_A),
        ),
        (
            invite("planning", &[("ts_x", CUSTOMER_ONLY)]),
            "NotASupplierOfStore",
            Some(CUSTOMER_ONLY),
        ),
        (
            invite("planning", &[("ts_x", SUPPLIER_STORE)]),
            "SupplierIsAStore",
            Some(SUPPLIER_STORE),
        ),
        (
            invite("planning", &[("ts_x", SUPPLIER_ON_HOLD)]),
            "SupplierIsOnHold",
            Some(SUPPLIER_ON_HOLD),
        ),
        (
            invite("planning", &[("ts_a", SUPPLIER_ON_HOLD)]),
            "RecordAlreadyExist",
            None,
        ),
        (
            invite("direct", &[("d_a", SUPPLIER_A), ("d_b", SUPPLIER_B)]),
            "TooManySuppliersForDirectContracting",
            None,
        ),
        (
            invite("finalised", &[("f_a", SUPPLIER_A)]),
            "TenderIsFinalised",
            None,
        ),
        (
            invite("missing", &[("m_a", SUPPLIER_A)]),
            "RecordNotFound",
            None,
        ),
    ] {
        let data = run(&settings, INSERT, variables).await;
        assert_eq!(error(&data)["__typename"], typename, "{data}");
        if let Some(name_id) = name_id {
            assert_eq!(error(&data)["nameId"], name_id);
        }
    }
}

#[actix_rt::test]
async fn tender_suppliers_and_invitable_suppliers() {
    let (connection, settings) = setup("graphql_tender_suppliers_query").await;
    tender(
        &connection,
        "tender",
        1,
        TenderStatus::Evaluation,
        TenderSourcingType::Competitive,
    );
    TenderLineRowRepository::new(&connection)
        .upsert_one(&TenderLineRow {
            id: "line".to_string(),
            tender_id: "tender".to_string(),
            line_number: 1,
            item_id: mock_item_a().id,
            ..Default::default()
        })
        .unwrap();
    invited(&connection, "ts_a", "tender", SUPPLIER_A);
    invited(&connection, "ts_b", "tender", SUPPLIER_B);
    for (id, outcome, is_preferred) in [
        ("q1", TenderQuoteEvaluationOutcome::Acceptable, true),
        ("q2", TenderQuoteEvaluationOutcome::Disqualified, false),
        ("q3", TenderQuoteEvaluationOutcome::Acceptable, false),
    ] {
        TenderQuoteRowRepository::new(&connection)
            .upsert_one(&TenderQuoteRow {
                id: id.to_string(),
                tender_supplier_id: "ts_a".to_string(),
                tender_line_id: "line".to_string(),
                evaluation_outcome: outcome,
                is_preferred,
                offered_number_of_packs: 1.0,
                offered_pack_size: 1.0,
                price_per_pack: 1.0,
                currency_id: currency_a().id,
                ..Default::default()
            })
            .unwrap();
    }

    let query = r#"query suppliers($storeId: String!, $tenderId: String!) {
        tenderSuppliers(storeId: $storeId, tenderId: $tenderId) {
            __typename
            ... on TenderSupplierConnector {
                totalCount
                nodes {
                    id canBeRemoved
                    supplier { code name email }
                    counts { linesBid quotes preferred acceptable disqualified }
                }
            }
            ... on NodeError { error { __typename } }
        }
    }"#;
    let data = run(
        &settings,
        query,
        json!({ "storeId": mock_store_a().id, "tenderId": "tender" }),
    )
    .await;
    // covers: OMS-REG-PRCM-SRC-02.22
    // covers: OMS-REG-PRCM-SRC-02.23
    // covers: OMS-REG-PRCM-SRC-02.24
    // covers: OMS-REG-PRCM-SRC-02.25
    // covers: OMS-REG-PRCM-SRC-02.26
    assert_eq!(
        data["tenderSuppliers"],
        json!({
            "__typename": "TenderSupplierConnector",
            "totalCount": 2,
            "nodes": [
                {
                    "id": "ts_a", "canBeRemoved": false,
                    "supplier": { "code": "GSUPA", "name": "Name GSUPA", "email": "GSUPA@example.com" },
                    "counts": { "linesBid": 1, "quotes": 3, "preferred": 1, "acceptable": 2, "disqualified": 1 }
                },
                {
                    "id": "ts_b", "canBeRemoved": true,
                    "supplier": { "code": "GSUPB", "name": "Name GSUPB", "email": "GSUPB@example.com" },
                    "counts": { "linesBid": 0, "quotes": 0, "preferred": 0, "acceptable": 0, "disqualified": 0 }
                },
            ]
        })
    );
    let data = run(
        &settings,
        query,
        json!({ "storeId": mock_store_a().id, "tenderId": "missing" }),
    )
    .await;
    assert_eq!(
        data["tenderSuppliers"]["error"]["__typename"],
        "RecordNotFound"
    );

    let invitable = r#"query invitable($storeId: String!, $tenderId: String!, $filter: TenderInvitableSupplierFilterInput) {
        tenderInvitableSuppliers(storeId: $storeId, tenderId: $tenderId, filter: $filter) {
            __typename
            ... on TenderInvitableSupplierConnector { totalCount nodes { id } }
        }
    }"#;
    let data = run(
        &settings,
        invitable,
        json!({ "storeId": mock_store_a().id, "tenderId": "tender" }),
    )
    .await;
    let ids: Vec<String> = data["tenderInvitableSuppliers"]["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|node| node["id"].as_str().unwrap().to_string())
        .collect();
    assert_eq!(
        data["tenderInvitableSuppliers"]["totalCount"],
        ids.len() as u64
    );
    for excluded in [
        SUPPLIER_A,
        SUPPLIER_B,
        SUPPLIER_ON_HOLD,
        SUPPLIER_STORE,
        CUSTOMER_ONLY,
    ] {
        assert!(!ids.contains(&excluded.to_string()), "{excluded}");
    }
    // Store A's external supplier in the mock data.
    assert!(ids.contains(&"name_a".to_string()));

    let data = run(
        &settings,
        invitable,
        json!({
            "storeId": mock_store_a().id,
            "tenderId": "tender",
            "filter": { "codeOrName": { "like": "nonexistent" } }
        }),
    )
    .await;
    assert_eq!(data["tenderInvitableSuppliers"]["totalCount"], 0);

    // A custom-field key that isn't a supplier's is the caller's error.
    let response = run_test_gql_query(
        &settings,
        invitable,
        &Some(json!({
            "storeId": mock_store_a().id,
            "tenderId": "tender",
            "filter": { "dynamicFilter": { "And": [{ "CustomField": { "key": "not_a_key", "filter": { "Text": { "Like": "x" } } } }] } }
        })),
        None,
    )
    .await;
    assert!(response.get("errors").is_some(), "{response}");
}

const UPDATE: &str = r#"mutation update($storeId: String!, $input: UpdateTenderSupplierInput!) {
    updateTenderSupplier(storeId: $storeId, input: $input, timezoneOffset: 0) {
        __typename
        ... on TenderSupplierNode {
            id dateSent dateResponded supplierReference validUntilDate supplierComment notes
            supplier { code }
        }
        ... on UpdateTenderSupplierError { error { __typename description } }
    }
}"#;

#[actix_rt::test]
async fn update_tender_supplier() {
    let (connection, settings) = setup("graphql_update_tender_supplier").await;
    tender(
        &connection,
        "tender",
        1,
        TenderStatus::Advertised,
        TenderSourcingType::Competitive,
    );
    tender(
        &connection,
        "finalised",
        2,
        TenderStatus::Finalised,
        TenderSourcingType::Competitive,
    );
    invited(&connection, "ts_a", "tender", SUPPLIER_A);
    invited(&connection, "ts_f", "finalised", SUPPLIER_A);

    // The requests give UTC as the time zone today is counted in.
    let today = Utc::now().naive_utc().date();
    let day = |offset: i64| (today + Duration::days(offset)).to_string();
    let update = |input: Value| json!({ "storeId": mock_store_a().id, "input": input });

    // covers: OMS-REG-PRCM-SRC-03.1
    let data = run(
        &settings,
        UPDATE,
        update(json!({
            "id": "ts_a",
            "dateSent": { "value": day(-5) },
            "dateResponded": { "value": day(-1) },
            "supplierReference": { "value": "Q-1" },
            "validUntilDate": { "value": day(30) },
            "supplierComment": { "value": "Holds 30 days" },
            "notes": { "value": "Called" },
        })),
    )
    .await;
    assert_eq!(
        data["updateTenderSupplier"],
        json!({
            "__typename": "TenderSupplierNode", "id": "ts_a",
            "dateSent": day(-5), "dateResponded": day(-1), "supplierReference": "Q-1",
            "validUntilDate": day(30), "supplierComment": "Holds 30 days", "notes": "Called",
            "supplier": { "code": "GSUPA" }
        })
    );

    for (input, typename) in [
        (
            json!({ "id": "ts_a", "dateSent": { "value": day(1) } }),
            "DateSentInFuture",
        ),
        (
            json!({ "id": "ts_a", "dateResponded": { "value": day(1) } }),
            "DateRespondedInFuture",
        ),
        (
            json!({ "id": "ts_a", "dateResponded": { "value": day(-6) } }),
            "DateRespondedBeforeDateSent",
        ),
        (
            json!({ "id": "ts_a", "validUntilDate": { "value": day(-1) } }),
            "ValidUntilDateNotAfterResponse",
        ),
        (
            json!({ "id": "ts_f", "notes": { "value": "x" } }),
            "TenderIsFinalised",
        ),
        (
            json!({ "id": "missing", "notes": { "value": "x" } }),
            "RecordNotFound",
        ),
    ] {
        let data = run(&settings, UPDATE, update(input)).await;
        assert_eq!(
            data["updateTenderSupplier"]["error"]["__typename"], typename,
            "{data}"
        );
    }
}

#[actix_rt::test]
async fn delete_tender_suppliers() {
    let (connection, settings) = setup("graphql_delete_tender_suppliers").await;
    tender(
        &connection,
        "tender",
        1,
        TenderStatus::Advertised,
        TenderSourcingType::Competitive,
    );
    tender(
        &connection,
        "finalised",
        2,
        TenderStatus::Finalised,
        TenderSourcingType::Competitive,
    );
    invited(&connection, "plain", "tender", SUPPLIER_A);
    invited(&connection, "ts_f", "finalised", SUPPLIER_A);
    invited(&connection, "quoted", "tender", SUPPLIER_ON_HOLD);
    TenderLineRowRepository::new(&connection)
        .upsert_one(&TenderLineRow {
            id: "line".to_string(),
            tender_id: "tender".to_string(),
            line_number: 1,
            item_id: mock_item_a().id,
            ..Default::default()
        })
        .unwrap();
    TenderQuoteRowRepository::new(&connection)
        .upsert_one(&TenderQuoteRow {
            id: "quote".to_string(),
            tender_supplier_id: "quoted".to_string(),
            tender_line_id: "line".to_string(),
            currency_id: currency_a().id,
            ..Default::default()
        })
        .unwrap();
    TenderSupplierRowRepository::new(&connection)
        .upsert_one(&TenderSupplierRow {
            id: "from_hsh".to_string(),
            tender_id: "tender".to_string(),
            supplier_name_id: SUPPLIER_B.to_string(),
            added_by: TenderSupplierAddedBy::Hsh,
            ..Default::default()
        })
        .unwrap();

    let data = run(
        &settings,
        r#"mutation remove($storeId: String!, $ids: [String!]!) {
            deleteTenderSuppliers(storeId: $storeId, ids: $ids) {
                id
                response {
                    __typename
                    ... on DeleteResponse { id }
                    ... on DeleteTenderSupplierError { error { __typename description } }
                }
            }
        }"#,
        json!({ "storeId": mock_store_a().id, "ids": ["plain", "from_hsh", "ts_f", "missing", "quoted"] }),
    )
    .await;
    let results = data["deleteTenderSuppliers"].as_array().unwrap();
    let typename = |index: usize| {
        let response = &results[index]["response"];
        match response["__typename"].as_str().unwrap() {
            "DeleteResponse" => "DeleteResponse".to_string(),
            _ => response["error"]["__typename"]
                .as_str()
                .unwrap()
                .to_string(),
        }
    };
    // covers: OMS-REG-PRCM-SRC-02.11
    assert_eq!(typename(0), "DeleteResponse");
    assert_eq!(results[0]["id"], "plain");
    assert_eq!(results[0]["response"]["id"], "plain");
    // covers: OMS-REG-PRCM-SRC-02.13
    assert_eq!(typename(1), "TenderSupplierAddedByHsh");
    assert_eq!(typename(2), "TenderIsFinalised");
    assert_eq!(typename(3), "RecordNotFound");
    // covers: OMS-REG-PRCM-SRC-02.12
    assert_eq!(typename(4), "TenderSupplierHasQuotes");
    assert!(
        TenderSupplierRowRepository::new(&connection)
            .find_one_by_id_any_store("plain")
            .unwrap()
            .is_none()
    );
}
