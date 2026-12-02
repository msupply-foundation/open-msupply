use chrono::{NaiveDate, Timelike, Utc};
use graphql_core::test_helpers::{
    TestGraphqlSettings, run_test_gql_query, setup_graphql_test_with_data,
};
use repository::{
    Incoterm, PermissionType, StorageConnection, TenderAdvertisingRoute, TenderLineRow,
    TenderLineRowRepository, TenderMethod, TenderRow, TenderRowRepository, TenderSourcingType,
    TenderStatus, TenderSupplierAddedBy, TenderSupplierRow, TenderSupplierRowRepository,
    TenderTerm, UserAccountRow,
    mock::{
        MockData, MockDataInserts, mock_item_a, mock_name_a, mock_store_a, mock_user_account_a,
    },
};
use serde_json::{Value, json};
use service::{
    auth::{
        AuthDeniedKind, AuthError, AuthService, AuthServiceTrait, PermissionDSL, Resource,
        ResourceAccessRequest, ValidatedUser,
    },
    auth_data::AuthData,
    preference::{CanConfirmOwnTender, Preference},
    service_provider::{ServiceContext, ServiceProvider},
    sync::test_util_set_is_central_server,
};

use crate::{TenderMutations, TenderQueries};

/// With access control off, GraphQL tests act as this user.
const TEST_USER: &str = "dummy_user";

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
    (connection, settings)
}

/// A tender in Planning, created by user A, with every plan detail confirming needs.
fn complete_plan(id: &str, number: i64) -> TenderRow {
    let day = NaiveDate::from_ymd_opt(2026, 7, 1).unwrap();
    TenderRow {
        id: id.to_string(),
        store_id: mock_store_a().id,
        tender_number: number,
        status: TenderStatus::Planning,
        sourcing_type: TenderSourcingType::Competitive,
        advertising_route: Some(TenderAdvertisingRoute::Other),
        created_datetime: Utc::now().naive_utc().with_nanosecond(0).unwrap(),
        created_by: mock_user_account_a().id,
        description: Some("Antimalarials".to_string()),
        method: Some(TenderMethod::Rft),
        incoterm: Some(Incoterm::Cif),
        planned_advertisement_datetime: Some(day.and_hms_opt(9, 0, 0).unwrap()),
        response_deadline_datetime: Some(day.and_hms_opt(17, 0, 0).unwrap()),
        term: Some(TenderTerm::OneOff),
        ..Default::default()
    }
}

fn add_line(connection: &StorageConnection, tender_id: &str) {
    TenderLineRowRepository::new(connection)
        .upsert_one(&TenderLineRow {
            id: format!("{tender_id}_line"),
            tender_id: tender_id.to_string(),
            line_number: 1,
            item_id: mock_item_a().id,
            total_quantity: Some(100.0),
            ..Default::default()
        })
        .unwrap();
}

fn invite_supplier(connection: &StorageConnection, tender_id: &str) {
    TenderSupplierRowRepository::new(connection)
        .upsert_one(&TenderSupplierRow {
            id: format!("{tender_id}_supplier"),
            tender_id: tender_id.to_string(),
            supplier_name_id: mock_name_a().id,
            added_by: TenderSupplierAddedBy::User,
            ..Default::default()
        })
        .unwrap();
}

/// A tender in Planning with nothing holding up confirming.
fn seed_ready_tender(connection: &StorageConnection, id: &str, number: i64) {
    TenderRowRepository::new(connection)
        .upsert_one(&complete_plan(id, number))
        .unwrap();
    add_line(connection, id);
    invite_supplier(connection, id);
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

const CONFIRM: &str = r#"mutation confirm($storeId: String!, $id: String!) {
    confirmTender(storeId: $storeId, input: { id: $id }) {
        __typename
        ... on TenderNode { status confirmGaps confirmedDatetime statusHistory { status user { userId } } }
        ... on ConfirmTenderError {
            error {
                __typename
                description
                ... on TenderHasConfirmGaps { pages { page gaps } }
            }
        }
    }
}"#;

const RETURN: &str = r#"mutation returnToPlanning($storeId: String!, $id: String!) {
    returnTenderToPlanning(storeId: $storeId, input: { id: $id }) {
        __typename
        ... on TenderNode { status confirmedDatetime }
        ... on ReturnTenderToPlanningError { error { __typename description } }
    }
}"#;

const MARK_AS_SENT: &str = r#"mutation markAsSent($storeId: String!, $id: String!, $offset: Int) {
    markTenderAsSent(storeId: $storeId, input: { id: $id }, timezoneOffset: $offset) {
        __typename
        ... on TenderNode { status advertisedDatetime }
        ... on MarkTenderAsSentError { error { __typename description } }
    }
}"#;

const CONFIRM_PERMISSION: &str = r#"query permission($storeId: String!, $id: String!) {
    tenderConfirmPermission(storeId: $storeId, tenderId: $id) {
        __typename
        ... on TenderConfirmPermissionNode { canConfirm reason }
        ... on NodeError { error { __typename } }
    }
}"#;

fn ids(id: &str) -> Value {
    json!({ "storeId": mock_store_a().id, "id": id })
}

#[actix_rt::test]
async fn confirm_tender_lists_every_gap_by_page() {
    let (connection, settings) = setup("graphql_tender_confirm_gaps_by_page").await;
    TenderRowRepository::new(&connection)
        .upsert_one(&TenderRow {
            incoterm: None,
            ..complete_plan("tender", 1)
        })
        .unwrap();

    let data = run(&settings, CONFIRM, ids("tender")).await;
    let error = &data["confirmTender"]["error"];
    assert_eq!(error["__typename"], "TenderHasConfirmGaps");
    assert_eq!(
        error["pages"],
        json!([
            { "page": "PLAN", "gaps": ["INCOTERM"] },
            { "page": "ITEMS", "gaps": ["NO_LINES"] },
            { "page": "SOURCE", "gaps": ["NO_INVITED_SUPPLIER"] },
        ])
    );

    // The tender shows the same gaps.
    let tender = run(
        &settings,
        r#"query tender($storeId: String!, $id: String!) {
            tender(storeId: $storeId, id: $id) { ... on TenderNode { confirmGaps } }
        }"#,
        ids("tender"),
    )
    .await;
    assert_eq!(
        tender["tender"]["confirmGaps"],
        json!(["INCOTERM", "NO_LINES", "NO_INVITED_SUPPLIER"])
    );

    TenderLineRowRepository::new(&connection)
        .upsert_one(&TenderLineRow {
            id: "tender_line".to_string(),
            tender_id: "tender".to_string(),
            line_number: 1,
            item_id: mock_item_a().id,
            pack_size: Some(10.0),
            ..Default::default()
        })
        .unwrap();
    invite_supplier(&connection, "tender");
    let data = run(&settings, CONFIRM, ids("tender")).await;
    assert_eq!(
        data["confirmTender"]["error"]["pages"],
        json!([
            { "page": "PLAN", "gaps": ["INCOTERM"] },
            { "page": "ITEMS", "gaps": ["INCOMPLETE_LINES"] },
        ])
    );

    // Filled in, it confirms.
    TenderRowRepository::new(&connection)
        .upsert_one(&complete_plan("tender", 1))
        .unwrap();
    add_line(&connection, "tender");
    let data = run(&settings, CONFIRM, ids("tender")).await;
    let tender = &data["confirmTender"];
    assert_eq!(tender["__typename"], "TenderNode");
    assert_eq!(tender["status"], "CONFIRMED");
    assert_eq!(tender["confirmGaps"], json!([]));
    assert!(tender["confirmedDatetime"].is_string());
    assert_eq!(
        tender["statusHistory"][1],
        json!({ "status": "CONFIRMED", "user": { "userId": TEST_USER } })
    );

    let data = run(&settings, CONFIRM, ids("tender")).await;
    assert_eq!(
        data["confirmTender"]["error"]["__typename"],
        "ConfirmTenderNotInPlanning"
    );
    let data = run(&settings, CONFIRM, ids("missing")).await;
    assert_eq!(
        data["confirmTender"]["error"]["__typename"],
        "RecordNotFound"
    );
}

#[actix_rt::test]
async fn confirm_permission_says_why_the_user_cant_confirm() {
    let (connection, settings) = setup("graphql_tender_confirm_permission").await;
    seed_ready_tender(&connection, "others", 1);
    // Created by the user making the requests.
    seed_ready_tender(&connection, "own", 2);
    TenderRowRepository::new(&connection)
        .upsert_one(&TenderRow {
            created_by: TEST_USER.to_string(),
            ..complete_plan("own", 2)
        })
        .unwrap();

    let permission = |id: &'static str| run(&settings, CONFIRM_PERMISSION, ids(id));
    let can_confirm = json!({
        "__typename": "TenderConfirmPermissionNode",
        "canConfirm": true,
        "reason": null
    });
    // The preference is on by default.
    assert_eq!(
        permission("own").await["tenderConfirmPermission"],
        can_confirm
    );

    CanConfirmOwnTender
        .upsert(&connection, false, Some(mock_store_a().id))
        .unwrap();
    assert_eq!(
        permission("own").await["tenderConfirmPermission"],
        json!({
            "__typename": "TenderConfirmPermissionNode",
            "canConfirm": false,
            "reason": "OWN_TENDER"
        })
    );
    assert_eq!(
        permission("others").await["tenderConfirmPermission"],
        can_confirm
    );
    assert_eq!(
        permission("missing").await["tenderConfirmPermission"]["error"]["__typename"],
        "RecordNotFound"
    );

    let data = run(&settings, CONFIRM, ids("own")).await;
    assert_eq!(
        data["confirmTender"]["error"]["__typename"],
        "CannotConfirmOwnTender"
    );
    let data = run(&settings, CONFIRM, ids("others")).await;
    assert_eq!(data["confirmTender"]["status"], "CONFIRMED");
}

/// The real validation service, except that the user doesn't have the "confirm tenders"
/// ability.
struct WithoutConfirmAbility(AuthService);

impl AuthServiceTrait for WithoutConfirmAbility {
    fn validate(
        &self,
        context: &ServiceContext,
        auth_data: &AuthData,
        auth_token: &Option<String>,
        override_user_id: &Option<String>,
        resource_request: &ResourceAccessRequest,
    ) -> Result<ValidatedUser, AuthError> {
        if resource_request.resource == Resource::ConfirmTender {
            return Err(AuthError::Denied(AuthDeniedKind::InsufficientPermission {
                msg: "No confirm tenders ability".to_string(),
                required_permissions: PermissionDSL::HasPermission(PermissionType::TenderConfirm),
            }));
        }
        self.0.validate(
            context,
            auth_data,
            auth_token,
            override_user_id,
            resource_request,
        )
    }
}

#[actix_rt::test]
async fn confirm_permission_says_when_the_user_has_no_confirm_ability() {
    let (connection, settings) = setup("graphql_tender_confirm_permission_no_ability").await;
    seed_ready_tender(&connection, "own", 1);
    TenderRowRepository::new(&connection)
        .upsert_one(&TenderRow {
            created_by: TEST_USER.to_string(),
            ..complete_plan("own", 1)
        })
        .unwrap();
    // Missing the ability is the reason given, even when the own-tender rule would also stop
    // the user.
    CanConfirmOwnTender
        .upsert(&connection, false, Some(mock_store_a().id))
        .unwrap();
    let without_ability = || {
        let mut service_provider = ServiceProvider::new(settings.connection_manager.clone());
        service_provider.validation_service = Box::new(WithoutConfirmAbility(AuthService::new()));
        Some(service_provider)
    };

    let response = run_test_gql_query(
        &settings,
        CONFIRM_PERMISSION,
        &Some(ids("own")),
        without_ability(),
    )
    .await;
    assert_eq!(
        response["data"]["tenderConfirmPermission"],
        json!({
            "__typename": "TenderConfirmPermissionNode",
            "canConfirm": false,
            "reason": "NO_CONFIRM_ABILITY"
        })
    );

    // Confirming is refused before the service is called.
    let response =
        run_test_gql_query(&settings, CONFIRM, &Some(ids("own")), without_ability()).await;
    assert!(response.get("errors").is_some(), "{response:#}");
    assert_eq!(
        TenderRowRepository::new(&connection)
            .find_one_by_id_any_store("own")
            .unwrap()
            .unwrap()
            .status,
        TenderStatus::Planning
    );
}

#[actix_rt::test]
async fn return_tender_to_planning_only_from_confirmed() {
    let (connection, settings) = setup("graphql_tender_return_to_planning").await;
    seed_ready_tender(&connection, "tender", 1);

    let data = run(&settings, RETURN, ids("tender")).await;
    assert_eq!(
        data["returnTenderToPlanning"]["error"]["__typename"],
        "ReturnTenderNotConfirmed"
    );

    run(&settings, CONFIRM, ids("tender")).await;
    let data = run(&settings, RETURN, ids("tender")).await;
    assert_eq!(
        data["returnTenderToPlanning"],
        json!({ "__typename": "TenderNode", "status": "PLANNING", "confirmedDatetime": null })
    );

    run(&settings, CONFIRM, ids("tender")).await;
    run(
        &settings,
        MARK_AS_SENT,
        json!({ "storeId": mock_store_a().id, "id": "tender" }),
    )
    .await;
    let data = run(&settings, RETURN, ids("tender")).await;
    assert_eq!(
        data["returnTenderToPlanning"]["error"]["__typename"],
        "ReturnTenderNotConfirmed"
    );
    let data = run(&settings, RETURN, ids("missing")).await;
    assert_eq!(
        data["returnTenderToPlanning"]["error"]["__typename"],
        "RecordNotFound"
    );
}

#[actix_rt::test]
async fn mark_tender_as_sent_needs_a_supplier_and_a_route_other_than_hsh() {
    let (connection, settings) = setup("graphql_tender_mark_as_sent").await;
    seed_ready_tender(&connection, "tender", 1);
    seed_ready_tender(&connection, "hsh", 2);
    TenderRowRepository::new(&connection)
        .upsert_one(&TenderRow {
            advertising_route: Some(TenderAdvertisingRoute::Hsh),
            ..complete_plan("hsh", 2)
        })
        .unwrap();
    let mark = |id: &'static str| {
        run(
            &settings,
            MARK_AS_SENT,
            json!({ "storeId": mock_store_a().id, "id": id, "offset": 0 }),
        )
    };

    let data = mark("tender").await;
    assert_eq!(
        data["markTenderAsSent"]["error"]["__typename"],
        "MarkTenderNotConfirmed"
    );

    run(&settings, CONFIRM, ids("tender")).await;
    run(&settings, CONFIRM, ids("hsh")).await;
    let data = mark("hsh").await;
    assert_eq!(
        data["markTenderAsSent"]["error"]["__typename"],
        "TenderAdvertisedThroughHsh"
    );

    let suppliers = TenderSupplierRowRepository::new(&connection);
    suppliers.delete("tender_supplier").unwrap();
    let data = mark("tender").await;
    assert_eq!(
        data["markTenderAsSent"]["error"]["__typename"],
        "TenderHasNoInvitedSupplier"
    );

    invite_supplier(&connection, "tender");
    let data = mark("tender").await;
    assert_eq!(data["markTenderAsSent"]["status"], "ADVERTISED");
    assert!(data["markTenderAsSent"]["advertisedDatetime"].is_string());
    // Today, in the time zone the request gives (UTC).
    assert_eq!(
        suppliers
            .find_one_by_id_any_store("tender_supplier")
            .unwrap()
            .unwrap()
            .date_sent,
        Some(Utc::now().date_naive())
    );

    let data = mark("tender").await;
    assert_eq!(
        data["markTenderAsSent"]["error"]["__typename"],
        "MarkTenderNotConfirmed"
    );
}

const UPLOAD_TO_HSH: &str = r#"mutation upload($storeId: String!, $id: String!) {
    uploadTenderToHsh(storeId: $storeId, input: { id: $id }) {
        __typename
        ... on TenderNode { hshUploadedDatetime }
        ... on UploadTenderToHshError { error { __typename description } }
    }
}"#;

const CHECK_ON_HSH: &str = r#"mutation check($storeId: String!, $id: String!) {
    checkTenderOnHsh(storeId: $storeId, input: { id: $id }, timezoneOffset: 0) {
        __typename
        ... on TenderHshCheckNode {
            state
            unlinkedSuppliers { name }
            tender { status hshUploadedDatetime hshUploadedBy { userId } hshUrl }
        }
        ... on CheckTenderOnHshError { error { __typename } }
    }
}"#;

const DOWNLOAD_FROM_HSH: &str = r#"mutation download($storeId: String!, $id: String!) {
    downloadTenderQuotesFromHsh(storeId: $storeId, input: { id: $id }, timezoneOffset: 0) {
        __typename
        ... on TenderHshDownloadNode { quoteCount }
        ... on DownloadTenderQuotesFromHshError { error { __typename description } }
    }
}"#;

/// spec/procurement/hsh/cases/OMS-REG-PRCM-HSH-03, -04, -05 and -06, through GraphQL: what each
/// refusal is called, and what an uploaded tender shows
#[actix_rt::test]
async fn hsh_upload_and_check_answers() {
    let (connection, settings) = setup("graphql_tender_hsh_upload").await;
    seed_ready_tender(&connection, "hsh", 1);
    let tenders = TenderRowRepository::new(&connection);
    tenders
        .upsert_one(&TenderRow {
            advertising_route: Some(TenderAdvertisingRoute::Hsh),
            ..complete_plan("hsh", 1)
        })
        .unwrap();
    run(&settings, CONFIRM, ids("hsh")).await;

    // covers: OMS-REG-PRCM-HSH-03.5
    let data = run(&settings, UPLOAD_TO_HSH, ids("hsh")).await;
    assert_eq!(
        data["uploadTenderToHsh"]["error"]["__typename"],
        "HshNotConnected"
    );
    let data = run(&settings, CHECK_ON_HSH, ids("hsh")).await;
    assert_eq!(
        data["checkTenderOnHsh"]["error"]["__typename"],
        "TenderNotUploadedToHsh"
    );
    // Only an uploaded tender's quotes are downloaded
    let data = run(&settings, DOWNLOAD_FROM_HSH, ids("hsh")).await;
    assert_eq!(
        data["downloadTenderQuotesFromHsh"]["error"]["__typename"],
        "TenderNotUploadedToHsh"
    );

    // Uploaded, as a completed upload leaves it
    let tender = tenders.find_one_by_id_any_store("hsh").unwrap().unwrap();
    tenders
        .upsert_one(&TenderRow {
            hsh_uploaded_datetime: Some(tender.created_datetime),
            hsh_uploaded_by: Some(TEST_USER.to_string()),
            ..tender
        })
        .unwrap();

    // covers: OMS-REG-PRCM-HSH-05.13
    let data = run(&settings, RETURN, ids("hsh")).await;
    assert_eq!(
        data["returnTenderToPlanning"]["error"]["__typename"],
        "TenderUploadedToHsh"
    );

    // A check while the server isn't connected asks HSH nothing and changes nothing
    let data = run(&settings, CHECK_ON_HSH, ids("hsh")).await;
    let check = &data["checkTenderOnHsh"];
    assert_eq!(check["state"], "NOT_CONNECTED");
    assert_eq!(check["tender"]["status"], "CONFIRMED");
    assert!(check["tender"]["hshUploadedDatetime"].is_string());
    assert_eq!(check["tender"]["hshUploadedBy"]["userId"], TEST_USER);
    assert_eq!(check["tender"]["hshUrl"], Value::Null);

    // Downloading needs the server connected to HSH
    let data = run(&settings, DOWNLOAD_FROM_HSH, ids("hsh")).await;
    assert_eq!(
        data["downloadTenderQuotesFromHsh"]["error"]["__typename"],
        "HshNotConnected"
    );
}
