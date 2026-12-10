//! Checking an uploaded tender on HSH (spec/procurement/hsh/cases/OMS-REG-PRCM-HSH-04), and what
//! HSH locks once a tender is uploaded (OMS-REG-PRCM-HSH-05).

use chrono::{DateTime, Duration, FixedOffset, NaiveDate, Timelike, Utc};
use httpmock::{Method::POST, MockServer};
use repository::{
    ActivityLogType, NameRow, NameRowRepository, TenderAdvertisingRoute, TenderRow,
    TenderRowRepository, TenderStatus, TenderSupplierAddedBy, TenderSupplierRowRepository,
    mock::{MockDataInserts, mock_store_a, mock_user_account_a},
    test_db::setup_all,
};

use super::{
    HshSettings,
    check::{HshTenderState, apply_hsh_check, check_tender_on_hsh},
    settings::set_hsh_settings,
    types::{
        HshOrganisationRef, HshQuoteSummary, HshQuoteSummaryStatus, HshTenderRequest,
        HshTenderRequestStatus, HshWorkflowType,
    },
};
use crate::{
    NullableUpdate,
    service_provider::ServiceProvider,
    sync::test_util_set_is_central_server,
    tender::{
        ReturnTenderToPlanningError, ReturnTenderToPlanningInput,
        test_util::{tender_logs, tender_row, tender_supplier_row},
    },
    tender_evaluation::{EvaluationWriteCheckError, check_evaluation_open},
    tender_supplier::{
        DeleteTenderSupplierError, InsertTenderSupplier, InsertTenderSuppliersError,
        InsertTenderSuppliersInput, UpdateTenderSupplierError, UpdateTenderSupplierInput,
        delete::delete_tender_supplier,
        insert::insert_tender_suppliers,
        test_util::{SUPPLIER_A, SUPPLIER_B, SUPPLIER_C, seed_supplier_names},
        update::update_tender_supplier,
    },
};

const TENDER: &str = "hsh_check_tender";

/// The uploaded tender's response deadline, and the closing date the mocks of HSH hold unless a
/// test gives another: the same, so a check that isn't about the closing date saves none
const DEADLINE: &str = "2026-12-20T00:00:00Z";

fn utc(text: &str) -> DateTime<Utc> {
    DateTime::parse_from_rfc3339(text).unwrap().to_utc()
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

/// A confirmed tender on the HSH route, uploaded an hour ago, with HSH's closing date as its
/// response deadline
fn uploaded_tender() -> TenderRow {
    let now = Utc::now().naive_utc().with_nanosecond(0).unwrap();
    TenderRow {
        advertising_route: Some(TenderAdvertisingRoute::Hsh),
        response_deadline_datetime: Some(utc(DEADLINE).naive_utc()),
        hsh_uploaded_datetime: Some(now - Duration::hours(1)),
        hsh_uploaded_by: Some(mock_user_account_a().id),
        ..tender_row(TENDER, 1, TenderStatus::Confirmed)
    }
}

/// HSH's tender request for the uploaded tender, closing at the tender's own deadline
fn tender_request(status: HshTenderRequestStatus, published: Option<&str>) -> HshTenderRequest {
    HshTenderRequest {
        id: TENDER.to_string(),
        description: "Antibiotics".to_string(),
        status,
        created_datetime: utc("2026-11-20T00:00:00Z"),
        modified_datetime: utc("2026-11-20T00:00:00Z"),
        published_datetime: published.map(utc),
        closing_datetime: utc(DEADLINE),
        organisation_id: "purchaser_org".to_string(),
        line_count: 1,
        incoterm: None,
        workflow_type: HshWorkflowType::Standard,
        quotes_downloadable: false,
    }
}

fn summary(organisation_id: &str, name: &str, email_sent_at: Option<&str>) -> HshQuoteSummary {
    HshQuoteSummary {
        id: format!("summary_{organisation_id}"),
        organisation_id: organisation_id.to_string(),
        organisation: Some(HshOrganisationRef {
            id: organisation_id.to_string(),
            code: format!("code_{organisation_id}"),
            name: name.to_string(),
        }),
        status: HshQuoteSummaryStatus::Invited,
        line_count: 0,
        modified_datetime: None,
        invited_datetime: Some(utc("2026-11-20T00:00:00Z")),
        email_sent_at: email_sent_at.map(utc),
    }
}

fn link(connection: &repository::StorageConnection, name_id: &str, hsh_id: &str) {
    let names = NameRowRepository::new(connection);
    let name = names.find_one_by_id(name_id).unwrap().unwrap();
    names
        .upsert_one(&NameRow {
            hsh_id: Some(hsh_id.to_string()),
            ..name
        })
        .unwrap();
}

async fn setup(name: &str) -> (ServiceProvider, repository::StorageConnection) {
    let (_, connection, connection_manager, _) = setup_all(name, MockDataInserts::all()).await;
    seed_supplier_names(&connection);
    test_util_set_is_central_server(true);
    TenderRowRepository::new(&connection)
        .upsert_one(&uploaded_tender())
        .unwrap();
    (ServiceProvider::new(connection_manager), connection)
}

fn tender(connection: &repository::StorageConnection) -> TenderRow {
    TenderRowRepository::new(connection)
        .find_one_by_id_any_store(TENDER)
        .unwrap()
        .unwrap()
}

#[actix_rt::test]
async fn hsh_check_moves_a_published_tender_to_advertised() {
    let (service_provider, connection) =
        setup("hsh_check_moves_a_published_tender_to_advertised").await;
    let ctx = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let suppliers = TenderSupplierRowRepository::new(&connection);
    suppliers
        .upsert_one(&tender_supplier_row(
            "invited_a",
            TENDER,
            SUPPLIER_A,
            TenderSupplierAddedBy::User,
            None,
        ))
        .unwrap();
    link(&connection, SUPPLIER_A, "org_a");
    // Fiji: 12 hours ahead of UTC, so an email sent late on the 21st UTC is the 22nd there
    let fiji = FixedOffset::east_opt(12 * 3600).unwrap();
    let summaries = [
        summary("org_a", "Name SUPA", Some("2026-11-21T20:00:00Z")),
        summary("org_unlinked", "Coral Generics", None),
    ];

    // covers: OMS-REG-PRCM-HSH-04.13 — a draft on HSH, as the upload leaves it, changes nothing:
    // the tender stays Confirmed until it is published on HSH
    let check = apply_hsh_check(
        &ctx,
        &mock_store_a().id,
        TENDER,
        &tender_request(HshTenderRequestStatus::Draft, None),
        &[],
        &fiji,
    )
    .unwrap();
    assert_eq!(check.tender.status, TenderStatus::Confirmed);
    assert!(tender_logs(&connection, TENDER, ActivityLogType::TenderPublishedOnHsh).is_empty());

    // covers: OMS-REG-PRCM-HSH-04.2 — published on HSH: Advertised, dated when HSH published it,
    // and logged
    let check = apply_hsh_check(
        &ctx,
        &mock_store_a().id,
        TENDER,
        &tender_request(HshTenderRequestStatus::Open, Some("2026-11-21T09:30:00Z")),
        &summaries,
        &fiji,
    )
    .unwrap();
    assert_eq!(check.tender.status, TenderStatus::Advertised);
    assert_eq!(
        check.tender.advertised_datetime,
        Some(utc("2026-11-21T09:30:00Z").naive_utc())
    );
    assert_eq!(
        tender_logs(&connection, TENDER, ActivityLogType::TenderPublishedOnHsh).len(),
        1
    );

    // covers: OMS-REG-PRCM-HSH-04.3
    let invited = suppliers
        .find_one_by_id_any_store("invited_a")
        .unwrap()
        .unwrap();
    assert_eq!(invited.date_sent, NaiveDate::from_ymd_opt(2026, 11, 22));

    // The check still reports the organisations on HSH that no supplier is linked to. Nothing
    // shows them since the Source tab's warning was retired (HSH-04.9): the download lists them.
    let HshTenderState::Found(found) = check.state else {
        panic!("HSH was read");
    };
    let unlinked: Vec<&str> = found
        .unlinked_suppliers
        .iter()
        .map(|organisation| organisation.name.as_str())
        .collect();
    assert_eq!(unlinked, vec!["Coral Generics"]);

    // A later check doesn't move it again
    apply_hsh_check(
        &ctx,
        &mock_store_a().id,
        TENDER,
        &tender_request(HshTenderRequestStatus::Closed, Some("2026-11-21T09:30:00Z")),
        &summaries,
        &fiji,
    )
    .unwrap();
    assert_eq!(
        tender_logs(&connection, TENDER, ActivityLogType::TenderPublishedOnHsh).len(),
        1
    );
}

#[actix_rt::test]
async fn hsh_check_leaves_a_withdrawn_tender() {
    let (service_provider, connection) = setup("hsh_check_leaves_a_withdrawn_tender").await;
    // As stored, since the row is built from the time it was made
    let before = tender(&connection);
    let ctx = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();

    // covers: OMS-REG-PRCM-HSH-04.8 — HSH holds the tender's own closing date, so nothing
    // differs
    let check = apply_hsh_check(
        &ctx,
        &mock_store_a().id,
        TENDER,
        &HshTenderRequest {
            closing_datetime: before.response_deadline_datetime.unwrap().and_utc(),
            ..tender_request(
                HshTenderRequestStatus::Withdrawn,
                Some("2026-11-21T09:30:00Z"),
            )
        },
        &[],
        &FixedOffset::east_opt(0).unwrap(),
    )
    .unwrap();
    assert_eq!(check.tender.status, TenderStatus::Confirmed);
    let HshTenderState::Found(found) = check.state else {
        panic!("HSH was read");
    };
    assert_eq!(found.status, HshTenderRequestStatus::Withdrawn);
    assert_eq!(tender(&connection), before);
}

#[actix_rt::test]
async fn hsh_check_leaves_a_closed_tender_hsh_never_published() {
    let (service_provider, connection) =
        setup("hsh_check_leaves_a_closed_tender_hsh_never_published").await;
    let before = tender(&connection);
    let ctx = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();

    // covers: OMS-REG-PRCM-HSH-04.18 — Closed on HSH with no publish date: nobody published it,
    // so the tender stays Confirmed and nothing is logged
    let check = apply_hsh_check(
        &ctx,
        &mock_store_a().id,
        TENDER,
        &tender_request(HshTenderRequestStatus::Closed, None),
        &[],
        &FixedOffset::east_opt(0).unwrap(),
    )
    .unwrap();
    assert_eq!(check.tender.status, TenderStatus::Confirmed);
    assert!(tender_logs(&connection, TENDER, ActivityLogType::TenderPublishedOnHsh).is_empty());
    assert_eq!(tender(&connection), before);
}

#[actix_rt::test]
async fn hsh_check_leaves_a_draft_for_the_user_to_publish() {
    let (service_provider, connection) =
        setup("hsh_check_leaves_a_draft_for_the_user_to_publish").await;
    // As stored, since the row is built from the time it was made
    let before = tender(&connection);
    let server = MockServer::start();
    connect(&connection, &server.base_url());
    let node = |status: &str, published: serde_json::Value| {
        serde_json::json!({
            "id": TENDER, "description": "Antibiotics", "status": status,
            "createdDatetime": "2026-11-20T00:00:00Z", "modifiedDatetime": "2026-11-20T00:00:00Z",
            "publishedDatetime": published, "closingDatetime": "2026-12-20T00:00:00Z",
            "organisationId": "purchaser_org", "lineCount": 1, "incoterm": null,
            "workflowType": "STANDARD", "quotesDownloadable": false
        })
    };
    server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("authToken");
        then.status(200)
            .json_body(serde_json::json!({ "data": { "authToken": {
            "__typename": "AuthToken", "token": "t1"
        } } }));
    });
    server.mock(|when, then| {
        when.method(POST).path("/graphql").body_includes("query Me");
        then.status(200)
            .json_body(serde_json::json!({ "data": { "me": {
            "id": "user", "username": "integration", "displayName": "Integration",
            "organisation": { "id": "purchaser_org", "code": "MOH", "name": "Ministry of Health" }
        } } }));
    });
    let tender_requests = |status: &str, published: serde_json::Value| {
        let found = node(status, published);
        server.mock(move |when, then| {
            when.method(POST)
                .path("/graphql")
                .body_includes("query TenderRequests(");
            then.status(200)
                .json_body(serde_json::json!({ "data": { "tenderRequests": {
                "totalCount": 1, "nodes": [found]
            } } }));
        })
    };
    // Publishing is HSH's `updateTenderRequest` with the status Open, as its Publish Tender
    // button sends it. No check sends any change to the tender request
    let update = server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("mutation UpdateTenderRequest(");
        then.status(200)
            .json_body(serde_json::json!({ "errors": [{ "message": "not expected" }] }));
    });
    server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("query QuoteSummary(");
        then.status(200)
            .json_body(serde_json::json!({ "data": { "quoteSummary": {
            "__typename": "QuoteSummaryConnector", "totalCount": 0, "nodes": []
        } } }));
    });
    let (store_id, user_id) = (mock_store_a().id, mock_user_account_a().id);
    let check = |can_change_tender: bool| {
        check_tender_on_hsh(
            &service_provider,
            &store_id,
            &user_id,
            TENDER,
            FixedOffset::east_opt(0).unwrap(),
            can_change_tender,
        )
    };

    // covers: OMS-REG-PRCM-HSH-04.13 — uploaded, and still a draft on HSH: a check by a user who
    // can change the tender publishes nothing, and the tender stays Confirmed
    let mut draft = tender_requests("DRAFT", serde_json::Value::Null);
    let found = check(true).await.unwrap();
    update.assert_calls(0);
    assert_eq!(found.tender, before);
    assert_eq!(tender(&connection), before);
    assert!(matches!(found.state, HshTenderState::Found(ref found)
        if found.status == HshTenderRequestStatus::Draft));
    assert!(tender_logs(&connection, TENDER, ActivityLogType::TenderPublishedOnHsh).is_empty());

    // The user publishes it on HSH
    draft.delete();
    tender_requests("OPEN", serde_json::json!("2026-11-25T01:00:00Z"));

    // covers: OMS-REG-PRCM-HSH-04.12 — a user who can only view tenders reads HSH: the tender
    // stays as it was, though HSH has published it
    let found = check(false).await.unwrap();
    assert_eq!(found.tender, before);
    assert_eq!(tender(&connection), before);
    assert!(matches!(found.state, HshTenderState::Found(ref found)
        if found.status == HshTenderRequestStatus::Open));

    // covers: OMS-REG-PRCM-HSH-04.2 — the next check by a user who can change the tender finds it
    // published, and moves it to Advertised, dated when HSH published it, and logged
    let found = check(true).await.unwrap();
    update.assert_calls(0);
    assert_eq!(found.tender.status, TenderStatus::Advertised);
    assert_eq!(
        found.tender.advertised_datetime,
        Some(utc("2026-11-25T01:00:00Z").naive_utc())
    );
    assert_eq!(
        tender_logs(&connection, TENDER, ActivityLogType::TenderPublishedOnHsh).len(),
        1
    );
}

#[actix_rt::test]
async fn hsh_check_unreachable_changes_nothing() {
    let (service_provider, connection) = setup("hsh_check_unreachable_changes_nothing").await;
    // As stored, since the row is built from the time it was made
    let before = tender(&connection);
    let server = MockServer::start();
    server.mock(|_, then| {
        then.status(503).body("Service Unavailable");
    });
    connect(&connection, &server.base_url());

    // covers: OMS-REG-PRCM-HSH-04.7
    let check = check_tender_on_hsh(
        &service_provider,
        &mock_store_a().id,
        &mock_user_account_a().id,
        TENDER,
        FixedOffset::east_opt(0).unwrap(),
        true,
    )
    .await
    .unwrap();
    assert!(matches!(
        check.state,
        HshTenderState::Failed(super::HshError::CannotReach(_))
    ));
    assert_eq!(check.tender, before);
    assert_eq!(tender(&connection), before);
}

#[actix_rt::test]
async fn hsh_locks_an_uploaded_tender() {
    let (service_provider, connection) = setup("hsh_locks_an_uploaded_tender").await;
    let ctx = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let store = mock_store_a().id;
    let today = Utc::now().date_naive();
    let tenders = TenderRowRepository::new(&connection);
    let not_uploaded = TenderRow {
        hsh_uploaded_datetime: None,
        hsh_uploaded_by: None,
        ..uploaded_tender()
    };
    let invite = |id: &str, name_id: &str| {
        insert_tender_suppliers(
            &ctx,
            &store,
            InsertTenderSuppliersInput {
                tender_id: TENDER.to_string(),
                suppliers: vec![InsertTenderSupplier {
                    id: id.to_string(),
                    name_id: name_id.to_string(),
                }],
            },
            today,
        )
    };
    let return_to_planning = || {
        service_provider.tender_service.return_tender_to_planning(
            &ctx,
            &store,
            ReturnTenderToPlanningInput {
                id: TENDER.to_string(),
            },
        )
    };

    // covers: OMS-REG-PRCM-HSH-05.1
    tenders.upsert_one(&not_uploaded).unwrap();
    assert_eq!(return_to_planning().unwrap().status, TenderStatus::Planning);
    tenders.upsert_one(&not_uploaded).unwrap();

    // covers: OMS-REG-PRCM-HSH-05.12 — before upload too: suppliers are invited on HSH
    assert_eq!(
        invite("invited_b", SUPPLIER_B),
        Err(InsertTenderSuppliersError::TenderAdvertisedThroughHsh)
    );

    // A supplier from before the rule, or one HSH added with a download
    TenderSupplierRowRepository::new(&connection)
        .upsert_one(&tender_supplier_row(
            "invited_a",
            TENDER,
            SUPPLIER_A,
            TenderSupplierAddedBy::User,
            None,
        ))
        .unwrap();
    tenders.upsert_one(&uploaded_tender()).unwrap();

    // covers: OMS-REG-PRCM-HSH-05.13
    assert_eq!(
        return_to_planning(),
        Err(ReturnTenderToPlanningError::TenderUploadedToHsh)
    );

    // covers: OMS-REG-PRCM-HSH-05.12
    assert_eq!(
        invite("invited_c", SUPPLIER_C),
        Err(InsertTenderSuppliersError::TenderAdvertisedThroughHsh)
    );

    // covers: OMS-REG-PRCM-HSH-05.14
    assert_eq!(
        delete_tender_supplier(&ctx, &store, "invited_a"),
        Err(DeleteTenderSupplierError::TenderUploadedToHsh)
    );

    // covers: OMS-REG-PRCM-HSH-05.6
    for input in [
        UpdateTenderSupplierInput {
            id: "invited_a".to_string(),
            date_sent: Some(NullableUpdate { value: Some(today) }),
            ..Default::default()
        },
        UpdateTenderSupplierInput {
            id: "invited_a".to_string(),
            date_responded: Some(NullableUpdate { value: Some(today) }),
            ..Default::default()
        },
    ] {
        assert_eq!(
            update_tender_supplier(&ctx, &store, input, today),
            Err(UpdateTenderSupplierError::DatesFromHsh)
        );
    }

    // covers: OMS-REG-PRCM-HSH-05.7
    let updated = update_tender_supplier(
        &ctx,
        &store,
        UpdateTenderSupplierInput {
            id: "invited_a".to_string(),
            supplier_reference: Some(NullableUpdate {
                value: Some("REF-1".to_string()),
            }),
            valid_until_date: Some(NullableUpdate {
                value: Some(today + Duration::days(90)),
            }),
            supplier_comment: Some(NullableUpdate {
                value: Some("Comment".to_string()),
            }),
            notes: Some(NullableUpdate {
                value: Some("Notes".to_string()),
            }),
            ..Default::default()
        },
        today,
    )
    .unwrap();
    assert_eq!(updated.supplier_reference.as_deref(), Some("REF-1"));
    assert_eq!(updated.notes.as_deref(), Some("Notes"));
}

/// HSH's closing date, with `days` from now, to the second
fn closing_in(days: i64) -> DateTime<Utc> {
    (Utc::now() + Duration::days(days))
        .with_nanosecond(0)
        .unwrap()
}

#[actix_rt::test]
async fn hsh_check_saves_hsh_closing_date() {
    let (service_provider, connection) = setup("hsh_check_saves_hsh_closing_date").await;
    let ctx = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let store = mock_store_a().id;
    let utc_zone = FixedOffset::east_opt(0).unwrap();
    let before = tender(&connection).response_deadline_datetime;
    let closing_log = || {
        tender_logs(
            &connection,
            TENDER,
            ActivityLogType::TenderClosingDateChangedOnHsh,
        )
    };
    let request = |closing: DateTime<Utc>| HshTenderRequest {
        closing_datetime: closing,
        ..tender_request(HshTenderRequestStatus::Open, Some("2026-11-21T09:30:00Z"))
    };

    // covers: OMS-REG-PRCM-HSH-07.1 — extended on HSH: the check saves HSH's closing date
    let extended = closing_in(14);
    let check = apply_hsh_check(&ctx, &store, TENDER, &request(extended), &[], &utc_zone).unwrap();
    assert_eq!(
        check.tender.response_deadline_datetime,
        Some(extended.naive_utc())
    );
    assert_eq!(
        tender(&connection).response_deadline_datetime,
        Some(extended.naive_utc())
    );

    // covers: OMS-REG-PRCM-HSH-07.2 — logged with the old date and the new one
    let logs = closing_log();
    assert_eq!(logs.len(), 1);
    let from: serde_json::Value =
        serde_json::from_str(logs[0].changed_from.as_deref().unwrap()).unwrap();
    let to: serde_json::Value =
        serde_json::from_str(logs[0].changed_to.as_deref().unwrap()).unwrap();
    assert_eq!(
        from["response-deadline"],
        serde_json::json!(before.unwrap())
    );
    assert_eq!(
        to["response-deadline"],
        serde_json::json!(extended.naive_utc())
    );

    // covers: OMS-REG-PRCM-HSH-07.3 — the same closing date again changes nothing, logs nothing
    let saved = tender(&connection);
    apply_hsh_check(&ctx, &store, TENDER, &request(extended), &[], &utc_zone).unwrap();
    assert_eq!(tender(&connection), saved);
    assert_eq!(closing_log().len(), 1);

    // Bids have come in, and the new deadline is still to come
    TenderRowRepository::new(&connection)
        .upsert_one(&TenderRow {
            status: TenderStatus::ResponsesReceived,
            ..tender(&connection)
        })
        .unwrap();
    let now = Utc::now().naive_utc();

    // covers: OMS-REG-PRCM-HSH-07.4 — evaluation waits for HSH's later closing date
    assert!(matches!(
        check_evaluation_open(&connection, &store, TENDER, now),
        Err(EvaluationWriteCheckError::ResponseDeadlineNotPassed { response_deadline })
            if response_deadline == extended.naive_utc()
    ));

    // covers: OMS-REG-PRCM-HSH-07.5 — brought forward on HSH to a time that has passed:
    // evaluation opens
    let brought_forward = closing_in(-1);
    apply_hsh_check(
        &ctx,
        &store,
        TENDER,
        &request(brought_forward),
        &[],
        &utc_zone,
    )
    .unwrap();
    assert_eq!(
        tender(&connection).response_deadline_datetime,
        Some(brought_forward.naive_utc())
    );
    assert_eq!(closing_log().len(), 2);
    assert!(check_evaluation_open(&connection, &store, TENDER, now).is_ok());

    // covers: OMS-REG-PRCM-HSH-07.6 — a finalised tender keeps its deadline
    let finalised = TenderRow {
        status: TenderStatus::Finalised,
        ..tender(&connection)
    };
    TenderRowRepository::new(&connection)
        .upsert_one(&finalised)
        .unwrap();
    apply_hsh_check(
        &ctx,
        &store,
        TENDER,
        &request(closing_in(30)),
        &[],
        &utc_zone,
    )
    .unwrap();
    assert_eq!(tender(&connection), finalised);
    assert_eq!(closing_log().len(), 2);
}

/// A mock HSH answering a check's reads: the tender request at `status`, published at
/// `published`, closing at `closing`, with no invitations
fn mock_hsh_check(server: &MockServer, status: &str, published: Option<&str>, closing: &str) {
    server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("authToken");
        then.status(200)
            .json_body(serde_json::json!({ "data": { "authToken": {
            "__typename": "AuthToken", "token": "t1"
        } } }));
    });
    server.mock(|when, then| {
        when.method(POST).path("/graphql").body_includes("query Me");
        then.status(200)
            .json_body(serde_json::json!({ "data": { "me": {
            "id": "user", "username": "integration", "displayName": "Integration",
            "organisation": { "id": "purchaser_org", "code": "MOH", "name": "Ministry of Health" }
        } } }));
    });
    let request = serde_json::json!({
        "id": TENDER, "description": "Antibiotics", "status": status,
        "createdDatetime": "2026-11-20T00:00:00Z", "modifiedDatetime": "2026-11-20T00:00:00Z",
        "publishedDatetime": published, "closingDatetime": closing,
        "organisationId": "purchaser_org", "lineCount": 1, "incoterm": null,
        "workflowType": "STANDARD", "quotesDownloadable": false
    });
    server.mock(move |when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("query TenderRequests(");
        then.status(200)
            .json_body(serde_json::json!({ "data": { "tenderRequests": {
            "totalCount": 1, "nodes": [request]
        } } }));
    });
    server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("query QuoteSummary(");
        then.status(200)
            .json_body(serde_json::json!({ "data": { "quoteSummary": {
            "__typename": "QuoteSummaryConnector", "totalCount": 0, "nodes": []
        } } }));
    });
}

#[actix_rt::test]
async fn hsh_check_by_a_viewer_leaves_the_closing_date() {
    let (service_provider, connection) =
        setup("hsh_check_by_a_viewer_leaves_the_closing_date").await;
    let before = tender(&connection);
    let server = MockServer::start();
    connect(&connection, &server.base_url());
    // Extended on HSH: a week after the tender's deadline
    let extended = utc(DEADLINE) + Duration::days(7);
    mock_hsh_check(
        &server,
        "OPEN",
        Some("2026-11-21T09:30:00Z"),
        &extended.to_rfc3339(),
    );

    // covers: OMS-REG-PRCM-HSH-04.12 — a user who can only view tenders reads HSH's closing
    // date, but the check saves nothing and logs nothing (the save of HSH-07.1 is a change)
    let check = check_tender_on_hsh(
        &service_provider,
        &mock_store_a().id,
        &mock_user_account_a().id,
        TENDER,
        FixedOffset::east_opt(0).unwrap(),
        false,
    )
    .await
    .unwrap();
    assert!(matches!(check.state, HshTenderState::Found(ref found)
        if found.closing_datetime == extended));
    assert_eq!(check.tender, before);
    assert_eq!(tender(&connection), before);
    assert!(
        tender_logs(
            &connection,
            TENDER,
            ActivityLogType::TenderClosingDateChangedOnHsh
        )
        .is_empty()
    );
}

#[actix_rt::test]
async fn hsh_check_compares_the_closing_date_to_the_second() {
    let (service_provider, connection) =
        setup("hsh_check_compares_the_closing_date_to_the_second").await;
    let ctx = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    // A deadline held to the nanosecond, as an upload may have sent it
    let deadline = NaiveDate::from_ymd_opt(2026, 12, 20)
        .unwrap()
        .and_hms_nano_opt(0, 0, 0, 123_456_789)
        .unwrap();
    TenderRowRepository::new(&connection)
        .upsert_one(&TenderRow {
            response_deadline_datetime: Some(deadline),
            ..tender(&connection)
        })
        .unwrap();
    let before = tender(&connection);
    // HSH keeps microseconds, so its closing date is the same second with fewer digits
    let request = HshTenderRequest {
        closing_datetime: utc("2026-12-20T00:00:00.123456Z"),
        ..tender_request(HshTenderRequestStatus::Open, Some("2026-11-21T09:30:00Z"))
    };

    // covers: OMS-REG-PRCM-HSH-07.3 — a closing date in the same second as the deadline is the
    // same closing date: nothing is saved, nothing is logged
    apply_hsh_check(
        &ctx,
        &mock_store_a().id,
        TENDER,
        &request,
        &[],
        &FixedOffset::east_opt(0).unwrap(),
    )
    .unwrap();
    let after = tender(&connection);
    assert_eq!(
        after.response_deadline_datetime,
        before.response_deadline_datetime
    );
    assert!(
        tender_logs(
            &connection,
            TENDER,
            ActivityLogType::TenderClosingDateChangedOnHsh
        )
        .is_empty()
    );
}

#[actix_rt::test]
async fn hsh_check_saves_a_drafts_closing_date_and_leaves_it_confirmed() {
    let (service_provider, connection) = setup("hsh_check_saves_a_drafts_closing_date").await;
    let ctx = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    assert_eq!(tender(&connection).status, TenderStatus::Confirmed);
    // Corrected on HSH while the tender is still a draft there
    let corrected = utc(DEADLINE) + Duration::days(3);
    let request = HshTenderRequest {
        closing_datetime: corrected,
        ..tender_request(HshTenderRequestStatus::Draft, None)
    };

    // covers: OMS-REG-PRCM-HSH-07.1 — a draft on HSH whose closing date differs: the check saves
    // HSH's date, and the tender stays Confirmed, waiting for the user to publish it
    let check = apply_hsh_check(
        &ctx,
        &mock_store_a().id,
        TENDER,
        &request,
        &[],
        &FixedOffset::east_opt(0).unwrap(),
    )
    .unwrap();
    assert_eq!(check.tender.status, TenderStatus::Confirmed);
    let saved = tender(&connection);
    assert_eq!(saved.status, TenderStatus::Confirmed);
    assert_eq!(
        saved.response_deadline_datetime,
        Some(corrected.naive_utc())
    );
    assert_eq!(
        tender_logs(
            &connection,
            TENDER,
            ActivityLogType::TenderClosingDateChangedOnHsh
        )
        .len(),
        1
    );
}
