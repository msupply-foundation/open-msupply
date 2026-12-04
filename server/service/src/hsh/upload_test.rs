//! Uploading a tender to HSH and publishing it there
//! (spec/procurement/hsh/cases/OMS-REG-PRCM-HSH-03, OMS-REG-PRCM-HSH-04), against a mock HSH that
//! answers as HSH's own API does (the `health-supply-hub` repo: its GraphQL error `details` codes
//! and its `/files/tender_requests/{id}` route).

use chrono::{Duration, NaiveDateTime, Timelike, Utc};
use httpmock::{Method::POST, MockServer};
use repository::{
    ActivityLogType, TenderAdvertisingRoute, TenderDocumentPurpose, TenderDocumentRow,
    TenderDocumentRowRepository, TenderDocumentVersionRow, TenderDocumentVersionRowRepository,
    TenderLineRow, TenderLineRowRepository, TenderRow, TenderRowRepository, TenderStatus,
    TenderSupplierAddedBy, TenderSupplierRow, TenderSupplierRowRepository, TenderWorkflow,
    mock::{MockDataInserts, mock_item_a, mock_store_a, mock_user_account_a},
    test_db::setup_all,
};
use serde_json::json;

use super::{
    HshError, HshSettings,
    settings::set_hsh_settings,
    upload::{
        HshUploadSent, HshUploadStep, UploadTenderToHshError as Error, prepare_hsh_upload,
        record_hsh_upload, start_hsh_upload, upload_tender_to_hsh,
    },
};
use crate::{
    NullableUpdate,
    service_provider::ServiceProvider,
    static_files::{StaticFileCategory, StaticFileService},
    sync::test_util_set_is_central_server,
    tender::{
        ReturnTenderToPlanningError, ReturnTenderToPlanningInput,
        test_util::{tender_logs, tender_row},
    },
    tender_document::TENDER_DOCUMENT_TABLE_NAME,
    tender_supplier::{
        DeleteTenderSupplierError, UpdateTenderAdvertisingRouteError,
        UpdateTenderAdvertisingRouteInput, UpdateTenderSupplierError, UpdateTenderSupplierInput,
        test_util::{SUPPLIER_A, seed_supplier_names},
    },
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
        advertising_route: Some(TenderAdvertisingRoute::Hsh),
        description: Some("Antibiotics 2027".to_string()),
        incoterm: Some(repository::Incoterm::Cif),
        response_deadline_datetime: Some(now() + Duration::days(7)),
        ..tender_row(TENDER, 1, TenderStatus::Confirmed)
    }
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
    for (index, name) in ["Terms of supply v1.pdf", "Terms of supply v2.pdf"]
        .into_iter()
        .enumerate()
    {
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
        TenderDocumentVersionRowRepository::new(connection)
            .upsert_one(&TenderDocumentVersionRow {
                id: file.id,
                tender_document_id: "hsh_document".to_string(),
                file_name: name.to_string(),
                mime_type: Some("application/pdf".to_string()),
                created_datetime: now() - Duration::hours(2 - index as i64),
                created_by: mock_user_account_a().id,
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
    json!({ "data": { field: tender_request_node("DRAFT", workflow) } })
}

/// When the mock HSH publishes a tender request
const PUBLISHED: &str = "2026-11-25T03:04:05Z";

fn tender_request_node(status: &str, workflow: &str) -> serde_json::Value {
    json!({
        "id": TENDER, "description": "Antibiotics 2027", "status": status,
        "createdDatetime": "2026-11-24T00:00:00Z", "modifiedDatetime": "2026-11-24T00:00:00Z",
        "publishedDatetime": if status == "DRAFT" { serde_json::Value::Null } else { json!(PUBLISHED) },
        "closingDatetime": "2026-12-01T00:00:00Z",
        "organisationId": "purchaser_org", "lineCount": 1, "incoterm": "CIF",
        "workflowType": workflow, "quotesDownloadable": false
    })
}

/// HSH's list of the organisation's tender requests, holding this one at `status`
fn tender_requests_body(status: &str) -> serde_json::Value {
    json!({ "data": { "tenderRequests": {
        "totalCount": 1, "nodes": [tender_request_node(status, "STANDARD")]
    } } })
}

/// HSH reading the tender request as a draft, and publishing it as its Publish Tender button
/// does: status Open with the workflow
fn mock_publish<'a>(server: &'a MockServer, workflow: &str) -> httpmock::Mock<'a> {
    server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("query TenderRequests(");
        then.status(200).json_body(tender_requests_body("DRAFT"));
    });
    let workflow = workflow.to_string();
    server.mock(move |when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("mutation UpdateTenderRequest(")
            .body_includes("\"status\":\"OPEN\"")
            .body_includes(format!("\"workflowType\":\"{workflow}\""));
        then.status(200).json_body(
            json!({ "data": { "updateTenderRequest": tender_request_node("OPEN", &workflow) } }),
        );
    })
}

fn published_at() -> NaiveDateTime {
    chrono::DateTime::parse_from_rfc3339(PUBLISHED)
        .unwrap()
        .naive_utc()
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
            advertising_route: Some(TenderAdvertisingRoute::Other),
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

    // covers: OMS-REG-PRCM-HSH-03.22 — uploaded and published
    tenders
        .upsert_one(&TenderRow {
            status: TenderStatus::Advertised,
            hsh_uploaded_datetime: Some(now()),
            hsh_uploaded_by: Some(mock_user_account_a().id),
            ..confirmed_hsh_tender()
        })
        .unwrap();
    assert_eq!(prepare(), Err(Error::AlreadyUploaded));

    // Uploaded and still Confirmed, as publishing stopped: only publishing is left, whatever the
    // deadline, so nothing is read to send again
    tenders
        .upsert_one(&TenderRow {
            hsh_uploaded_datetime: Some(now()),
            hsh_uploaded_by: Some(mock_user_account_a().id),
            response_deadline_datetime: Some(now() - Duration::minutes(1)),
            ..confirmed_hsh_tender()
        })
        .unwrap();
    let plan = prepare().unwrap();
    assert!(plan.already_uploaded);
    assert!(plan.lines.is_empty() && plan.documents.is_empty());
}

#[actix_rt::test]
async fn hsh_upload_publishes_before_the_advertisement_date() {
    let (service_provider, connection, base_dir) =
        setup("hsh_upload_publishes_before_the_advertisement_date").await;
    let server = MockServer::start();
    connect(&connection, &server.base_url());
    TenderRowRepository::new(&connection)
        .upsert_one(&TenderRow {
            planned_advertisement_datetime: Some(now() + Duration::days(3)),
            ..confirmed_hsh_tender()
        })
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

    let publish = mock_publish(&server, "STANDARD");

    // covers: OMS-REG-PRCM-HSH-03.14, OMS-REG-PRCM-HSH-03.19 — published though the
    // advertisement date is three days away, as HSH has no scheduled publishing
    let tender = upload_tender_to_hsh(
        &service_provider,
        &mock_store_a().id,
        &mock_user_account_a().id,
        TENDER,
        &base_dir,
    )
    .await
    .unwrap();
    publish.assert();
    assert!(tender.hsh_uploaded_datetime.is_some());
    assert_eq!(tender.status, TenderStatus::Advertised);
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
    mock_sign_in(&server);

    // covers: OMS-REG-PRCM-HSH-03.18 — created under the user's organisation, with the tender's
    // id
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
    // covers: OMS-REG-PRCM-HSH-03.18, OMS-REG-PRCM-HSH-03.9 — published as Governance, in the
    // same action
    let publish = mock_publish(&server, "GOVERNANCE");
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
    // covers: OMS-REG-PRCM-HSH-03.8 — the latest version only, its file name as the part's name
    // (HSH's description for it) as a browser sends it: HSH reads no `name*=`, so a name with a
    // space has to arrive as written
    let file = server.mock(|when, then| {
        when.method(POST)
            .path(format!("/files/tender_requests/{TENDER}"))
            .header("authorization", "Bearer t1")
            .body_includes(
                "Content-Disposition: form-data; name=\"Terms of supply v2.pdf\"; \
                 filename=\"Terms of supply v2.pdf\"\r\n",
            );
        then.status(200).json_body(json!([{
            "id": "hsh_file", "name": "Terms of supply v2.pdf", "filename": "Terms of supply v2.pdf",
            "mime_type": "application/pdf"
        }]));
    });
    // covers: OMS-REG-PRCM-HSH-03.23
    let invitation = server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("mutation InviteSupplier(");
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
    publish.assert();
    line.assert();
    file.assert();
    invitation.assert_calls(0);

    // covers: OMS-REG-PRCM-HSH-03.13
    assert!(tender.hsh_uploaded_datetime.unwrap() >= before);
    assert_eq!(tender.hsh_uploaded_by, Some(mock_user_account_a().id));
    let logs = tender_logs(&connection, TENDER, ActivityLogType::TenderUploadedToHsh);
    assert_eq!(logs.len(), 1);
    let sent: serde_json::Value =
        serde_json::from_str(logs[0].changed_to.as_deref().unwrap()).unwrap();
    assert_eq!(sent, json!({ "lines": 1, "documents-for-suppliers": 1 }));

    // covers: OMS-REG-PRCM-HSH-04.10 — Advertised, dated when HSH published it, and logged
    assert_eq!(tender.status, TenderStatus::Advertised);
    assert_eq!(tender.advertised_datetime, Some(published_at()));
    assert_eq!(
        tender_logs(&connection, TENDER, ActivityLogType::TenderPublishedOnHsh).len(),
        1
    );
}

#[actix_rt::test]
async fn hsh_upload_sends_a_document_name_as_written() {
    use super::{HshClient, types::HshFile};

    let server = MockServer::start();
    mock_sign_in(&server);
    let client = HshClient::new(HshSettings {
        is_enabled: true,
        url: server.base_url(),
        username: "integration".to_string(),
        password: "secret".to_string(),
        ..Default::default()
    })
    .unwrap();
    let document = |description: &str, file_name: &str| HshFile {
        file_name: file_name.to_string(),
        description: description.to_string(),
        mime_type: Some("application/pdf".to_string()),
        bytes: bytes::Bytes::from_static(b"Terms"),
    };

    // covers: OMS-REG-PRCM-HSH-03.8 — accents, `#` and `%` go out as written inside `name="…"`,
    // never as reqwest's percent-encoded `name*=utf-8''…`, which HSH doesn't read
    let mut accented = server.mock(|when, then| {
        when.method(POST)
            .path(format!("/files/tender_requests/{TENDER}"))
            .body_includes(r#"Content-Disposition: form-data; name="Términos #2 100%.pdf";"#)
            .body_excludes("name*=");
        then.status(200).json_body(json!([{
            "id": "hsh_file", "name": "Términos #2 100%.pdf",
            "filename": "Términos #2 100%.pdf", "mime_type": "application/pdf"
        }]));
    });
    let sent = client
        .upload_tender_request_file(
            TENDER,
            &document("Términos #2 100%.pdf", "Términos #2 100%.pdf"),
        )
        .await
        .unwrap();
    accented.assert();
    assert_eq!(sent[0].description, "Términos #2 100%.pdf");
    accented.delete();

    // covers: OMS-REG-PRCM-HSH-03.8 — `"` and `\` are escaped as an RFC quoted string, which HSH
    // reads back as written
    let mut quoted = server.mock(|when, then| {
        when.method(POST)
            .path(format!("/files/tender_requests/{TENDER}"))
            .body_includes(
                r#"Content-Disposition: form-data; name="Terms \"final\" C:\\v2.pdf"; filename="Terms \"final\" C:\\v2.pdf""#,
            );
        then.status(200).json_body(json!([{
            "id": "hsh_file", "name": "Terms \"final\" C:\\v2.pdf",
            "filename": "Terms \"final\" C:\\v2.pdf", "mime_type": "application/pdf"
        }]));
    });
    let sent = client
        .upload_tender_request_file(
            TENDER,
            &document(r#"Terms "final" C:\v2.pdf"#, r#"Terms "final" C:\v2.pdf"#),
        )
        .await
        .unwrap();
    quoted.assert();
    assert_eq!(sent[0].description, r#"Terms "final" C:\v2.pdf"#);
    quoted.delete();

    // A line break would end the header, so it goes as a space
    let line_break = server.mock(|when, then| {
        when.method(POST)
            .path(format!("/files/tender_requests/{TENDER}"))
            .body_includes(
                "Content-Disposition: form-data; name=\"Terms of  supply.pdf\"; \
                 filename=\"terms.pdf\"\r\n",
            );
        then.status(200).json_body(json!([{
            "id": "hsh_file", "name": "Terms of  supply.pdf", "filename": "terms.pdf",
            "mime_type": "application/pdf"
        }]));
    });
    client
        .upload_tender_request_file(TENDER, &document("Terms of\r\nsupply.pdf", "terms.pdf"))
        .await
        .unwrap();
    line_break.assert();
}

#[actix_rt::test]
async fn hsh_upload_finishes_publishing() {
    let (service_provider, connection, base_dir) = setup("hsh_upload_finishes_publishing").await;
    let server = MockServer::start();
    connect(&connection, &server.base_url());
    TenderRowRepository::new(&connection)
        .upsert_one(&confirmed_hsh_tender())
        .unwrap();
    add_line(&connection);
    add_document(&connection, &base_dir);
    mock_sign_in(&server);
    let (store_id, user_id) = (mock_store_a().id, mock_user_account_a().id);
    let upload = || upload_tender_to_hsh(&service_provider, &store_id, &user_id, TENDER, &base_dir);

    let insert = server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("mutation InsertTenderRequest(");
        then.status(200)
            .json_body(tender_request_body("insertTenderRequest", "STANDARD"));
    });
    let line = server.mock(|when, then| {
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
    let file = server.mock(|when, then| {
        when.method(POST)
            .path(format!("/files/tender_requests/{TENDER}"));
        then.status(200).json_body(json!([]));
    });
    server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("query TenderRequests(");
        then.status(200).json_body(tender_requests_body("DRAFT"));
    });
    // Every part reaches HSH, then publishing is refused
    let mut refused = server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("mutation UpdateTenderRequest(");
        then.status(200).json_body(already("NotAuthorised"));
    });

    // covers: OMS-REG-PRCM-HSH-03.20
    let result = upload().await;
    assert!(matches!(result, Err(Error::PublishFailed(_))), "{result:?}");
    let tender = TenderRowRepository::new(&connection)
        .find_one_by_id_any_store(TENDER)
        .unwrap()
        .unwrap();
    assert!(tender.hsh_uploaded_datetime.is_some());
    assert_eq!(tender.status, TenderStatus::Confirmed);
    insert.assert_calls(1);
    line.assert_calls(1);
    file.assert_calls(1);

    // covers: OMS-REG-PRCM-HSH-03.21 — uploading again publishes it and sends no part again
    refused.delete();
    let publish = server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("mutation UpdateTenderRequest(")
            .body_includes("\"status\":\"OPEN\"");
        then.status(200).json_body(
            json!({ "data": { "updateTenderRequest": tender_request_node("OPEN", "STANDARD") } }),
        );
    });
    let tender = upload().await.unwrap();
    publish.assert_calls(1);
    insert.assert_calls(1);
    line.assert_calls(1);
    file.assert_calls(1);
    assert_eq!(tender.status, TenderStatus::Advertised);
    assert_eq!(tender.advertised_datetime, Some(published_at()));
    assert_eq!(
        tender_logs(&connection, TENDER, ActivityLogType::TenderUploadedToHsh).len(),
        1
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
        Err(Error::SendFailed {
            step: HshUploadStep::DocumentsForSuppliers,
            document: None,
            error: HshError::CannotReach(_)
        })
    ));
    let tender = TenderRowRepository::new(&connection)
        .find_one_by_id_any_store(TENDER)
        .unwrap()
        .unwrap();
    assert_eq!(tender.hsh_uploaded_datetime, None);
    assert!(tender_logs(&connection, TENDER, ActivityLogType::TenderUploadedToHsh).is_empty());

    // covers: OMS-REG-PRCM-HSH-03.11 — HSH has the tender, its line and the document (its
    // answer to the stopped upload was lost); none is sent again, and it is published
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
    let found = mock_publish(&server, "STANDARD");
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
            "nodes": [{ "id": "hsh_file", "fileName": "Terms of supply v2.pdf", "description": "Terms of supply v2.pdf" }]
        } } }));
    });
    let file = server.mock(|when, then| {
        when.method(POST)
            .path(format!("/files/tender_requests/{TENDER}"));
        then.status(200).json_body(json!([]));
    });

    let tender = upload().await.unwrap();
    found.assert();
    line_again.assert();
    file.assert_calls(0);
    assert!(tender.hsh_uploaded_datetime.is_some());
    assert_eq!(tender.status, TenderStatus::Advertised);
    assert_eq!(
        tender_logs(&connection, TENDER, ActivityLogType::TenderUploadedToHsh).len(),
        1
    );
}

#[actix_rt::test]
async fn hsh_upload_stopped_part_way_carries_on_after_the_deadline() {
    let (service_provider, connection, base_dir) =
        setup("hsh_upload_stopped_part_way_carries_on_after_the_deadline").await;
    let server = MockServer::start();
    connect(&connection, &server.base_url());
    TenderRowRepository::new(&connection)
        .upsert_one(&confirmed_hsh_tender())
        .unwrap();
    add_line(&connection);
    add_document(&connection, &base_dir);
    mock_sign_in(&server);
    let (store_id, user_id) = (mock_store_a().id, mock_user_account_a().id);
    let upload = || upload_tender_to_hsh(&service_provider, &store_id, &user_id, TENDER, &base_dir);

    // HSH takes the tender request, then stops answering before its line
    let mut insert = server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("mutation InsertTenderRequest(");
        then.status(200)
            .json_body(tender_request_body("insertTenderRequest", "STANDARD"));
    });
    let mut down = server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("mutation InsertTenderRequestLine(");
        then.status(503).body("Service Unavailable");
    });
    let result = upload().await;
    // covers: OMS-REG-PRCM-HSH-03.35 — it stopped at the lines, so the tender request is on HSH
    assert!(
        matches!(
            result,
            Err(Error::SendFailed {
                step: HshUploadStep::Lines,
                ..
            })
        ),
        "{result:?}"
    );
    assert!(
        read_tender(&connection)
            .hsh_upload_started_datetime
            .is_some()
    );

    // The deadline passes before anyone uploads again
    TenderRowRepository::new(&connection)
        .upsert_one(&TenderRow {
            response_deadline_datetime: Some(now() - Duration::minutes(1)),
            ..read_tender(&connection)
        })
        .unwrap();

    // covers: OMS-REG-PRCM-HSH-03.29
    // The upload started, so the tender is held and can't go back to Planning. Uploading again
    // isn't refused for the deadline: it sends the rest and publishes the tender
    insert.delete();
    down.delete();
    server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("mutation InsertTenderRequest(");
        then.status(200)
            .json_body(already("TenderRequestAlreadyExists"));
    });
    let found = mock_publish(&server, "STANDARD");
    let line = server.mock(|when, then| {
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
    let file = server.mock(|when, then| {
        when.method(POST)
            .path(format!("/files/tender_requests/{TENDER}"));
        then.status(200).json_body(json!([]));
    });

    let tender = upload().await.unwrap();
    found.assert();
    line.assert_calls(1);
    file.assert_calls(1);
    assert!(tender.hsh_uploaded_datetime.is_some());
    assert_eq!(tender.status, TenderStatus::Advertised);
}

/// The upload and publishing against a real HSH, when one is named (scripts/hsh/README.md, "The
/// client's live test"), and the first check after it. Without the variables it does nothing, so
/// CI skips it. Each run leaves a published test tender on that HSH.
#[actix_rt::test]
async fn hsh_upload_against_real_hsh() {
    use super::{
        HshClient,
        check::apply_hsh_check,
        types::{HshFile, HshInsertTenderRequestLine, HshTenderRequestStatus, HshWorkflowType},
        upload::{HshUploadPlan, publish_on_hsh, send_hsh_upload},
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
        // To the nanosecond, as a deadline can be held finer than HSH holds it
        closing_datetime: Utc::now() + Duration::days(7),
        incoterm: Some("CIF".to_string()),
        is_governance: true,
        already_uploaded: false,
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
            bytes: bytes::Bytes::from_static(b"Terms and conditions"),
        }],
    };
    let client = HshClient::new(settings).unwrap();

    // covers: OMS-REG-PRCM-HSH-03.18, OMS-REG-PRCM-HSH-03.11 — a second run finds every part on
    // HSH and sends nothing twice
    let organisation = client.organisation().await.unwrap();
    send_hsh_upload(&client, &organisation.id, &plan)
        .await
        .unwrap();
    send_hsh_upload(&client, &organisation.id, &plan)
        .await
        .unwrap();

    let request = client
        .tender_request(&organisation.id, &id)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(request.status, HshTenderRequestStatus::Draft);
    assert_eq!(request.line_count, 1);

    // covers: OMS-REG-PRCM-HSH-03.18, OMS-REG-PRCM-HSH-03.9 — published with its workflow, as the
    // integration user, by the mutation HSH's own Publish Tender button uses. Publishing again
    // finds it published and changes nothing.
    let published = publish_on_hsh(&client, &id, true).await.unwrap();
    assert_eq!(published.status, HshTenderRequestStatus::Open);
    assert_eq!(published.workflow_type, HshWorkflowType::Governance);
    assert!(published.published_datetime.is_some());
    let again = publish_on_hsh(&client, &id, true).await.unwrap();
    assert_eq!(again.published_datetime, published.published_datetime);
    let uploads = client
        .tender_request_uploads(&organisation.id, &id)
        .await
        .unwrap();
    assert_eq!(uploads.len(), 1);
    assert_eq!(uploads[0].file_name, "terms.txt");
    // covers: OMS-REG-PRCM-HSH-03.23
    let summaries = client.quote_summaries(&id).await.unwrap();
    assert!(summaries.is_empty());

    // covers: OMS-REG-PRCM-HSH-07.3 — the first check after the upload finds the closing date the
    // upload sent, as HSH holds it: it keeps the tender's deadline and logs no change
    let (_, connection, connection_manager, _) =
        setup_all("hsh_upload_against_real_hsh", MockDataInserts::all()).await;
    let deadline = Some(plan.closing_datetime.naive_utc());
    TenderRowRepository::new(&connection)
        .upsert_one(&TenderRow {
            advertising_route: Some(TenderAdvertisingRoute::Hsh),
            response_deadline_datetime: deadline,
            hsh_uploaded_datetime: Some(now()),
            hsh_uploaded_by: Some(mock_user_account_a().id),
            ..tender_row(&id, 1, TenderStatus::Confirmed)
        })
        .unwrap();
    let on_hsh = client
        .tender_request(&organisation.id, &id)
        .await
        .unwrap()
        .unwrap();
    let ctx = ServiceProvider::new(connection_manager)
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let check = apply_hsh_check(
        &ctx,
        &mock_store_a().id,
        &id,
        &on_hsh,
        &summaries,
        &chrono::FixedOffset::east_opt(0).unwrap(),
    )
    .unwrap();
    assert_eq!(check.tender.status, TenderStatus::Advertised);
    assert_eq!(check.tender.response_deadline_datetime, deadline);
    assert!(
        tender_logs(
            &connection,
            &id,
            ActivityLogType::TenderClosingDateChangedOnHsh
        )
        .is_empty()
    );
}

/// The tender as the database has it
fn read_tender(connection: &repository::StorageConnection) -> TenderRow {
    TenderRowRepository::new(connection)
        .find_one_by_id_any_store(TENDER)
        .unwrap()
        .unwrap()
}

/// What a held tender refuses: returning to Planning, a route change, removing a supplier and
/// changing its dates. Each is refused and changes nothing.
fn assert_held(service_provider: &ServiceProvider, connection: &repository::StorageConnection) {
    let ctx = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let store_id = mock_store_a().id;
    assert_eq!(
        service_provider.tender_service.return_tender_to_planning(
            &ctx,
            &store_id,
            ReturnTenderToPlanningInput {
                id: TENDER.to_string()
            }
        ),
        Err(ReturnTenderToPlanningError::TenderUploadedToHsh)
    );
    assert_eq!(
        service_provider
            .tender_supplier_service
            .update_tender_advertising_route(
                &ctx,
                &store_id,
                UpdateTenderAdvertisingRouteInput {
                    tender_id: TENDER.to_string(),
                    advertising_route: TenderAdvertisingRoute::Other,
                    user_can_confirm: true,
                }
            ),
        Err(UpdateTenderAdvertisingRouteError::RouteLocked)
    );
    let removed = service_provider
        .tender_supplier_service
        .delete_tender_suppliers(&ctx, &store_id, vec!["held_supplier".to_string()]);
    assert_eq!(
        removed[0].result,
        Err(DeleteTenderSupplierError::TenderUploadedToHsh)
    );
    assert_eq!(
        service_provider
            .tender_supplier_service
            .update_tender_supplier(
                &ctx,
                &store_id,
                UpdateTenderSupplierInput {
                    id: "held_supplier".to_string(),
                    date_sent: Some(NullableUpdate {
                        value: Some(now().date())
                    }),
                    ..Default::default()
                },
                now().date(),
            ),
        Err(UpdateTenderSupplierError::DatesFromHsh)
    );
    let tender = read_tender(connection);
    assert_eq!(tender.status, TenderStatus::Confirmed);
    assert_eq!(tender.advertising_route, Some(TenderAdvertisingRoute::Hsh));
    assert!(
        TenderSupplierRowRepository::new(connection)
            .find_one_by_id_any_store("held_supplier")
            .unwrap()
            .is_some()
    );
}

/// A supplier invited before the tender moved onto HSH, as a database from before the HSH route
/// can hold, so removing one can be tried
fn add_held_supplier(connection: &repository::StorageConnection) {
    TenderSupplierRowRepository::new(connection)
        .upsert_one(&TenderSupplierRow {
            id: "held_supplier".to_string(),
            tender_id: TENDER.to_string(),
            supplier_name_id: SUPPLIER_A.to_string(),
            added_by: TenderSupplierAddedBy::User,
            ..Default::default()
        })
        .unwrap();
}

#[actix_rt::test]
async fn hsh_upload_stopped_part_way_holds_the_tender() {
    let (service_provider, connection, base_dir) =
        setup("hsh_upload_stopped_part_way_holds_the_tender").await;
    let server = MockServer::start();
    connect(&connection, &server.base_url());
    TenderRowRepository::new(&connection)
        .upsert_one(&confirmed_hsh_tender())
        .unwrap();
    add_line(&connection);
    add_document(&connection, &base_dir);
    add_held_supplier(&connection);
    mock_sign_in(&server);
    let (store_id, user_id) = (mock_store_a().id, mock_user_account_a().id);

    // HSH takes the tender request and its line, then stops answering before the documents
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
        then.status(503).body("Service Unavailable");
    });

    // covers: OMS-REG-PRCM-HSH-03.35 — a stop at the listing of the documents already on HSH,
    // before any file is sent, is a stop at the documents for suppliers, with no document named
    let result =
        upload_tender_to_hsh(&service_provider, &store_id, &user_id, TENDER, &base_dir).await;
    assert!(matches!(
        result,
        Err(Error::SendFailed {
            step: HshUploadStep::DocumentsForSuppliers,
            document: None,
            ..
        })
    ));

    // covers: OMS-REG-PRCM-HSH-03.26, OMS-REG-PRCM-HSH-05.13, OMS-REG-PRCM-HSH-05.14,
    // OMS-REG-PRCM-HSH-05.15, OMS-REG-PRCM-SRC-01.22
    // Part of the tender is on HSH, which can't be corrected there: the upload is marked started,
    // not uploaded, and the tender is held as it is until it is uploaded again
    let tender = read_tender(&connection);
    assert!(tender.hsh_upload_started_datetime.is_some());
    assert_eq!(tender.hsh_uploaded_datetime, None);
    assert_held(&service_provider, &connection);
}

#[actix_rt::test]
async fn hsh_upload_refused_at_a_document_says_the_tender_and_lines_reached_hsh() {
    let (service_provider, connection, base_dir) =
        setup("hsh_upload_refused_at_a_document_says_the_tender_and_lines_reached_hsh").await;
    let server = MockServer::start();
    connect(&connection, &server.base_url());
    TenderRowRepository::new(&connection)
        .upsert_one(&confirmed_hsh_tender())
        .unwrap();
    add_line(&connection);
    add_document(&connection, &base_dir);
    mock_sign_in(&server);

    // HSH takes the tender request and its line, then refuses the document
    let insert = server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("mutation InsertTenderRequest(");
        then.status(200)
            .json_body(tender_request_body("insertTenderRequest", "STANDARD"));
    });
    let line = server.mock(|when, then| {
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
    let refused = server.mock(|when, then| {
        when.method(POST)
            .path(format!("/files/tender_requests/{TENDER}"));
        then.status(400)
            .body("No Content-Disposition `form-data` header");
    });

    let result = upload_tender_to_hsh(
        &service_provider,
        &mock_store_a().id,
        &mock_user_account_a().id,
        TENDER,
        &base_dir,
    )
    .await;
    insert.assert();
    line.assert();
    refused.assert();

    // covers: OMS-REG-PRCM-HSH-03.35 — the error names the step HSH refused, the documents for
    // suppliers, so the tender request and its lines are on HSH, and the document it refused;
    // HSH's own words go with it
    match result {
        Err(Error::SendFailed {
            step: HshUploadStep::DocumentsForSuppliers,
            document,
            error: HshError::Rejected { message, .. },
        }) => {
            assert_eq!(document.as_deref(), Some("Terms of supply v2.pdf"));
            assert_eq!(
                message,
                "No Content-Disposition `form-data` header (HTTP status 400 Bad Request)"
            );
        }
        other => panic!("{other:?}"),
    }
    let tender = read_tender(&connection);
    assert!(tender.hsh_upload_started_datetime.is_some());
    assert_eq!(tender.hsh_uploaded_datetime, None);
}

#[actix_rt::test]
async fn hsh_upload_that_reaches_nothing_leaves_the_tender_free() {
    let (service_provider, connection, base_dir) =
        setup("hsh_upload_that_reaches_nothing_leaves_the_tender_free").await;
    let server = MockServer::start();
    connect(&connection, &server.base_url());
    TenderRowRepository::new(&connection)
        .upsert_one(&confirmed_hsh_tender())
        .unwrap();
    add_line(&connection);
    // HSH can't be reached: not even the sign-in answers
    server.mock(|when, then| {
        when.method(POST).path("/graphql");
        then.status(503).body("Service Unavailable");
    });
    let (store_id, user_id) = (mock_store_a().id, mock_user_account_a().id);

    let result =
        upload_tender_to_hsh(&service_provider, &store_id, &user_id, TENDER, &base_dir).await;
    // covers: OMS-REG-PRCM-HSH-03.35 — stopped before sending began, so no step goes with it
    assert!(matches!(result, Err(Error::Hsh(_))));

    // covers: OMS-REG-PRCM-HSH-03.27
    // Nothing reached HSH, so nothing is held: the tender can go back to Planning
    assert_eq!(read_tender(&connection).hsh_upload_started_datetime, None);
    let ctx = service_provider.context(store_id.clone(), user_id).unwrap();
    let returned = service_provider
        .tender_service
        .return_tender_to_planning(
            &ctx,
            &store_id,
            ReturnTenderToPlanningInput {
                id: TENDER.to_string(),
            },
        )
        .unwrap();
    assert_eq!(returned.status, TenderStatus::Planning);
}

#[actix_rt::test]
async fn hsh_upload_stops_when_the_tender_changed() {
    let (service_provider, connection, base_dir) =
        setup("hsh_upload_stops_when_the_tender_changed").await;
    let server = MockServer::start();
    connect(&connection, &server.base_url());
    let tenders = TenderRowRepository::new(&connection);
    tenders.upsert_one(&confirmed_hsh_tender()).unwrap();
    add_line(&connection);
    add_held_supplier(&connection);
    let ctx = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let plan = prepare_hsh_upload(&ctx, &mock_store_a().id, TENDER, &base_dir, now()).unwrap();
    let sent = HshUploadSent {
        lines: 1,
        documents_for_suppliers: 0,
    };

    // covers: OMS-REG-PRCM-HSH-03.28
    // Returned to Planning between reading the tender and sending it: the upload doesn't start,
    // and marks nothing
    tenders
        .upsert_one(&TenderRow {
            status: TenderStatus::Planning,
            ..confirmed_hsh_tender()
        })
        .unwrap();
    assert_eq!(
        start_hsh_upload(&ctx, &plan, now()),
        Err(Error::TenderNotConfirmed)
    );
    assert_eq!(read_tender(&connection).hsh_upload_started_datetime, None);

    // Moved off HSH while the upload was sending: it isn't recorded, so it isn't published
    tenders.upsert_one(&confirmed_hsh_tender()).unwrap();
    start_hsh_upload(&ctx, &plan, now()).unwrap();
    tenders
        .upsert_one(&TenderRow {
            advertising_route: Some(TenderAdvertisingRoute::Other),
            ..read_tender(&connection)
        })
        .unwrap();
    assert_eq!(
        record_hsh_upload(&ctx, &plan, sent, now()),
        Err(Error::NotAdvertisedThroughHsh)
    );
    assert_eq!(read_tender(&connection).hsh_uploaded_datetime, None);
    assert!(tender_logs(&connection, TENDER, ActivityLogType::TenderUploadedToHsh).is_empty());

    // covers: OMS-REG-PRCM-HSH-03.26
    // While an upload is sending, it holds the tender: an approver's Return to Planning or route
    // change made meanwhile is refused, so the upload records and publishes what it read
    tenders.upsert_one(&confirmed_hsh_tender()).unwrap();
    start_hsh_upload(&ctx, &plan, now()).unwrap();
    assert_held(&service_provider, &connection);
    let recorded = record_hsh_upload(&ctx, &plan, sent, now()).unwrap();
    assert!(recorded.hsh_uploaded_datetime.is_some());
    assert_eq!(recorded.status, TenderStatus::Confirmed);
}

#[actix_rt::test]
async fn hsh_upload_answered_withdrawn_is_not_published() {
    let (service_provider, connection, base_dir) =
        setup("hsh_upload_answered_withdrawn_is_not_published").await;
    let server = MockServer::start();
    connect(&connection, &server.base_url());
    // Every part reached HSH, and publishing is all that is left
    TenderRowRepository::new(&connection)
        .upsert_one(&TenderRow {
            hsh_upload_started_datetime: Some(now()),
            hsh_uploaded_datetime: Some(now()),
            hsh_uploaded_by: Some(mock_user_account_a().id),
            ..confirmed_hsh_tender()
        })
        .unwrap();
    mock_sign_in(&server);
    // Someone withdrew it on HSH in the meantime
    server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("query TenderRequests(");
        then.status(200)
            .json_body(tender_requests_body("WITHDRAWN"));
    });

    // covers: OMS-REG-PRCM-HSH-03.20
    // HSH holds it withdrawn, not published: the upload says it wasn't published, and the
    // tender stays Confirmed
    let result = upload_tender_to_hsh(
        &service_provider,
        &mock_store_a().id,
        &mock_user_account_a().id,
        TENDER,
        &base_dir,
    )
    .await;
    assert!(matches!(result, Err(Error::PublishFailed(_))));
    assert_eq!(read_tender(&connection).status, TenderStatus::Confirmed);
}
