use httpmock::{Method::POST, MockServer};
use repository::{mock::MockDataInserts, test_db::setup_all};
use serde_json::json;

use super::{
    HshClient, HshConnection, HshError, HshSettings, HshSettingsInput, TestHshConnectionError,
    UpdateHshSettingsError, get_hsh_connection, hsh_settings_to_test,
    is_central_server_connected_to_hsh,
    types::{
        HshTenderRequest, HshTenderRequestStatus, HshUpdateTenderRequest, HshWorkflowType,
        HshWorkflowTypeInput,
    },
    update_hsh_settings,
};
use crate::sync::test_util_set_is_central_server;

fn settings(url: &str) -> HshSettings {
    HshSettings {
        is_enabled: true,
        url: url.to_string(),
        username: "integration".to_string(),
        password: "secret".to_string(),
        web_url: String::new(),
    }
}

fn input(is_enabled: bool, password: &str) -> HshSettingsInput {
    HshSettingsInput {
        is_enabled,
        url: "https://hsh.example.org/".to_string(),
        username: " integration ".to_string(),
        password: password.to_string(),
        web_url: String::new(),
    }
}

fn me_body() -> serde_json::Value {
    json!({ "data": { "me": {
        "id": "user", "username": "integration", "displayName": "Integration",
        "organisation": { "id": "org", "code": "MOH", "name": "Ministry of Health" }
    } } })
}

fn token_body(token: &str) -> serde_json::Value {
    json!({ "data": { "authToken": { "__typename": "AuthToken", "token": token } } })
}

#[actix_rt::test]
async fn hsh_settings_saved_and_connected() {
    let (_, connection, _, _) =
        setup_all("hsh_settings_saved_and_connected", MockDataInserts::none()).await;
    let saved_password = || {
        super::get_hsh_settings(&connection)
            .unwrap()
            .map(|settings| settings.password)
    };

    // covers: OMS-REG-PRCM-HSH-01.1
    test_util_set_is_central_server(false);
    assert_eq!(
        update_hsh_settings(&connection, input(true, "secret")),
        Err(UpdateHshSettingsError::NotACentralServer)
    );

    test_util_set_is_central_server(true);
    assert_eq!(
        get_hsh_connection(&connection).unwrap(),
        HshConnection::default()
    );
    assert!(!is_central_server_connected_to_hsh(&connection).unwrap());

    // covers: OMS-REG-PRCM-HSH-01.3
    for missing in [
        HshSettingsInput {
            url: "".to_string(),
            ..input(true, "secret")
        },
        HshSettingsInput {
            username: " ".to_string(),
            ..input(true, "secret")
        },
    ] {
        assert_eq!(
            update_hsh_settings(&connection, missing),
            Err(UpdateHshSettingsError::MissingDetails)
        );
    }

    // covers: OMS-REG-PRCM-HSH-01.8
    for url in [
        "hsh.example.org",
        "ftp://hsh.example.org",
        // Plain http only for an HSH on the same computer
        "http://hsh.example.org",
        "https://hsh.example.org?site=1",
        "https://hsh.example.org/#top",
        "https://admin:secret@hsh.example.org",
    ] {
        assert_eq!(
            update_hsh_settings(
                &connection,
                HshSettingsInput {
                    url: url.to_string(),
                    ..input(false, "secret")
                }
            ),
            Err(UpdateHshSettingsError::InvalidUrl),
            "{url}"
        );
    }
    for url in [
        "http://localhost:8006",
        "http://127.0.0.1:8006",
        "http://[::1]:8006",
    ] {
        assert!(
            update_hsh_settings(
                &connection,
                HshSettingsInput {
                    url: url.to_string(),
                    ..input(false, "secret")
                }
            )
            .is_ok(),
            "{url}"
        );
    }

    // covers: OMS-REG-PRCM-HSH-01.2
    let saved = update_hsh_settings(&connection, input(true, "secret")).unwrap();
    assert_eq!(
        saved,
        HshConnection {
            is_enabled: true,
            url: "https://hsh.example.org".to_string(),
            username: "integration".to_string(),
            web_url: String::new(),
            is_connected: true,
        }
    );
    assert!(is_central_server_connected_to_hsh(&connection).unwrap());

    // covers: OMS-REG-PRCM-HSH-01.12
    // Every save needs the password, whether the connection is on or off, so a saved one is
    // never kept for another address or user, or dropped by a save that leaves it out
    for without_password in [
        input(true, ""),
        input(false, ""),
        HshSettingsInput {
            url: "https://other-hsh.example.org".to_string(),
            ..input(false, "")
        },
    ] {
        assert_eq!(
            update_hsh_settings(&connection, without_password),
            Err(UpdateHshSettingsError::MissingDetails)
        );
    }
    assert_eq!(saved_password(), Some("secret".to_string()));

    // covers: OMS-REG-PRCM-HSH-01.5
    // Turned off, the details are kept but the server isn't connected
    let off = update_hsh_settings(&connection, input(false, "secret")).unwrap();
    assert!(!off.is_connected);
    assert_eq!(off.url, "https://hsh.example.org");
    assert_eq!(saved_password(), Some("secret".to_string()));
    assert!(!is_central_server_connected_to_hsh(&connection).unwrap());

    // covers: OMS-REG-PRCM-HSH-01.9
    // A remote site is never connected, even with settings saved
    update_hsh_settings(&connection, input(true, "secret")).unwrap();
    test_util_set_is_central_server(false);
    assert!(!is_central_server_connected_to_hsh(&connection).unwrap());
}

#[actix_rt::test]
async fn hsh_web_address() {
    let (_, connection, _, _) = setup_all("hsh_web_address", MockDataInserts::none()).await;
    test_util_set_is_central_server(true);
    let with_web_url = |web_url: &str| HshSettingsInput {
        web_url: web_url.to_string(),
        ..input(true, "secret")
    };

    // covers: OMS-REG-PRCM-HSH-01.14
    // Optional: blank saves, and so does a web app on another port, over plain http too, as it
    // carries no password
    assert_eq!(
        update_hsh_settings(&connection, with_web_url(" "))
            .unwrap()
            .web_url,
        ""
    );
    for (web_url, saved) in [
        ("http://localhost:3006/", "http://localhost:3006"),
        ("https://app.hsh.example.org", "https://app.hsh.example.org"),
        ("http://hsh.example.org:3006", "http://hsh.example.org:3006"),
    ] {
        assert_eq!(
            update_hsh_settings(&connection, with_web_url(web_url))
                .unwrap()
                .web_url,
            saved,
            "{web_url}"
        );
        assert_eq!(get_hsh_connection(&connection).unwrap().web_url, saved);
    }

    // Settings saved before the web address was added read back with none
    repository::KeyValueStoreRepository::new(&connection)
        .set_string(
            repository::KeyType::SettingsHsh,
            Some(
                json!({ "is_enabled": true, "url": "https://hsh.example.org",
                    "username": "integration", "password": "secret" })
                .to_string(),
            ),
        )
        .unwrap();
    let old = super::get_hsh_settings(&connection).unwrap().unwrap();
    assert_eq!(old.web_url, "");
    assert_eq!(old.password, "secret");

    // covers: OMS-REG-PRCM-HSH-01.15
    for web_url in [
        "app.hsh.example.org",
        "ftp://app.hsh.example.org",
        "https://app.hsh.example.org?site=1",
        "https://app.hsh.example.org/#top",
        "https://admin:secret@app.hsh.example.org",
    ] {
        assert_eq!(
            update_hsh_settings(&connection, with_web_url(web_url)),
            Err(UpdateHshSettingsError::InvalidWebUrl),
            "{web_url}"
        );
    }
    // A refused save keeps what was saved
    assert_eq!(super::get_hsh_settings(&connection).unwrap().unwrap(), old);

    // covers: OMS-REG-PRCM-HSH-03.17
    // A tender's page is on the web app: at the web address when one is saved, otherwise at
    // HSH's address, where a deployed HSH serves its web app
    assert_eq!(
        settings("https://hsh.example.org/").tender_request_page_url("t 1"),
        "https://hsh.example.org/tenders/t+1"
    );
    assert_eq!(
        HshSettings {
            web_url: "http://localhost:3006/".to_string(),
            ..settings("http://localhost:8006")
        }
        .tender_request_page_url("t1"),
        "http://localhost:3006/tenders/t1"
    );
    // The API and files stay at HSH's address
    let local = HshSettings {
        web_url: "http://localhost:3006".to_string(),
        ..settings("http://localhost:8006")
    };
    assert_eq!(local.graphql_url(), "http://localhost:8006/graphql");
    assert_eq!(
        local.tender_request_files_url("t1"),
        "http://localhost:8006/files/tender_requests/t1"
    );
}

#[actix_rt::test]
async fn hsh_settings_to_test_need_the_password() {
    let (_, connection, _, _) = setup_all(
        "hsh_settings_to_test_need_the_password",
        MockDataInserts::none(),
    )
    .await;
    test_util_set_is_central_server(true);

    let to_test = hsh_settings_to_test(input(true, "secret")).unwrap();
    assert_eq!(to_test.password, "secret");
    assert_eq!(to_test.url, "https://hsh.example.org");

    // covers: OMS-REG-PRCM-HSH-02.9
    // A blank password is refused, even with one saved: the saved password is never sent
    update_hsh_settings(&connection, input(false, "secret")).unwrap();
    assert_eq!(
        hsh_settings_to_test(input(true, "")),
        Err(TestHshConnectionError::MissingDetails)
    );
    assert_eq!(
        hsh_settings_to_test(HshSettingsInput {
            url: "http://hsh.example.org".to_string(),
            ..input(true, "secret")
        }),
        Err(TestHshConnectionError::InvalidUrl)
    );
}

#[actix_rt::test]
async fn hsh_client_test_connection() {
    let server = MockServer::start();
    let auth = server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("authToken")
            .body_includes("\"username\":\"integration\"");
        then.status(200).json_body(token_body("t1"));
    });
    let me = server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .header("authorization", "Bearer t1")
            .body_includes("query Me");
        then.status(200).json_body(me_body());
    });

    // covers: OMS-REG-PRCM-HSH-02.1
    let client = HshClient::new(settings(&server.base_url())).unwrap();
    let user = client.test_connection().await.unwrap();
    assert_eq!(user.organisation.name, "Ministry of Health");
    auth.assert();
    me.assert();
}

#[actix_rt::test]
async fn hsh_client_refused_and_unreachable() {
    let server = MockServer::start();
    server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("authToken");
        then.status(200).json_body(json!({ "data": { "authToken": {
            "__typename": "AuthTokenError",
            "error": { "__typename": "InvalidCredentials", "description": "Invalid credentials" }
        } } }));
    });

    // covers: OMS-REG-PRCM-HSH-02.2
    let client = HshClient::new(settings(&server.base_url())).unwrap();
    assert_eq!(
        client.test_connection().await,
        Err(HshError::InvalidCredentials(
            "Invalid credentials".to_string()
        ))
    );

    // covers: OMS-REG-PRCM-HSH-02.3
    let client = HshClient::new(settings("http://127.0.0.1:9")).unwrap();
    assert!(matches!(
        client.test_connection().await,
        Err(HshError::CannotReach(_))
    ));

    // A server that isn't HSH's API
    let not_hsh = MockServer::start();
    not_hsh.mock(|when, then| {
        when.method(POST).path("/graphql");
        then.status(404).body("not found");
    });
    let client = HshClient::new(settings(&not_hsh.base_url())).unwrap();
    assert!(matches!(
        client.test_connection().await,
        Err(HshError::CannotReach(_))
    ));
}

#[actix_rt::test]
async fn hsh_client_user_without_organisation() {
    let server = MockServer::start();
    server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("authToken");
        then.status(200).json_body(token_body("t1"));
    });
    server.mock(|when, then| {
        when.method(POST).path("/graphql").body_includes("query Me");
        then.status(200).json_body(json!({ "data": { "me": {
            "id": "admin", "username": "admin", "displayName": "", "organisation": null
        } } }));
    });

    // covers: OMS-REG-PRCM-HSH-02.4
    let client = HshClient::new(settings(&server.base_url())).unwrap();
    assert_eq!(
        client.test_connection().await,
        Err(HshError::NoOrganisation)
    );
}

#[actix_rt::test]
async fn hsh_client_signs_in_again_when_token_expires() {
    // covers: OMS-REG-PRCM-HSH-02.7
    let server = MockServer::start();
    let mut first_auth = server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("authToken");
        then.status(200).json_body(token_body("old"));
    });
    let client = HshClient::new(settings(&server.base_url())).unwrap();
    client.authenticate().await.unwrap();
    first_auth.delete();

    let expired = server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .header("authorization", "Bearer old");
        then.status(200).json_body(json!({
            "data": null,
            "errors": [{ "message": "Unauthenticated", "extensions": { "details": "No Auth Context" } }]
        }));
    });
    let second_auth = server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("authToken");
        then.status(200).json_body(token_body("new"));
    });
    let me = server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .header("authorization", "Bearer new");
        then.status(200).json_body(me_body());
    });

    let user = client.me().await.unwrap();
    assert_eq!(user.username, "integration");
    expired.assert_calls(1);
    second_auth.assert_calls(1);
    me.assert_calls(1);
}

#[actix_rt::test]
async fn hsh_client_reads_refusal_details() {
    let server = MockServer::start();
    server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("authToken");
        then.status(200).json_body(token_body("t1"));
    });
    server.mock(|when, then| {
        when.method(POST).path("/graphql").body_includes("insertTenderRequest");
        then.status(200).json_body(json!({
            "data": null,
            "errors": [{ "message": "Bad user input", "extensions": { "details": "TenderRequestAlreadyExists" } }]
        }));
    });

    let client = HshClient::new(settings(&server.base_url())).unwrap();
    let error = client
        .insert_tender_request(&super::types::HshInsertTenderRequest {
            id: "tender".to_string(),
            organisation_id: "org".to_string(),
            description: "Tender".to_string(),
            closing_datetime: chrono::Utc::now(),
            incoterm: None,
        })
        .await
        .unwrap_err();
    assert_eq!(error.details(), Some("TenderRequestAlreadyExists"));
}

#[actix_rt::test]
async fn hsh_client_pages_through_quotes() {
    let server = MockServer::start();
    server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("authToken");
        then.status(200).json_body(token_body("t1"));
    });
    let quote = |id: &str| {
        json!({
            "id": id, "tenderRequestId": "tender", "organisationId": "supplier",
            "organisation": { "id": "supplier", "code": "S", "name": "Supplier" },
            "status": "CONFIRMED", "lineCount": 1, "currency": "USD", "freightType": "",
            "supplierNotes": null, "createdDatetime": "2026-11-01T00:00:00+00:00",
            "modifiedDatetime": "2026-11-01T00:00:00+00:00", "finalisedDatetime": null
        })
    };
    let first_page = server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("query Quotes")
            .body_includes("\"offset\":0");
        then.status(200).json_body(json!({ "data": { "quotes": {
            "totalCount": 3, "nodes": [quote("q1"), quote("q2")]
        } } }));
    });
    let second_page = server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("query Quotes")
            .body_includes("\"offset\":2");
        then.status(200).json_body(json!({ "data": { "quotes": {
            "totalCount": 3, "nodes": [quote("q3")]
        } } }));
    });

    let client = HshClient::new(settings(&server.base_url())).unwrap();
    let quotes = client.all_quotes("org", "tender").await.unwrap();
    assert_eq!(
        quotes
            .iter()
            .map(|quote| quote.id.as_str())
            .collect::<Vec<_>>(),
        vec!["q1", "q2", "q3"]
    );
    first_page.assert_calls(1);
    second_page.assert_calls(1);
}

/// Runs the whole purchaser round trip against a real HSH, when one is named in
/// `HSH_TEST_URL` (with `HSH_TEST_USERNAME` and `HSH_TEST_PASSWORD` for its purchaser user).
/// See scripts/hsh/README.md for running HSH locally with sample data.
#[actix_rt::test]
async fn hsh_client_against_real_hsh() {
    let (Ok(url), Ok(username), Ok(password)) = (
        std::env::var("HSH_TEST_URL"),
        std::env::var("HSH_TEST_USERNAME"),
        std::env::var("HSH_TEST_PASSWORD"),
    ) else {
        return;
    };
    let client = HshClient::new(HshSettings {
        is_enabled: true,
        url,
        username,
        password,
        ..Default::default()
    })
    .unwrap();
    let user = client.test_connection().await.unwrap();
    let organisation = user.organisation;

    let id = format!("oms_test_{}", util::uuid::uuid());
    let request = client
        .insert_tender_request(&super::types::HshInsertTenderRequest {
            id: id.clone(),
            organisation_id: organisation.id.clone(),
            description: "open mSupply client test".to_string(),
            closing_datetime: chrono::Utc::now() + chrono::Duration::days(7),
            incoterm: Some("CIF".to_string()),
        })
        .await
        .unwrap();
    assert_eq!(request.status, HshTenderRequestStatus::Draft);

    // Uploading the same tender again is refused with HSH's own code, which upload relies on
    let again = client
        .insert_tender_request(&super::types::HshInsertTenderRequest {
            id: id.clone(),
            organisation_id: organisation.id.clone(),
            description: "open mSupply client test".to_string(),
            closing_datetime: chrono::Utc::now() + chrono::Duration::days(7),
            incoterm: None,
        })
        .await
        .unwrap_err();
    assert_eq!(again.details(), Some("TenderRequestAlreadyExists"));

    let found = client.tender_request(&organisation.id, &id).await.unwrap();
    assert_eq!(found.map(|request| request.id), Some(id.clone()));
    assert!(
        client
            .all_quotes(&organisation.id, &id)
            .await
            .unwrap()
            .is_empty()
    );
    assert!(client.quote_summaries(&id).await.unwrap().is_empty());
    let suppliers = client.search_suppliers(None, 10, 0).await.unwrap();
    assert!(suppliers.total_count > 0);
}

#[actix_rt::test]
async fn hsh_client_follows_no_redirect() {
    // covers: OMS-REG-PRCM-HSH-02.10
    // An address that redirects elsewhere is refused, so the sign-in, with its password, is
    // never sent on
    let elsewhere = MockServer::start();
    let sign_in_elsewhere = elsewhere.mock(|when, then| {
        when.method(POST).path("/graphql");
        then.status(200).json_body(token_body("token"));
    });
    let server = MockServer::start();
    server.mock(|when, then| {
        when.method(POST).path("/graphql");
        then.status(307)
            .header("Location", elsewhere.url("/graphql"));
    });

    let client = HshClient::new(settings(&server.base_url())).unwrap();
    assert!(matches!(
        client.test_connection().await,
        Err(HshError::CannotReach(_))
    ));
    sign_in_elsewhere.assert_calls(0);
}

#[actix_rt::test]
async fn hsh_client_reports_an_unexpected_response() {
    // covers: OMS-REG-PRCM-HSH-02.11
    // A GraphQL API that isn't HSH's answers, but not with HSH's fields
    let server = MockServer::start();
    server.mock(|when, then| {
        when.method(POST).path("/graphql");
        then.status(200).json_body(json!({ "data": {} }));
    });
    let client = HshClient::new(settings(&server.base_url())).unwrap();
    assert!(matches!(
        client.test_connection().await,
        Err(HshError::UnexpectedResponse(_))
    ));
}

#[test]
fn hsh_reads_a_workflow_type_it_does_not_know() {
    let tender_request = |workflow_type: &str| -> HshTenderRequest {
        serde_json::from_value(json!({
            "id": "tender_a",
            "description": "Tender A",
            "status": "OPEN",
            "createdDatetime": "2026-11-01T00:00:00Z",
            "modifiedDatetime": "2026-11-01T00:00:00Z",
            "publishedDatetime": null,
            "closingDatetime": "2026-12-01T00:00:00Z",
            "organisationId": "org_a",
            "lineCount": 2,
            "incoterm": null,
            "workflowType": workflow_type,
            "quotesDownloadable": true,
        }))
        .unwrap()
    };
    assert_eq!(
        tender_request("GOVERNANCE").workflow_type,
        HshWorkflowType::Governance
    );
    // A type HSH adds later still reads, as other HSH values do
    assert_eq!(
        tender_request("FRAMEWORK").workflow_type,
        HshWorkflowType::Unknown
    );

    // An update can only send a type HSH knows
    let update = HshUpdateTenderRequest {
        id: "tender_a".to_string(),
        workflow_type: Some(HshWorkflowTypeInput::Governance),
        ..Default::default()
    };
    assert_eq!(
        serde_json::to_value(update).unwrap()["workflowType"],
        "GOVERNANCE"
    );
}

#[test]
fn hsh_password_left_out_of_debug() {
    let printed = format!("{:?}", settings("https://hsh.example.org"));
    assert!(printed.contains("integration"));
    assert!(!printed.contains("secret"));

    let printed = format!("{:?}", input(true, "secret"));
    assert!(printed.contains("integration"));
    assert!(!printed.contains("secret"));
}
