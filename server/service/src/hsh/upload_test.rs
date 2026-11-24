//! Uploading a tender to HSH (spec/procurement/hsh/cases/OMS-REG-PRCM-HSH-03), against a mock
//! HSH that answers as HSH's own API does (the `health-supply-hub` repo: its GraphQL error
//! `details` codes and its `/files/tender_requests/{id}` route).

use chrono::{Duration, NaiveDateTime, Timelike, Utc};
use httpmock::{Method::POST, MockServer};
use repository::{
    ActivityLogType, NameRow, NameRowRepository, SyncFileReferenceRow,
    SyncFileReferenceRowRepository, TenderAdvertisingRoute, TenderDocumentPurpose,
    TenderDocumentRow, TenderDocumentRowRepository, TenderLineRow, TenderLineRowRepository,
    TenderRow, TenderRowRepository, TenderStatus, TenderSupplierAddedBy,
    TenderSupplierRowRepository, TenderWorkflow,
    mock::{MockDataInserts, mock_item_a, mock_store_a, mock_user_account_a},
    test_db::setup_all,
};
use serde_json::json;

use super::{
    HshSettings,
    settings::set_hsh_settings,
    upload::{UploadTenderToHshError as Error, prepare_hsh_upload, upload_tender_to_hsh},
};
use crate::{
    service_provider::ServiceProvider,
    static_files::{StaticFileCategory, StaticFileService},
    sync::test_util_set_is_central_server,
    tender::test_util::{tender_logs, tender_row, tender_supplier_row},
    tender_document::TENDER_DOCUMENT_TABLE_NAME,
    tender_supplier::test_util::{SUPPLIER_A, SUPPLIER_B, seed_supplier_names},
};

const TENDER: &str = "hsh_tender";

fn now() -> NaiveDateTime {
    Utc::now().naive_utc().with_nanosecond(0).unwrap()
}

fn connect(connection: &repository::StorageConnection, url: &str) {
    test_util_set_is_central_server(true);
    set_hsh_settings(
        connection,
        &HshSettings {
            is_enabled: true,
            url: url.to_string(),
            username: "integration".to_string(),
            password: "secret".to_string(),
            ..Default::default()
        },
    )
    .unwrap();
}

/// A confirmed tender on the HSH route, its deadline a week away
fn confirmed_hsh_tender() -> TenderRow {
    TenderRow {
        advertising_route: TenderAdvertisingRoute::Hsh,
        description: Some("Antibiotics 2027".to_string()),
        incoterm: Some(repository::Incoterm::Cif),
        response_deadline_datetime: Some(now() + Duration::days(7)),
        ..tender_row(TENDER, 1, TenderStatus::Confirmed)
    }
}

fn link(connection: &repository::StorageConnection, name_id: &str, hsh_id: Option<&str>) {
    let names = NameRowRepository::new(connection);
    let name = names.find_one_by_id(name_id).unwrap().unwrap();
    names
        .upsert_one(&NameRow {
            hsh_id: hsh_id.map(str::to_string),
            ..name
        })
        .unwrap();
}

fn invite(connection: &repository::StorageConnection, id: &str, name_id: &str) {
    TenderSupplierRowRepository::new(connection)
        .upsert_one(&tender_supplier_row(
            id,
            TENDER,
            name_id,
            TenderSupplierAddedBy::User,
            None,
        ))
        .unwrap();
}

/// A line as confirmation froze it: 10 packs of 20
fn add_line(connection: &repository::StorageConnection) {
    TenderLineRowRepository::new(connection)
        .upsert_one(&TenderLineRow {
            id: "hsh_line".to_string(),
            tender_id: TENDER.to_string(),
            line_number: 1,
            item_id: mock_item_a().id,
            item_name: Some("Amoxicillin 250mg (frozen)".to_string()),
            unit_name: Some("Tablet".to_string()),
            product_specifications: Some("BP grade".to_string()),
            pack_size: Some(20.0),
            number_of_packs: Some(10),
            total_quantity: Some(200.0),
            supply_conditions: Some("Cold chain".to_string()),
            internal_comment: Some("Urgent".to_string()),
            ..Default::default()
        })
        .unwrap();
}

/// A document for suppliers with two versions; only the latest is sent
fn add_document(connection: &repository::StorageConnection, base_dir: &str) {
    TenderDocumentRowRepository::new(connection)
        .upsert_one(&TenderDocumentRow {
            id: "hsh_document".to_string(),
            tender_id: TENDER.to_string(),
            purpose: TenderDocumentPurpose::ForSuppliers,
            ..Default::default()
        })
        .unwrap();
    let files = StaticFileService::new(base_dir).unwrap();
    for (index, name) in ["terms-v1.pdf", "terms-v2.pdf"].into_iter().enumerate() {
        let file = files
            .store_file(
                name,
                StaticFileCategory::SyncFile(
                    TENDER_DOCUMENT_TABLE_NAME.to_string(),
                    "hsh_document".to_string(),
                ),
                name.as_bytes(),
            )
            .unwrap();
        SyncFileReferenceRowRepository::new(connection)
            .upsert_one(&SyncFileReferenceRow {
                id: file.id,
                table_name: TENDER_DOCUMENT_TABLE_NAME.to_string(),
                record_id: "hsh_document".to_string(),
                file_name: name.to_string(),
                mime_type: Some("application/pdf".to_string()),
                created_datetime: now() - Duration::hours(2 - index as i64),
                ..Default::default()
            })
            .unwrap();
    }
}

fn token_body() -> serde_json::Value {
    json!({ "data": { "authToken": { "__typename": "AuthToken", "token": "t1" } } })
}

fn me_body() -> serde_json::Value {
    json!({ "data": { "me": {
        "id": "user", "username": "integration", "displayName": "Integration",
        "organisation": { "id": "purchaser_org", "code": "MOH", "name": "Ministry of Health" }
    } } })
}

fn tender_request_body(field: &str, workflow: &str) -> serde_json::Value {
    json!({ "data": { field: {
        "id": TENDER, "description": "Antibiotics 2027", "status": "DRAFT",
        "createdDatetime": "2026-11-24T00:00:00Z", "modifiedDatetime": "2026-11-24T00:00:00Z",
        "publishedDatetime": null, "closingDatetime": "2026-12-01T00:00:00Z",
        "organisationId": "purchaser_org", "lineCount": 1, "incoterm": "CIF",
        "workflowType": workflow, "quotesDownloadable": false
    } } })
}

fn already(details: &str) -> serde_json::Value {
    json!({ "errors": [{ "message": "Bad user input", "extensions": { "details": details } }] })
}

/// Signing in, and the integration user's organisation
fn mock_sign_in(server: &MockServer) {
    server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("authToken");
        then.status(200).json_body(token_body());
    });
    server.mock(|when, then| {
        when.method(POST).path("/graphql").body_includes("query Me");
        then.status(200).json_body(me_body());
    });
}

async fn setup(name: &str) -> (ServiceProvider, repository::StorageConnection, String) {
    let (_, connection, connection_manager, _) = setup_all(name, MockDataInserts::all()).await;
    seed_supplier_names(&connection);
    let base_dir = format!("test_output/{name}");
    (
        ServiceProvider::new(connection_manager),
        connection,
        base_dir,
    )
}

#[actix_rt::test]
async fn hsh_upload_refused_unless_ready() {
    let (service_provider, connection, base_dir) = setup("hsh_upload_refused_unless_ready").await;
    let ctx = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let tenders = TenderRowRepository::new(&connection);
    let prepare = || prepare_hsh_upload(&ctx, &mock_store_a().id, TENDER, &base_dir, now());

    // covers: OMS-REG-PRCM-HSH-03.5 — the route is Other, or the server isn't connected
    test_util_set_is_central_server(true);
    tenders
        .upsert_one(&TenderRow {
            advertising_route: TenderAdvertisingRoute::Other,
            ..confirmed_hsh_tender()
        })
        .unwrap();
    connect(&connection, "https://hsh.example.org");
    assert_eq!(prepare(), Err(Error::NotAdvertisedThroughHsh));
    tenders.upsert_one(&confirmed_hsh_tender()).unwrap();
    test_util_set_is_central_server(false);
    assert_eq!(prepare(), Err(Error::NotConnectedToHsh));
    test_util_set_is_central_server(true);

    // covers: OMS-REG-PRCM-HSH-03.2
    for status in [TenderStatus::Planning, TenderStatus::Advertised] {
        tenders
            .upsert_one(&TenderRow {
                status,
                ..confirmed_hsh_tender()
            })
            .unwrap();
        assert_eq!(prepare(), Err(Error::TenderNotConfirmed), "{status:?}");
    }

    // covers: OMS-REG-PRCM-HSH-03.3
    tenders
        .upsert_one(&TenderRow {
            response_deadline_datetime: Some(now() - Duration::minutes(1)),
            ..confirmed_hsh_tender()
        })
        .unwrap();
    assert_eq!(prepare(), Err(Error::ResponseDeadlinePassed));

    // covers: OMS-REG-PRCM-HSH-03.12
    tenders
        .upsert_one(&TenderRow {
            hsh_uploaded_datetime: Some(now()),
            hsh_uploaded_by: Some(mock_user_account_a().id),
            ..confirmed_hsh_tender()
        })
        .unwrap();
    assert_eq!(prepare(), Err(Error::AlreadyUploaded));

    // covers: OMS-REG-PRCM-HSH-03.4 — each supplier not linked is named
    tenders.upsert_one(&confirmed_hsh_tender()).unwrap();
    invite(&connection, "invited_a", SUPPLIER_A);
    invite(&connection, "invited_b", SUPPLIER_B);
    link(&connection, SUPPLIER_A, Some("org_a"));
    link(&connection, SUPPLIER_B, None);
    assert_eq!(
        prepare(),
        Err(Error::SuppliersNotLinkedToHsh(vec![
            "Name SUPB".to_string()
        ]))
    );
}

#[actix_rt::test]
async fn hsh_upload_with_no_invited_suppliers() {
    let (service_provider, connection, base_dir) =
        setup("hsh_upload_with_no_invited_suppliers").await;
    let server = MockServer::start();
    connect(&connection, &server.base_url());
    TenderRowRepository::new(&connection)
        .upsert_one(&confirmed_hsh_tender())
        .unwrap();
    add_line(&connection);
    mock_sign_in(&server);
    server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("mutation InsertTenderRequest(");
        then.status(200)
            .json_body(tender_request_body("insertTenderRequest", "STANDARD"));
    });
    server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("mutation InsertTenderRequestLine(");
        then.status(200)
            .json_body(json!({ "data": { "insertTenderRequestLine": { "id": "hsh_line" } } }));
    });
    server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("query TenderRequestUploads(");
        then.status(200)
            .json_body(json!({ "data": { "tenderRequestUploads": {
            "totalCount": 0, "nodes": []
        } } }));
    });

    // covers: OMS-REG-PRCM-HSH-03.14
    let tender = upload_tender_to_hsh(
        &service_provider,
        &mock_store_a().id,
        &mock_user_account_a().id,
        TENDER,
        &base_dir,
    )
    .await
    .unwrap();
    assert!(tender.hsh_uploaded_datetime.is_some());
}

#[actix_rt::test]
async fn hsh_upload_sends_the_tender() {
    let (service_provider, connection, base_dir) = setup("hsh_upload_sends_the_tender").await;
    let server = MockServer::start();
    connect(&connection, &server.base_url());
    TenderRowRepository::new(&connection)
        .upsert_one(&TenderRow {
            workflow: TenderWorkflow::Governance,
            ..confirmed_hsh_tender()
        })
        .unwrap();
    add_line(&connection);
    add_document(&connection, &base_dir);
    invite(&connection, "invited_a", SUPPLIER_A);
    link(&connection, SUPPLIER_A, Some("org_a"));
    mock_sign_in(&server);

    // covers: OMS-REG-PRCM-HSH-03.1 — a draft under the user's organisation, with the tender's id
    let insert = server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("mutation InsertTenderRequest(")
            .body_includes(format!("\"id\":\"{TENDER}\""))
            .body_includes("\"organisationId\":\"purchaser_org\"")
            .body_includes("\"description\":\"Antibiotics 2027\"")
            .body_includes("\"incoterm\":\"CIF\"");
        then.status(200)
            .json_body(tender_request_body("insertTenderRequest", "STANDARD"));
    });
    // covers: OMS-REG-PRCM-HSH-03.9
    let governance = server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("mutation UpdateTenderRequest(")
            .body_includes("\"workflowType\":\"GOVERNANCE\"");
        then.status(200)
            .json_body(tender_request_body("updateTenderRequest", "GOVERNANCE"));
    });
    // covers: OMS-REG-PRCM-HSH-03.6 — its own id, frozen item details, packs, pack size, total
    let line = server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("mutation InsertTenderRequestLine(")
            .body_includes("\"id\":\"hsh_line\"")
            .body_includes(format!("\"tenderRequestId\":\"{TENDER}\""))
            .body_includes("\"itemName\":\"Amoxicillin 250mg (frozen)\"")
            .body_includes(format!("\"itemCode\":\"{}\"", mock_item_a().code))
            .body_includes("\"units\":\"Tablet\"")
            .body_includes("\"productSpecifications\":\"BP grade\"")
            .body_includes("\"numberOfPacks\":10.0")
            .body_includes("\"preferredPackSize\":20.0")
            .body_includes("\"unitQuantity\":200.0")
            .body_includes("\"conditions\":\"Cold chain\"")
            .body_includes("\"msupplyLineNumber\":1");
        then.status(200)
            .json_body(json!({ "data": { "insertTenderRequestLine": { "id": "hsh_line" } } }));
    });
    server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("query TenderRequestUploads(");
        then.status(200)
            .json_body(json!({ "data": { "tenderRequestUploads": {
            "totalCount": 0, "nodes": []
        } } }));
    });
    // covers: OMS-REG-PRCM-HSH-03.8 — the latest version only
    let file = server.mock(|when, then| {
        when.method(POST)
            .path(format!("/files/tender_requests/{TENDER}"))
            .header("authorization", "Bearer t1")
            .body_includes("filename=\"terms-v2.pdf\"")
            .body_includes("terms-v2.pdf");
        then.status(200).json_body(json!([{
            "id": "hsh_file", "name": "terms-v2.pdf", "filename": "terms-v2.pdf",
            "mime_type": "application/pdf"
        }]));
    });
    // covers: OMS-REG-PRCM-HSH-03.7
    let invitation = server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("mutation InviteSupplier(")
            .body_includes("\"invitedOrganisationId\":\"org_a\"");
        then.status(200)
            .json_body(json!({ "data": { "inviteSupplier": { "id": "invite_a" } } }));
    });

    let before = now();
    let tender = upload_tender_to_hsh(
        &service_provider,
        &mock_store_a().id,
        &mock_user_account_a().id,
        TENDER,
        &base_dir,
    )
    .await
    .unwrap();
    insert.assert();
    governance.assert();
    line.assert();
    file.assert();
    invitation.assert();

    // covers: OMS-REG-PRCM-HSH-03.13
    assert!(tender.hsh_uploaded_datetime.unwrap() >= before);
    assert_eq!(tender.hsh_uploaded_by, Some(mock_user_account_a().id));
    assert_eq!(tender.status, TenderStatus::Confirmed);
    let logs = tender_logs(&connection, TENDER, ActivityLogType::TenderUploadedToHsh);
    assert_eq!(logs.len(), 1);
    let sent: serde_json::Value =
        serde_json::from_str(logs[0].changed_to.as_deref().unwrap()).unwrap();
    assert_eq!(
        sent,
        json!({ "lines": 1, "invited-suppliers": 1, "documents-for-suppliers": 1 })
    );
}

#[actix_rt::test]
async fn hsh_upload_carries_on_after_stopping() {
    let (service_provider, connection, base_dir) =
        setup("hsh_upload_carries_on_after_stopping").await;
    let server = MockServer::start();
    connect(&connection, &server.base_url());
    TenderRowRepository::new(&connection)
        .upsert_one(&confirmed_hsh_tender())
        .unwrap();
    add_line(&connection);
    add_document(&connection, &base_dir);
    invite(&connection, "invited_a", SUPPLIER_A);
    link(&connection, SUPPLIER_A, Some("org_a"));
    mock_sign_in(&server);
    let (store_id, user_id) = (mock_store_a().id, mock_user_account_a().id);
    let upload = || upload_tender_to_hsh(&service_provider, &store_id, &user_id, TENDER, &base_dir);

    // The first attempt sends the tender and its line, then HSH stops answering
    let mut insert = server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("mutation InsertTenderRequest(");
        then.status(200)
            .json_body(tender_request_body("insertTenderRequest", "STANDARD"));
    });
    let mut line = server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("mutation InsertTenderRequestLine(");
        then.status(200)
            .json_body(json!({ "data": { "insertTenderRequestLine": { "id": "hsh_line" } } }));
    });
    let mut down = server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("query TenderRequestUploads(");
        then.status(503).body("Service Unavailable");
    });

    // covers: OMS-REG-PRCM-HSH-03.10
    let result = upload().await;
    assert!(matches!(
        result,
        Err(Error::Hsh(super::HshError::CannotReach(_)))
    ));
    let tender = TenderRowRepository::new(&connection)
        .find_one_by_id(TENDER)
        .unwrap()
        .unwrap();
    assert_eq!(tender.hsh_uploaded_datetime, None);
    assert!(tender_logs(&connection, TENDER, ActivityLogType::TenderUploadedToHsh).is_empty());

    // covers: OMS-REG-PRCM-HSH-03.11 — HSH has the tender, its line and the document (its
    // answer to the stopped upload was lost); only the invitation is sent
    insert.delete();
    line.delete();
    down.delete();
    server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("mutation InsertTenderRequest(");
        then.status(200)
            .json_body(already("TenderRequestAlreadyExists"));
    });
    let found = server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("query TenderRequests(");
        then.status(200)
            .json_body(json!({ "data": { "tenderRequests": {
            "totalCount": 1,
            "nodes": [tender_request_body("x", "STANDARD")["data"]["x"]]
        } } }));
    });
    let line_again = server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("mutation InsertTenderRequestLine(");
        then.status(200)
            .json_body(already("TenderRequestLineAlreadyExists"));
    });
    server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("query TenderRequestUploads(");
        then.status(200).json_body(json!({ "data": { "tenderRequestUploads": {
            "totalCount": 1,
            "nodes": [{ "id": "hsh_file", "fileName": "terms-v2.pdf", "description": "terms-v2.pdf" }]
        } } }));
    });
    let file = server.mock(|when, then| {
        when.method(POST)
            .path(format!("/files/tender_requests/{TENDER}"));
        then.status(200).json_body(json!([]));
    });
    let invitation = server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("mutation InviteSupplier(");
        then.status(200)
            .json_body(json!({ "data": { "inviteSupplier": { "id": "invite_a" } } }));
    });

    let tender = upload().await.unwrap();
    found.assert();
    line_again.assert();
    file.assert_calls(0);
    invitation.assert();
    assert!(tender.hsh_uploaded_datetime.is_some());
    assert_eq!(
        tender_logs(&connection, TENDER, ActivityLogType::TenderUploadedToHsh).len(),
        1
    );
}

/// The upload against a real HSH, when one is named (scripts/hsh/README.md, "The client's live
/// test"). `HSH_TEST_SUPPLIER_ID` is an HSH supplier organisation to invite, such as one
/// `seed_hsh.py setup` prints. Without the variables it does nothing, so CI skips it.
#[actix_rt::test]
async fn hsh_upload_against_real_hsh() {
    use super::{
        HshClient,
        types::{HshFile, HshInsertTenderRequestLine, HshTenderRequestStatus, HshWorkflowType},
        upload::{HshUploadPlan, send_hsh_upload},
    };

    let (Ok(url), Ok(username), Ok(password)) = (
        std::env::var("HSH_TEST_URL"),
        std::env::var("HSH_TEST_USERNAME"),
        std::env::var("HSH_TEST_PASSWORD"),
    ) else {
        return;
    };
    let settings = HshSettings {
        is_enabled: true,
        url,
        username,
        password,
        ..Default::default()
    };
    let id = format!("oms_upload_test_{}", util::uuid::uuid());
    let plan = HshUploadPlan {
        store_id: mock_store_a().id,
        tender_id: id.clone(),
        settings: settings.clone(),
        description: "open mSupply upload test".to_string(),
        closing_datetime: Utc::now() + Duration::days(7),
        incoterm: Some("CIF".to_string()),
        is_governance: true,
        lines: vec![HshInsertTenderRequestLine {
            id: format!("{id}_line"),
            tender_request_id: id.clone(),
            item_id: "item".to_string(),
            item_name: "Amoxicillin 250mg".to_string(),
            item_code: "AMOX250".to_string(),
            universal_code: None,
            units: "Tablet".to_string(),
            unit_quantity: 200.0,
            number_of_packs: 10.0,
            preferred_pack_size: 20.0,
            conditions: "".to_string(),
            comments: "".to_string(),
            msupply_line_number: 1,
            product_specifications: Some("BP".to_string()),
        }],
        documents: vec![HshFile {
            file_name: "terms.txt".to_string(),
            description: "terms.txt".to_string(),
            mime_type: Some("text/plain".to_string()),
            bytes: b"Terms and conditions".to_vec(),
        }],
        invitations: std::env::var("HSH_TEST_SUPPLIER_ID").into_iter().collect(),
    };
    let client = HshClient::new(settings).unwrap();

    // covers: OMS-REG-PRCM-HSH-03.1, OMS-REG-PRCM-HSH-03.11 — a second run finds every part on
    // HSH and sends nothing twice
    send_hsh_upload(&client, &plan).await.unwrap();
    send_hsh_upload(&client, &plan).await.unwrap();

    let organisation = client.organisation().await.unwrap();
    let request = client
        .tender_request(&organisation.id, &id)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(request.status, HshTenderRequestStatus::Draft);
    assert_eq!(request.workflow_type, HshWorkflowType::Governance);
    assert_eq!(request.line_count, 1);
    let uploads = client
        .tender_request_uploads(&organisation.id, &id)
        .await
        .unwrap();
    assert_eq!(uploads.len(), 1);
    assert_eq!(uploads[0].file_name, "terms.txt");
    let invited = client.quote_summaries(&id).await.unwrap();
    assert_eq!(invited.len(), plan.invitations.len());
}
