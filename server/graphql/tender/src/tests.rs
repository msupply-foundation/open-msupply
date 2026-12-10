use std::sync::{Arc, RwLock};

use actix_web::web::Data;
use async_graphql::{EmptySubscription, Request, Schema, Variables};
use chrono::{Duration, Timelike, Utc};
use graphql_core::{
    RequestUserData,
    loader::{LoaderRegistry, get_loaders},
    test_helpers::{TestGraphqlSettings, run_test_gql_query, setup_graphql_test_with_data},
};
use repository::{
    ActivityLogRow, ActivityLogRowRepository, ActivityLogType, Incoterm, PermissionType,
    StorageConnection, TenderAdvertisingRoute, TenderDocumentPurpose, TenderDocumentRow,
    TenderDocumentRowRepository, TenderDocumentVersionRow, TenderDocumentVersionRowRepository,
    TenderRow, TenderRowRepository, TenderSourcingType, TenderStatus, TenderTerm, TenderWorkflow,
    UserAccountRow, UserPermissionRow,
    mock::{MockData, MockDataInserts, mock_store_a, mock_store_b, mock_user_account_a},
};
use serde_json::{Value, json};
use service::{
    auth_data::AuthData, service_provider::ServiceProvider, session_store::SessionStore,
    sync::test_util_set_is_central_server,
};

use crate::{TenderMutations, TenderQueries};

/// With access control off, GraphQL tests act as this user.
const TEST_USER: &str = "dummy_user";

fn user(id: &str) -> UserAccountRow {
    UserAccountRow {
        id: id.to_string(),
        username: id.to_string(),
        ..Default::default()
    }
}

fn grants(user_id: &str, store_id: &str, permissions: &[PermissionType]) -> Vec<UserPermissionRow> {
    permissions
        .iter()
        .map(|permission| UserPermissionRow {
            id: format!("{user_id}_{store_id}_{permission:?}"),
            user_id: user_id.to_string(),
            store_id: Some(store_id.to_string()),
            permission: permission.clone(),
            context_id: None,
        })
        .collect()
}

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
            user_accounts: vec![
                user(TEST_USER),
                user("no_tenders"),
                user("viewer"),
                user("editor"),
                user("approver"),
                user("other_store"),
            ],
            user_permissions: {
                use PermissionType::*;
                let store_a = mock_store_a().id;
                [
                    grants("no_tenders", &store_a, &[StoreAccess]),
                    grants("viewer", &store_a, &[StoreAccess, TenderQuery]),
                    grants(
                        "editor",
                        &store_a,
                        &[StoreAccess, TenderQuery, TenderMutate],
                    ),
                    grants(
                        "approver",
                        &store_a,
                        &[StoreAccess, TenderQuery, TenderMutate, TenderConfirm],
                    ),
                    grants(
                        "other_store",
                        &mock_store_b().id,
                        &[
                            StoreAccess,
                            TenderQuery,
                            TenderMutate,
                            TenderConfirm,
                            TenderQuoteQuery,
                            TenderQuoteMutate,
                            TenderContractQuery,
                        ],
                    ),
                ]
                .concat()
            },
            ..Default::default()
        },
    )
    .await;
    test_util_set_is_central_server(true);
    (connection, settings)
}

fn tender_row(id: &str, number: i64, status: TenderStatus) -> TenderRow {
    let now = Utc::now().naive_utc().with_nanosecond(0).unwrap();
    let confirmed = status != TenderStatus::Planning;
    TenderRow {
        id: id.to_string(),
        store_id: mock_store_a().id,
        tender_number: number,
        status,
        sourcing_type: TenderSourcingType::Competitive,
        created_datetime: now,
        created_by: mock_user_account_a().id,
        confirmed_datetime: confirmed.then_some(now),
        confirmed_by: confirmed.then(|| mock_user_account_a().id),
        finalised_datetime: (status == TenderStatus::Finalised).then_some(now),
        ..Default::default()
    }
}

fn log_confirmed(connection: &StorageConnection, tender_id: &str) {
    ActivityLogRowRepository::new(connection)
        .insert_one(&ActivityLogRow {
            id: format!("{tender_id}_confirmed"),
            r#type: ActivityLogType::TenderConfirmed,
            user_id: Some(mock_user_account_a().id),
            store_id: Some(mock_store_a().id),
            record_id: Some(tender_id.to_string()),
            datetime: Utc::now().naive_utc(),
            changed_to: None,
            changed_from: None,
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

#[track_caller]
fn forbidden(response: &Value) {
    assert_eq!(response["errors"][0]["message"], "Forbidden", "{response}");
}

/// Runs the request as the user, with access control on, and returns the whole response.
async fn run_as(
    settings: &TestGraphqlSettings<TenderQueries, TenderMutations>,
    user_id: &str,
    query: &str,
    variables: Value,
) -> Value {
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
    let request = Request::new(query)
        .variables(Variables::from_json(variables))
        .data(RequestUserData {
            auth_token: Some(token),
            override_user_id: None,
        });
    serde_json::to_value(schema.execute(request).await).unwrap()
}

const TENDER_FIELDS: &str = r#"
    id number status type sourcingType method incoterm workflow term description
    everConfirmed confirmGaps finaliseReasons attention
    statusHistory { status user { userId } }
    createdBy { userId }
"#;

#[actix_rt::test]
async fn insert_update_and_read_a_tender() {
    let (connection, settings) = setup("graphql_tender_insert_update_read").await;

    let insert = format!(
        r#"mutation insert($storeId: String!, $input: InsertTenderInput!) {{
            insertTender(storeId: $storeId, input: $input) {{
                __typename
                ... on TenderNode {{ {TENDER_FIELDS} }}
                ... on InsertTenderError {{ error {{ __typename description }} }}
            }}
        }}"#
    );
    let data = run(
        &settings,
        &insert,
        json!({
            "storeId": mock_store_a().id,
            "input": { "id": "new_tender", "description": "Bandages", "sourcingType": "COMPETITIVE", "method": "RFT" }
        }),
    )
    .await;
    let tender = &data["insertTender"];
    assert_eq!(tender["__typename"], "TenderNode");
    assert_eq!(tender["status"], "PLANNING");
    // covers: OMS-REG-PRCM-01.5
    assert_eq!(tender["type"], "SUPPLIES");
    assert_eq!(tender["method"], "RFT");
    assert_eq!(tender["workflow"], "STANDARD");
    assert_eq!(tender["everConfirmed"], false);
    assert_eq!(tender["createdBy"]["userId"], TEST_USER);
    assert_eq!(
        tender["confirmGaps"],
        json!([
            "INCOTERM",
            "ADVERTISEMENT_DATE",
            "RESPONSE_DEADLINE",
            "TERM",
            "NO_LINES",
            "NO_INVITED_SUPPLIER"
        ])
    );
    assert_eq!(
        tender["finaliseReasons"],
        json!(["DID_NOT_PROGRESS", "OTHER"])
    );
    assert_eq!(
        tender["statusHistory"],
        json!([{ "status": "PLANNING", "user": null }])
    );

    // A competitive tender needs a method.
    let data = run(
        &settings,
        &insert,
        json!({
            "storeId": mock_store_a().id,
            "input": { "id": "no_method", "sourcingType": "COMPETITIVE" }
        }),
    )
    .await;
    assert_eq!(
        data["insertTender"]["error"]["__typename"],
        "TenderMethodRequired"
    );

    let update = format!(
        r#"mutation update($storeId: String!, $input: UpdateTenderInput!) {{
            updateTender(storeId: $storeId, input: $input) {{
                __typename
                ... on TenderNode {{ {TENDER_FIELDS} plannedAdvertisementDatetime contractPeriodMonths }}
                ... on UpdateTenderError {{
                    error {{
                        __typename
                        description
                        ... on TenderFieldReadOnly {{ field }}
                    }}
                }}
            }}
        }}"#
    );
    let data = run(
        &settings,
        &update,
        json!({
            "storeId": mock_store_a().id,
            "input": {
                "id": "new_tender",
                "incoterm": { "value": "CIF" },
                "plannedAdvertisementDatetime": { "value": "2027-01-10T09:00:00+00:00" },
                "term": { "value": "CONTRACT_PERIOD" },
                "contractPeriodMonths": { "value": 24 },
            }
        }),
    )
    .await;
    let tender = &data["updateTender"];
    assert_eq!(tender["incoterm"], "CIF");
    assert_eq!(tender["term"], "CONTRACT_PERIOD");
    assert_eq!(tender["contractPeriodMonths"], 24);
    assert_eq!(
        tender["plannedAdvertisementDatetime"],
        "2027-01-10T09:00:00+00:00"
    );
    assert_eq!(
        tender["confirmGaps"],
        json!(["RESPONSE_DEADLINE", "NO_LINES", "NO_INVITED_SUPPLIER"])
    );

    // No term is a term of its own, and holds up nothing.
    let data = run(
        &settings,
        &update,
        json!({
            "storeId": mock_store_a().id,
            "input": { "id": "new_tender", "term": { "value": "NO_TERM" } }
        }),
    )
    .await;
    assert_eq!(data["updateTender"]["term"], "NO_TERM");
    assert_eq!(
        data["updateTender"]["confirmGaps"],
        json!(["RESPONSE_DEADLINE", "NO_LINES", "NO_INVITED_SUPPLIER"])
    );

    // Clearing a value.
    let data = run(
        &settings,
        &update,
        json!({
            "storeId": mock_store_a().id,
            "input": { "id": "new_tender", "incoterm": {} }
        }),
    )
    .await;
    assert_eq!(data["updateTender"]["incoterm"], Value::Null);

    // Once confirmed, a locked detail is rejected naming the field.
    let mut confirmed = TenderRowRepository::new(&connection)
        .find_one_by_id_any_store("new_tender")
        .unwrap()
        .unwrap();
    confirmed.status = TenderStatus::Confirmed;
    confirmed.confirmed_datetime = Some(Utc::now().naive_utc());
    confirmed.confirmed_by = Some(mock_user_account_a().id);
    TenderRowRepository::new(&connection)
        .upsert_one(&confirmed)
        .unwrap();
    let data = run(
        &settings,
        &update,
        json!({
            "storeId": mock_store_a().id,
            "input": { "id": "new_tender", "description": { "value": "Gauze" } }
        }),
    )
    .await;
    assert_eq!(
        data["updateTender"]["error"]["__typename"],
        "TenderFieldReadOnly"
    );
    assert_eq!(data["updateTender"]["error"]["field"], "DESCRIPTION");

    // The status history holds each status reached, with who confirmed it.
    let query = format!(
        r#"query tender($storeId: String!, $id: String!) {{
            tender(storeId: $storeId, id: $id) {{
                __typename
                ... on TenderNode {{ {TENDER_FIELDS} }}
                ... on NodeError {{ error {{ __typename }} }}
            }}
        }}"#
    );
    let data = run(
        &settings,
        &query,
        json!({ "storeId": mock_store_a().id, "id": "new_tender" }),
    )
    .await;
    assert_eq!(
        data["tender"]["statusHistory"],
        json!([
            { "status": "PLANNING", "user": null },
            { "status": "CONFIRMED", "user": { "userId": mock_user_account_a().id } },
        ])
    );

    let data = run(
        &settings,
        &query,
        json!({ "storeId": mock_store_a().id, "id": "does_not_exist" }),
    )
    .await;
    assert_eq!(data["tender"]["error"]["__typename"], "RecordNotFound");
}

/// An Incoterm, method, workflow or term outside its list never reaches the service: GraphQL
/// rejects the value as not one of the enum's.
#[actix_rt::test]
async fn values_outside_their_lists_are_rejected() {
    let (connection, settings) = setup("graphql_tender_values_outside_lists").await;
    TenderRowRepository::new(&connection)
        .upsert_one(&tender_row("planning", 1, TenderStatus::Planning))
        .unwrap();

    let update = r#"mutation update($storeId: String!, $input: UpdateTenderInput!) {
        updateTender(storeId: $storeId, input: $input) { __typename }
    }"#;

    // covers: OMS-REG-PRCM-PLN-01.15
    for (field, value) in [
        ("incoterm", json!({ "value": "XYZ" })),
        ("method", json!({ "value": "RFP" })),
        ("workflow", json!("FAST_TRACK")),
        ("term", json!({ "value": "FOREVER" })),
    ] {
        let response = run_test_gql_query(
            &settings,
            update,
            &Some(json!({
                "storeId": mock_store_a().id,
                "input": { "id": "planning", field: value }
            })),
            None,
        )
        .await;
        let errors = response["errors"]
            .as_array()
            .unwrap_or_else(|| panic!("{field} outside its list was accepted: {response}"));
        let bad_value = value.get("value").unwrap_or(&value).as_str().unwrap();
        assert!(
            errors[0]["message"].as_str().unwrap().contains(bad_value),
            "{field}: {response}"
        );
        assert!(
            response["data"].is_null(),
            "{field} outside its list ran the mutation: {response}"
        );
    }

    let tender = TenderRowRepository::new(&connection)
        .find_one_by_id_any_store("planning")
        .unwrap()
        .unwrap();
    assert_eq!(tender.incoterm, None::<Incoterm>);
    assert_eq!(tender.method, None);
    assert_eq!(tender.workflow, TenderWorkflow::Standard);
    assert_eq!(tender.term, None);
}

/// Every tender is Supplies: there is no type column, and no input that takes a type.
#[actix_rt::test]
async fn the_type_is_supplies_and_cannot_be_changed() {
    let (connection, settings) = setup("graphql_tender_type_is_supplies").await;

    // covers: OMS-REG-PRCM-PLN-01.14
    let data = run(
        &settings,
        r#"mutation insert($storeId: String!, $input: InsertTenderInput!) {
            insertTender(storeId: $storeId, input: $input) {
                ... on TenderNode { type }
            }
        }"#,
        json!({
            "storeId": mock_store_a().id,
            "input": { "id": "tender", "sourcingType": "COMPETITIVE", "method": "RFT" }
        }),
    )
    .await;
    assert_eq!(data["insertTender"]["type"], "SUPPLIES");

    let update = r#"mutation update($storeId: String!, $input: UpdateTenderInput!) {
        updateTender(storeId: $storeId, input: $input) {
            __typename
            ... on TenderNode { type description }
        }
    }"#;
    let data = run(
        &settings,
        update,
        json!({
            "storeId": mock_store_a().id,
            "input": { "id": "tender", "description": { "value": "Syringes" } }
        }),
    )
    .await;
    assert_eq!(data["updateTender"]["type"], "SUPPLIES");
    assert_eq!(data["updateTender"]["description"], "Syringes");

    // An update carrying a type is refused before it reaches the service, and changes nothing.
    let response = run_test_gql_query(
        &settings,
        update,
        &Some(json!({
            "storeId": mock_store_a().id,
            "input": { "id": "tender", "type": "SERVICES", "description": { "value": "Gauze" } }
        })),
        None,
    )
    .await;
    let errors = response["errors"]
        .as_array()
        .unwrap_or_else(|| panic!("an update carrying a type was accepted: {response}"));
    assert!(
        errors[0]["message"]
            .as_str()
            .unwrap()
            .contains(r#"unknown field "type""#),
        "{response}"
    );
    assert!(response["data"].is_null(), "{response}");
    let row = TenderRowRepository::new(&connection)
        .find_one_by_id_any_store("tender")
        .unwrap()
        .unwrap();
    assert_eq!(row.description.as_deref(), Some("Syringes"));

    let data = run(
        &settings,
        r#"mutation duplicate($storeId: String!, $ids: [String!]!) {
            duplicateTenders(storeId: $storeId, ids: $ids) {
                response { ... on TenderNode { id type } }
            }
        }"#,
        json!({ "storeId": mock_store_a().id, "ids": ["tender"] }),
    )
    .await;
    let copy = &data["duplicateTenders"][0]["response"];
    assert_ne!(copy["id"], "tender");
    assert_eq!(copy["type"], "SUPPLIES");
}

#[actix_rt::test]
async fn delete_and_duplicate_answer_for_each_tender() {
    let (connection, settings) = setup("graphql_tender_delete_duplicate").await;
    let repo = TenderRowRepository::new(&connection);
    repo.upsert_one(&tender_row("planning", 1, TenderStatus::Planning))
        .unwrap();
    repo.upsert_one(&tender_row("confirmed", 2, TenderStatus::Confirmed))
        .unwrap();
    // Returned to Planning after confirming: never deletable.
    repo.upsert_one(&tender_row("returned", 3, TenderStatus::Planning))
        .unwrap();
    log_confirmed(&connection, "confirmed");
    log_confirmed(&connection, "returned");

    let list = r#"query tenders($storeId: String!) {
        tenders(storeId: $storeId) {
            ... on TenderConnector { totalCount nodes { id everConfirmed } }
        }
    }"#;
    let data = run(&settings, list, json!({ "storeId": mock_store_a().id })).await;
    let ever_confirmed: Vec<(String, bool)> = data["tenders"]["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|node| {
            (
                node["id"].as_str().unwrap().to_string(),
                node["everConfirmed"].as_bool().unwrap(),
            )
        })
        .collect();
    assert_eq!(
        ever_confirmed,
        vec![
            ("returned".to_string(), true),
            ("confirmed".to_string(), true),
            ("planning".to_string(), false),
        ]
    );

    let duplicate = r#"mutation duplicate($storeId: String!, $ids: [String!]!) {
        duplicateTenders(storeId: $storeId, ids: $ids) {
            id
            response {
                __typename
                ... on TenderNode { status description }
                ... on DuplicateTenderError { error { __typename } }
            }
        }
    }"#;
    let data = run(
        &settings,
        duplicate,
        json!({ "storeId": mock_store_a().id, "ids": ["confirmed", "missing"] }),
    )
    .await;
    assert_eq!(data["duplicateTenders"][0]["id"], "confirmed");
    assert_eq!(
        data["duplicateTenders"][0]["response"]["status"],
        "PLANNING"
    );
    assert_eq!(data["duplicateTenders"][1]["id"], "missing");
    assert_eq!(
        data["duplicateTenders"][1]["response"]["error"]["__typename"],
        "RecordNotFound"
    );

    let delete = r#"mutation delete($storeId: String!, $ids: [String!]!) {
        deleteTenders(storeId: $storeId, ids: $ids) {
            id
            response {
                __typename
                ... on DeleteResponse { id }
                ... on DeleteTenderError { error { __typename description } }
            }
        }
    }"#;
    let data = run(
        &settings,
        delete,
        json!({
            "storeId": mock_store_a().id,
            "ids": ["planning", "confirmed", "returned", "missing"]
        }),
    )
    .await;
    let outcomes: Vec<(String, String)> = data["deleteTenders"]
        .as_array()
        .unwrap()
        .iter()
        .map(|result| {
            let response = &result["response"];
            let outcome = match response["__typename"].as_str().unwrap() {
                "DeleteResponse" => "deleted".to_string(),
                _ => response["error"]["__typename"]
                    .as_str()
                    .unwrap()
                    .to_string(),
            };
            (result["id"].as_str().unwrap().to_string(), outcome)
        })
        .collect();
    assert_eq!(
        outcomes,
        vec![
            ("planning".to_string(), "deleted".to_string()),
            ("confirmed".to_string(), "TenderNotInPlanning".to_string()),
            ("returned".to_string(), "TenderHasBeenConfirmed".to_string()),
            ("missing".to_string(), "RecordNotFound".to_string()),
        ]
    );
    assert_eq!(repo.find_one_by_id_any_store("planning").unwrap(), None);
}

#[actix_rt::test]
async fn finalise_takes_a_reason_that_fits_the_status() {
    let (connection, settings) = setup("graphql_tender_finalise").await;
    TenderRowRepository::new(&connection)
        .upsert_one(&tender_row("advertised", 1, TenderStatus::Advertised))
        .unwrap();

    let finalise = r#"mutation finalise($storeId: String!, $input: FinaliseTenderInput!) {
        finaliseTender(storeId: $storeId, input: $input) {
            __typename
            ... on TenderNode { status finaliseReason finaliseComment finaliseReasons finalisedDatetime }
            ... on FinaliseTenderError { error { __typename } }
        }
    }"#;
    let attempt = |input: Value| {
        run(
            &settings,
            finalise,
            json!({ "storeId": mock_store_a().id, "input": input }),
        )
    };

    let data = attempt(json!({ "id": "advertised", "reason": "DID_NOT_PROGRESS" })).await;
    assert_eq!(
        data["finaliseTender"]["error"]["__typename"],
        "FinaliseReasonNotAllowedAtStatus"
    );
    let data = attempt(json!({ "id": "advertised", "reason": "OTHER" })).await;
    assert_eq!(
        data["finaliseTender"]["error"]["__typename"],
        "FinaliseCommentRequiredForOther"
    );

    let data =
        attempt(json!({ "id": "advertised", "reason": "OTHER", "comment": "Budget cut" })).await;
    let tender = &data["finaliseTender"];
    assert_eq!(tender["status"], "FINALISED");
    assert_eq!(tender["finaliseReason"], "OTHER");
    assert_eq!(tender["finaliseComment"], "Budget cut");
    assert_eq!(tender["finaliseReasons"], json!([]));
    assert!(tender["finalisedDatetime"].is_string());

    let data = attempt(json!({ "id": "advertised", "reason": "OTHER", "comment": "Again" })).await;
    assert_eq!(
        data["finaliseTender"]["error"]["__typename"],
        "TenderAlreadyFinalised"
    );
}

#[actix_rt::test]
async fn documents_list_versions_oldest_first_and_a_version_can_be_removed() {
    let (connection, settings) = setup("graphql_tender_documents").await;
    TenderRowRepository::new(&connection)
        .upsert_one(&tender_row("planning", 1, TenderStatus::Planning))
        .unwrap();
    let documents = TenderDocumentRowRepository::new(&connection);
    for (id, purpose) in [
        ("internal_doc", TenderDocumentPurpose::Internal),
        ("supplier_doc", TenderDocumentPurpose::ForSuppliers),
    ] {
        documents
            .upsert_one(&TenderDocumentRow {
                id: id.to_string(),
                tender_id: "planning".to_string(),
                purpose,
                ..Default::default()
            })
            .unwrap();
    }
    let versions = TenderDocumentVersionRowRepository::new(&connection);
    let now = Utc::now().naive_utc();
    for (id, document_id, minutes_ago) in [
        ("plan_v2", "internal_doc", 1),
        ("plan_v1", "internal_doc", 5),
        ("rfx_v1", "supplier_doc", 3),
    ] {
        versions
            .upsert_one(&TenderDocumentVersionRow {
                id: id.to_string(),
                tender_document_id: document_id.to_string(),
                file_name: format!("{document_id}.pdf"),
                created_datetime: now - Duration::minutes(minutes_ago),
                created_by: mock_user_account_a().id,
                ..Default::default()
            })
            .unwrap();
    }

    let query = r#"query tender($storeId: String!, $id: String!, $purpose: TenderDocumentPurpose) {
        tender(storeId: $storeId, id: $id) {
            ... on TenderNode {
                documents(purpose: $purpose) {
                    id purpose tenderSupplierId
                    versions { id fileName user { userId } }
                }
            }
        }
    }"#;
    let version_ids = |data: &Value| -> Vec<Vec<String>> {
        data["tender"]["documents"]
            .as_array()
            .unwrap()
            .iter()
            .map(|document| {
                document["versions"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|version| version["id"].as_str().unwrap().to_string())
                    .collect()
            })
            .collect()
    };

    let data = run(
        &settings,
        query,
        json!({ "storeId": mock_store_a().id, "id": "planning" }),
    )
    .await;
    assert_eq!(
        version_ids(&data),
        vec![vec!["plan_v1", "plan_v2"], vec!["rfx_v1"]]
    );
    assert_eq!(
        data["tender"]["documents"][0]["versions"][0]["user"]["userId"],
        mock_user_account_a().id
    );

    let data = run(
        &settings,
        query,
        json!({ "storeId": mock_store_a().id, "id": "planning", "purpose": "FOR_SUPPLIERS" }),
    )
    .await;
    assert_eq!(version_ids(&data), vec![vec!["rfx_v1"]]);

    let remove = r#"mutation remove($storeId: String!, $input: RemoveTenderDocumentVersionInput!) {
        removeTenderDocumentVersion(storeId: $storeId, input: $input) {
            __typename
            ... on DeleteResponse { id }
            ... on RemoveTenderDocumentVersionError { error { __typename } }
        }
    }"#;
    let data = run(
        &settings,
        remove,
        json!({ "storeId": mock_store_a().id, "input": { "id": "plan_v1" } }),
    )
    .await;
    assert_eq!(data["removeTenderDocumentVersion"]["id"], "plan_v1");

    let data = run(
        &settings,
        query,
        json!({ "storeId": mock_store_a().id, "id": "planning", "purpose": "INTERNAL" }),
    )
    .await;
    assert_eq!(version_ids(&data), vec![vec!["plan_v2"]]);

    // Documents for suppliers lock once the tender is confirmed.
    TenderRowRepository::new(&connection)
        .upsert_one(&tender_row("planning", 1, TenderStatus::Confirmed))
        .unwrap();
    let data = run(
        &settings,
        remove,
        json!({ "storeId": mock_store_a().id, "input": { "id": "rfx_v1" } }),
    )
    .await;
    assert_eq!(
        data["removeTenderDocumentVersion"]["error"]["__typename"],
        "DocumentsForSuppliersLocked"
    );
}

#[actix_rt::test]
async fn list_filters_by_attention_in_the_time_zone_given() {
    let (connection, settings) = setup("graphql_tender_attention").await;
    let repo = TenderRowRepository::new(&connection);
    // A one-off purchase confirmed 4 months ago: its 3 month term has ended.
    let four_months_ago = Utc::now().naive_utc() - Duration::days(122);
    repo.upsert_one(&TenderRow {
        term: Some(TenderTerm::OneOff),
        confirmed_datetime: Some(four_months_ago),
        ..tender_row("ended", 1, TenderStatus::Advertised)
    })
    .unwrap();
    repo.upsert_one(&TenderRow {
        term: Some(TenderTerm::OneOff),
        ..tender_row("current", 2, TenderStatus::Advertised)
    })
    .unwrap();

    let list = r#"query tenders($storeId: String!, $filter: TenderFilterInput, $timezoneOffset: Int) {
        tenders(storeId: $storeId, filter: $filter, timezoneOffset: $timezoneOffset) {
            ... on TenderConnector { totalCount nodes { id attention } }
        }
    }"#;
    let data = run(
        &settings,
        list,
        json!({
            "storeId": mock_store_a().id,
            "filter": { "attention": "DUE_FOR_FINALISING" },
            "timezoneOffset": 12,
        }),
    )
    .await;
    assert_eq!(
        data["tenders"],
        json!({ "totalCount": 1, "nodes": [{ "id": "ended", "attention": "DUE_FOR_FINALISING" }] })
    );

    let data = run(
        &settings,
        list,
        json!({
            "storeId": mock_store_a().id,
            "filter": { "status": { "equalAny": ["ADVERTISED"] }, "descriptionOrReference": { "like": "zz" } },
        }),
    )
    .await;
    assert_eq!(data["tenders"]["totalCount"], 0);
}

#[actix_rt::test]
async fn estimated_costs_answer_for_the_store_tender_only() {
    let (connection, settings) = setup("graphql_tender_estimated_costs").await;
    TenderRowRepository::new(&connection)
        .upsert_one(&tender_row("planning", 1, TenderStatus::Planning))
        .unwrap();

    let query = r#"query costs($storeId: String!, $input: TenderEstimatedCostsInput!) {
        tenderEstimatedCosts(storeId: $storeId, input: $input) {
            __typename
            ... on TenderEstimatedCostsNode { linesWithoutPrice months lines { lineNumber } }
            ... on NodeError { error { __typename } }
        }
    }"#;
    let data = run(
        &settings,
        query,
        json!({
            "storeId": mock_store_a().id,
            "input": { "tenderId": "planning", "basis": "AVERAGE_PRICE", "months": 6 }
        }),
    )
    .await;
    assert_eq!(
        data["tenderEstimatedCosts"],
        json!({ "__typename": "TenderEstimatedCostsNode", "linesWithoutPrice": 0, "months": 6, "lines": [] })
    );

    let data = run(
        &settings,
        query,
        json!({
            "storeId": "store_b",
            "input": { "tenderId": "planning", "basis": "LAST_PURCHASE" }
        }),
    )
    .await;
    assert_eq!(
        data["tenderEstimatedCosts"]["error"]["__typename"],
        "RecordNotFound"
    );
}

#[actix_rt::test]
async fn each_tender_operation_needs_its_ability_in_the_store() {
    let (connection, settings) = setup("graphql_tender_operation_abilities").await;
    TenderRowRepository::new(&connection)
        .upsert_one(&TenderRow {
            description: Some("Bandages".to_string()),
            ..tender_row("tender", 1, TenderStatus::Planning)
        })
        .unwrap();
    let store_a = mock_store_a().id;

    let list = r#"query tenders($storeId: String!) {
        tenders(storeId: $storeId) {
            ... on TenderConnector { totalCount nodes { id } }
        }
    }"#;
    let one = r#"query tender($storeId: String!, $id: String!) {
        tender(storeId: $storeId, id: $id) {
            __typename
            ... on TenderNode { id }
        }
    }"#;
    let insert = r#"mutation insert($storeId: String!, $input: InsertTenderInput!) {
        insertTender(storeId: $storeId, input: $input) {
            __typename
            ... on TenderNode { id }
        }
    }"#;
    let update = r#"mutation update($storeId: String!, $input: UpdateTenderInput!) {
        updateTender(storeId: $storeId, input: $input) {
            __typename
            ... on TenderNode { description }
        }
    }"#;
    let new_tender = |id: &str| {
        json!({
            "storeId": store_a,
            "input": { "id": id, "sourcingType": "COMPETITIVE", "method": "RFT" }
        })
    };
    let describe = |description: &str| {
        json!({
            "storeId": store_a,
            "input": { "id": "tender", "description": { "value": description } }
        })
    };
    let written = |id: &str| {
        TenderRowRepository::new(&connection)
            .find_one_by_id_any_store(id)
            .unwrap()
            .is_some()
    };
    let description = || {
        TenderRowRepository::new(&connection)
            .find_one_by_id_any_store("tender")
            .unwrap()
            .unwrap()
            .description
    };
    let store_a_vars = json!({ "storeId": store_a });
    let tender_vars = json!({ "storeId": store_a, "id": "tender" });

    // covers: OMS-REG-PRCM-05.1
    forbidden(&run_as(&settings, "no_tenders", list, store_a_vars.clone()).await);
    forbidden(&run_as(&settings, "no_tenders", one, tender_vars.clone()).await);

    // covers: OMS-REG-PRCM-05.2
    let listed = run_as(&settings, "viewer", list, store_a_vars.clone()).await;
    assert_eq!(
        listed["data"]["tenders"],
        json!({ "totalCount": 1, "nodes": [{ "id": "tender" }] }),
        "{listed}"
    );
    let opened = run_as(&settings, "viewer", one, tender_vars.clone()).await;
    assert_eq!(opened["data"]["tender"]["id"], "tender", "{opened}");

    // covers: OMS-REG-PRCM-05.3
    forbidden(&run_as(&settings, "viewer", insert, new_tender("by_viewer")).await);
    assert!(!written("by_viewer"));
    let created = run_as(&settings, "editor", insert, new_tender("by_editor")).await;
    assert_eq!(
        created["data"]["insertTender"]["__typename"], "TenderNode",
        "{created}"
    );
    assert!(written("by_editor"));

    // covers: OMS-REG-PRCM-05.4
    forbidden(&run_as(&settings, "viewer", update, describe("By viewer")).await);
    assert_eq!(description().as_deref(), Some("Bandages"));
    let changed = run_as(&settings, "editor", update, describe("By editor")).await;
    assert_eq!(
        changed["data"]["updateTender"]["description"], "By editor",
        "{changed}"
    );
    assert_eq!(description().as_deref(), Some("By editor"));

    // Every tender ability in store B allows nothing on store A's tenders.
    // covers: OMS-REG-PRCM-05.10
    let in_store_b = run_as(
        &settings,
        "other_store",
        list,
        json!({ "storeId": mock_store_b().id }),
    )
    .await;
    assert_eq!(
        in_store_b["data"]["tenders"]["totalCount"], 0,
        "{in_store_b}"
    );
    forbidden(&run_as(&settings, "other_store", list, store_a_vars).await);
    forbidden(&run_as(&settings, "other_store", one, tender_vars).await);
    forbidden(
        &run_as(
            &settings,
            "other_store",
            insert,
            new_tender("by_other_store"),
        )
        .await,
    );
    assert!(!written("by_other_store"));
    forbidden(&run_as(&settings, "other_store", update, describe("By other store")).await);
    assert_eq!(description().as_deref(), Some("By editor"));

    // Uploading to HSH changes the tender, so it needs "create and edit tenders"; checking it
    // there needs only "view tenders". The tender is sent yourself and not uploaded, so each that
    // gets through is refused for that, not for the user.
    let upload = r#"mutation upload($storeId: String!, $id: String!) {
        uploadTenderToHsh(storeId: $storeId, input: { id: $id }) {
            __typename
            ... on UploadTenderToHshError { error { __typename } }
        }
    }"#;
    let check = r#"mutation check($storeId: String!, $id: String!) {
        checkTenderOnHsh(storeId: $storeId, input: { id: $id }, timezoneOffset: 0) {
            __typename
            ... on CheckTenderOnHshError { error { __typename } }
        }
    }"#;
    let tender_vars = json!({ "storeId": store_a, "id": "tender" });
    // covers: OMS-REG-PRCM-HSH-03.30
    forbidden(&run_as(&settings, "viewer", upload, tender_vars.clone()).await);
    forbidden(&run_as(&settings, "other_store", upload, tender_vars.clone()).await);
    let uploaded = run_as(&settings, "editor", upload, tender_vars.clone()).await;
    assert_eq!(
        uploaded["data"]["uploadTenderToHsh"]["error"]["__typename"],
        "TenderNotAdvertisedThroughHsh",
        "{uploaded}"
    );
    // covers: OMS-REG-PRCM-HSH-04.12
    forbidden(&run_as(&settings, "no_tenders", check, tender_vars.clone()).await);
    forbidden(&run_as(&settings, "other_store", check, tender_vars.clone()).await);
    let checked = run_as(&settings, "viewer", check, tender_vars).await;
    assert_eq!(
        checked["data"]["checkTenderOnHsh"]["error"]["__typename"], "TenderNotUploadedToHsh",
        "{checked}"
    );
}

/// spec/procurement/sourcing/cases/OMS-REG-PRCM-SRC-01.14, through GraphQL: the resolver works out
/// whether the user is a procurement approver from the "confirm tenders" ability in the store
#[actix_rt::test]
async fn only_an_approver_takes_a_tender_off_hsh() {
    let (connection, settings) = setup("graphql_tender_only_an_approver_leaves_hsh").await;
    TenderRowRepository::new(&connection)
        .upsert_one(&TenderRow {
            advertising_route: Some(TenderAdvertisingRoute::Hsh),
            ..tender_row("on_hsh", 1, TenderStatus::Planning)
        })
        .unwrap();
    let change = r#"mutation change($storeId: String!, $input: UpdateTenderAdvertisingRouteInput!) {
        updateTenderAdvertisingRoute(storeId: $storeId, input: $input) {
            __typename
            ... on TenderNode { advertisingRoute }
            ... on UpdateTenderAdvertisingRouteError { error { __typename } }
        }
    }"#;
    let to_other = json!({
        "storeId": mock_store_a().id,
        "input": { "tenderId": "on_hsh", "advertisingRoute": "OTHER" }
    });
    let route = || {
        TenderRowRepository::new(&connection)
            .find_one_by_id_any_store("on_hsh")
            .unwrap()
            .unwrap()
            .advertising_route
    };

    // covers: OMS-REG-PRCM-SRC-01.14
    forbidden(&run_as(&settings, "viewer", change, to_other.clone()).await);
    let refused = run_as(&settings, "editor", change, to_other.clone()).await;
    assert_eq!(
        refused["data"]["updateTenderAdvertisingRoute"]["error"]["__typename"],
        "OnlyApproverCanLeaveHsh",
        "{refused}"
    );
    assert_eq!(route(), Some(TenderAdvertisingRoute::Hsh));
    let moved = run_as(&settings, "approver", change, to_other).await;
    assert_eq!(
        moved["data"]["updateTenderAdvertisingRoute"]["advertisingRoute"], "OTHER",
        "{moved}"
    );
    assert_eq!(route(), Some(TenderAdvertisingRoute::Other));
}
