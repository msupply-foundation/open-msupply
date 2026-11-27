use httpmock::{Method::POST, Mock, MockServer};
use repository::{
    KeyType, KeyValueStoreRepository, StorageConnection, mock::MockDataInserts, test_db::setup_all,
};
use serde_json::json;

use super::{
    DEFAULT_HSH_URL, HshClient, HshConnection, HshError, HshSettings, HshSettingsInput,
    TestHshConnectionError, UpdateHshSettingsError, get_hsh_connection, get_hsh_settings,
    hsh_settings_to_test, is_central_server_connected_to_hsh,
    types::{
        HshTenderRequest, HshTenderRequestStatus, HshUpdateTenderRequest, HshWorkflowType,
        HshWorkflowTypeInput,
    },
    update_hsh_settings,
};
use crate::{service_provider::ServiceProvider, sync::test_util_set_is_central_server};

fn settings(url: &str) -> HshSettings {
    HshSettings {
        is_enabled: true,
        url: url.to_string(),
        username: "integration".to_string(),
        password: "secret".to_string(),
        ..Default::default()
    }
}

fn input(is_enabled: bool, password: &str) -> HshSettingsInput {
    HshSettingsInput {
        is_enabled,
        url: "https://hsh.example.org/".to_string(),
        username: " integration ".to_string(),
        password: password.to_string(),
    }
}

/// The input for a save or test against a mock HSH
fn input_for(server: &MockServer, is_enabled: bool, password: &str) -> HshSettingsInput {
    HshSettingsInput {
        url: server.base_url(),
        ..input(is_enabled, password)
    }
}

fn me_with_permissions(permissions: &[&str]) -> serde_json::Value {
    json!({ "data": { "me": {
        "id": "user", "username": "integration", "displayName": "Integration",
        "permissions": permissions,
        "organisation": { "id": "org", "code": "MOH", "name": "Ministry of Health" }
    } } })
}

fn me_body() -> serde_json::Value {
    me_with_permissions(&["ORGANISATION_INTEGRATION"])
}

fn token_body(token: &str) -> serde_json::Value {
    json!({ "data": { "authToken": { "__typename": "AuthToken", "token": token } } })
}

/// An HSH that accepts the sign-in, with `me` as the user it reports. Returns the sign-in mock.
fn hsh_answering(server: &MockServer, me: serde_json::Value) -> Mock<'_> {
    let sign_in = server.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("authToken")
            .body_includes("\"password\":\"secret\"");
        then.status(200).json_body(token_body("t1"));
    });
    server.mock(|when, then| {
        when.method(POST).path("/graphql").body_includes("query Me");
        then.status(200).json_body(me);
    });
    sign_in
}

fn saved(connection: &StorageConnection) -> HshSettings {
    get_hsh_settings(connection).unwrap().unwrap()
}

#[actix_rt::test]
async fn hsh_settings_saved_and_connected() {
    let (_, connection, connection_manager, _) =
        setup_all("hsh_settings_saved_and_connected", MockDataInserts::none()).await;
    let service_provider = ServiceProvider::new(connection_manager);
    let hsh = MockServer::start();
    let sign_in = hsh_answering(&hsh, me_body());

    // covers: OMS-REG-PRCM-HSH-01.1
    test_util_set_is_central_server(false);
    assert_eq!(
        update_hsh_settings(&service_provider, input_for(&hsh, true, "secret")).await,
        Err(UpdateHshSettingsError::NotACentralServer)
    );

    // covers: OMS-REG-PRCM-HSH-01.16
    // With nothing saved, the connection is to the live HSH
    test_util_set_is_central_server(true);
    assert_eq!(
        get_hsh_connection(&connection).unwrap(),
        HshConnection {
            is_enabled: false,
            url: DEFAULT_HSH_URL.to_string(),
            username: "".to_string(),
            is_connected: false,
            organisation_name: None,
        }
    );
    assert!(!is_central_server_connected_to_hsh(&connection).unwrap());

    // covers: OMS-REG-PRCM-HSH-01.23
    // Turning it on needs the user name and password, and nothing is sent to HSH without them
    for missing in [
        HshSettingsInput {
            username: " ".to_string(),
            ..input_for(&hsh, true, "secret")
        },
        input_for(&hsh, true, ""),
    ] {
        assert_eq!(
            update_hsh_settings(&service_provider, missing).await,
            Err(UpdateHshSettingsError::MissingDetails)
        );
    }
    sign_in.assert_calls(0);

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
                &service_provider,
                HshSettingsInput {
                    url: url.to_string(),
                    ..input(false, "secret")
                }
            )
            .await,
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
                &service_provider,
                HshSettingsInput {
                    url: url.to_string(),
                    ..input(false, "secret")
                }
            )
            .await
            .is_ok(),
            "{url}"
        );
    }

    // covers: OMS-REG-PRCM-HSH-01.2, OMS-REG-PRCM-HSH-01.18, OMS-REG-PRCM-HSH-01.19
    // Saving it on signs in, and keeps the user's organisation
    let on = update_hsh_settings(&service_provider, input_for(&hsh, true, "secret"))
        .await
        .unwrap();
    assert_eq!(
        on,
        HshConnection {
            is_enabled: true,
            url: hsh.base_url(),
            username: "integration".to_string(),
            is_connected: true,
            organisation_name: Some("Ministry of Health".to_string()),
        }
    );
    sign_in.assert_calls(1);
    assert_eq!(saved(&connection).organisation_id, Some("org".to_string()));
    assert!(is_central_server_connected_to_hsh(&connection).unwrap());

    // covers: OMS-REG-PRCM-HSH-01.5, OMS-REG-PRCM-HSH-01.20
    // Turned off without the password, nothing is sent to HSH, and the address, user name,
    // password and organisation are kept for turning it back on
    let off = update_hsh_settings(&service_provider, input_for(&hsh, false, ""))
        .await
        .unwrap();
    sign_in.assert_calls(1);
    assert_eq!(
        off,
        HshConnection {
            is_enabled: false,
            is_connected: false,
            ..on.clone()
        }
    );
    assert_eq!(saved(&connection).password, "secret");
    assert!(!is_central_server_connected_to_hsh(&connection).unwrap());

    // covers: OMS-REG-PRCM-HSH-01.23
    // Turning it back on still needs the password
    assert_eq!(
        update_hsh_settings(&service_provider, input_for(&hsh, true, "")).await,
        Err(UpdateHshSettingsError::MissingDetails)
    );

    // covers: OMS-REG-PRCM-HSH-01.20
    // Saved off with another address, neither the organisation nor the password belongs to it,
    // so both are dropped
    let elsewhere = update_hsh_settings(&service_provider, input(false, ""))
        .await
        .unwrap();
    assert_eq!(elsewhere.url, "https://hsh.example.org");
    assert_eq!(elsewhere.organisation_name, None);
    assert_eq!(saved(&connection).password, "");

    // covers: OMS-REG-PRCM-HSH-01.20
    // So are they for another user at the same address
    update_hsh_settings(&service_provider, input_for(&hsh, true, "secret"))
        .await
        .unwrap();
    let other_user = update_hsh_settings(
        &service_provider,
        HshSettingsInput {
            username: "someone-else".to_string(),
            ..input_for(&hsh, false, "")
        },
    )
    .await
    .unwrap();
    assert_eq!(other_user.organisation_name, None);
    assert_eq!(saved(&connection).password, "");

    // covers: OMS-REG-PRCM-HSH-01.16
    // A blank address is the live HSH's
    let live = update_hsh_settings(
        &service_provider,
        HshSettingsInput {
            url: "".to_string(),
            ..input(false, "")
        },
    )
    .await
    .unwrap();
    assert_eq!(live.url, DEFAULT_HSH_URL);
    assert_eq!(saved(&connection).url, DEFAULT_HSH_URL);

    // covers: OMS-REG-PRCM-HSH-01.9
    // A remote site is never connected, even with settings saved
    update_hsh_settings(&service_provider, input_for(&hsh, true, "secret"))
        .await
        .unwrap();
    test_util_set_is_central_server(false);
    assert!(!is_central_server_connected_to_hsh(&connection).unwrap());
}

#[actix_rt::test]
async fn hsh_settings_save_refused_by_hsh() {
    let (_, connection, connection_manager, _) =
        setup_all("hsh_settings_save_refused_by_hsh", MockDataInserts::none()).await;
    let service_provider = ServiceProvider::new(connection_manager);
    test_util_set_is_central_server(true);
    update_hsh_settings(&service_provider, input(false, "kept"))
        .await
        .unwrap();
    let before = saved(&connection);

    // covers: OMS-REG-PRCM-HSH-01.22
    // A person's account, rather than the organisation's integration user, is refused
    let person = MockServer::start();
    hsh_answering(&person, me_with_permissions(&["ORGANISATION_ADMIN"]));
    assert_eq!(
        update_hsh_settings(&service_provider, input_for(&person, true, "secret")).await,
        Err(UpdateHshSettingsError::Hsh(HshError::NotIntegrationUser))
    );

    // covers: OMS-REG-PRCM-HSH-01.18
    // Details HSH refuses, or an HSH that can't be reached, save nothing
    let refusing = MockServer::start();
    refusing.mock(|when, then| {
        when.method(POST).path("/graphql");
        then.status(200).json_body(json!({ "data": { "authToken": {
            "__typename": "AuthTokenError",
            "error": { "__typename": "InvalidCredentials", "description": "Invalid credentials" }
        } } }));
    });
    assert!(matches!(
        update_hsh_settings(&service_provider, input_for(&refusing, true, "secret")).await,
        Err(UpdateHshSettingsError::Hsh(HshError::InvalidCredentials(_)))
    ));
    assert!(matches!(
        update_hsh_settings(
            &service_provider,
            HshSettingsInput {
                url: "http://127.0.0.1:9".to_string(),
                ..input(true, "secret")
            }
        )
        .await,
        Err(UpdateHshSettingsError::Hsh(HshError::CannotReach(_)))
    ));
    assert_eq!(saved(&connection), before);
}

#[actix_rt::test]
async fn hsh_settings_saved_before_the_default_read_back() {
    let (_, connection, _, _) = setup_all(
        "hsh_settings_saved_before_the_default_read_back",
        MockDataInserts::none(),
    )
    .await;
    test_util_set_is_central_server(true);
    let store = |value: &str| {
        KeyValueStoreRepository::new(&connection)
            .set_string(KeyType::SettingsHsh, Some(value.to_string()))
            .unwrap()
    };

    // covers: OMS-REG-PRCM-HSH-01.17, OMS-REG-PRCM-HSH-01.19
    // A connection saved before there was a default keeps its address, and has no organisation
    // to show until it is saved again
    store(
        r#"{"is_enabled":true,"url":"https://hsh-test.example.org","username":"oms","password":"secret"}"#,
    );
    assert_eq!(
        get_hsh_connection(&connection).unwrap(),
        HshConnection {
            is_enabled: true,
            url: "https://hsh-test.example.org".to_string(),
            username: "oms".to_string(),
            is_connected: true,
            organisation_name: None,
        }
    );

    // covers: OMS-REG-PRCM-HSH-01.16
    // One saved off with the address blank is the live HSH's
    store(r#"{"is_enabled":false,"url":"","username":"","password":"secret"}"#);
    assert_eq!(
        get_hsh_connection(&connection).unwrap().url,
        DEFAULT_HSH_URL
    );
}

#[actix_rt::test]
async fn hsh_settings_to_test_need_the_password() {
    let (_, _, connection_manager, _) = setup_all(
        "hsh_settings_to_test_need_the_password",
        MockDataInserts::none(),
    )
    .await;
    let service_provider = ServiceProvider::new(connection_manager);
    test_util_set_is_central_server(true);

    let to_test = hsh_settings_to_test(input(true, "secret")).unwrap();
    assert_eq!(to_test.password, "secret");
    assert_eq!(to_test.url, "https://hsh.example.org");

    // covers: OMS-REG-PRCM-HSH-01.16
    let to_test = hsh_settings_to_test(HshSettingsInput {
        url: " ".to_string(),
        ..input(true, "secret")
    })
    .unwrap();
    assert_eq!(to_test.url, DEFAULT_HSH_URL);

    // covers: OMS-REG-PRCM-HSH-02.9
    // A blank password is refused, even with one saved: the saved password is never sent
    update_hsh_settings(&service_provider, input(false, "secret"))
        .await
        .unwrap();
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
async fn hsh_client_user_not_an_integration_user() {
    // covers: OMS-REG-PRCM-HSH-02.13
    // A person's account, even an organisation admin's, isn't the integration user
    for permissions in [vec![], vec!["ORGANISATION_ADMIN", "GOVERNANCE"]] {
        let server = MockServer::start();
        hsh_answering(&server, me_with_permissions(&permissions));
        let client = HshClient::new(settings(&server.base_url())).unwrap();
        assert_eq!(
            client.test_connection().await,
            Err(HshError::NotIntegrationUser),
            "{permissions:?}"
        );
    }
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

/// What Test connection reports when the address answers with the given status and body
async fn test_connection_answered_with(status: u16, body: &str) -> Result<(), HshError> {
    let server = MockServer::start();
    server.mock(|when, then| {
        when.method(POST).path("/graphql");
        then.status(status)
            .header("content-type", "text/html")
            .body(body);
    });
    let client = HshClient::new(settings(&server.base_url())).unwrap();
    client.test_connection().await.map(|_| ())
}

#[actix_rt::test]
async fn hsh_client_reports_a_web_page_or_missing_api_as_unexpected() {
    // covers: OMS-REG-PRCM-HSH-02.12
    // A web page, such as HSH's web app at the address instead of its API
    assert!(matches!(
        test_connection_answered_with(200, "<!doctype html><html><body>HSH</body></html>").await,
        Err(HshError::UnexpectedResponse(_))
    ));
    // Nothing at that path
    assert!(matches!(
        test_connection_answered_with(404, "<html><body>Not Found</body></html>").await,
        Err(HshError::UnexpectedResponse(_))
    ));
    // A web server that serves pages, and takes no POST there
    assert!(matches!(
        test_connection_answered_with(405, "<html><body>Not Allowed</body></html>").await,
        Err(HshError::UnexpectedResponse(_))
    ));
}

#[actix_rt::test]
async fn hsh_client_reports_an_error_status_as_cannot_reach() {
    // covers: OMS-REG-PRCM-HSH-02.3
    // HSH down behind a proxy, or a proxy refusing the request, is still HSH not being reached
    for status in [500, 502, 503, 401, 403] {
        assert!(
            matches!(
                test_connection_answered_with(status, "<html><body>Error</body></html>").await,
                Err(HshError::CannotReach(_))
            ),
            "status {status}"
        );
    }
}

#[actix_rt::test]
async fn hsh_client_reports_a_reply_that_stops_part_way_as_cannot_reach() {
    // covers: OMS-REG-PRCM-HSH-02.3
    // A 200 whose body stops before its stated length: the connection dropped, so HSH wasn't
    // reached, rather than HSH answering unexpectedly
    use std::io::{Read, Write};
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let server = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        // Read the whole request before replying, however many pieces it arrives in, so the
        // error can only come from reading the reply's body, not from sending the request
        let mut request = Vec::new();
        let mut buffer = [0u8; 4096];
        let headers_end = loop {
            if let Some(end) = request.windows(4).position(|window| window == b"\r\n\r\n") {
                break end + 4;
            }
            let read = stream.read(&mut buffer).unwrap();
            assert!(read > 0, "the request ended before its headers did");
            request.extend_from_slice(&buffer[..read]);
        };
        let content_length = String::from_utf8_lossy(&request[..headers_end])
            .lines()
            .find_map(|line| {
                let (name, value) = line.split_once(':')?;
                name.eq_ignore_ascii_case("content-length")
                    .then(|| value.trim().parse::<usize>().unwrap())
            })
            .unwrap_or(0);
        while request.len() < headers_end + content_length {
            let read = stream.read(&mut buffer).unwrap();
            assert!(read > 0, "the request ended before its body did");
            request.extend_from_slice(&buffer[..read]);
        }
        stream
            .write_all(
                b"HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: 100\r\n\r\n{\"data\":",
            )
            .unwrap();
        // Dropping the stream closes the connection part-way through the body
    });
    let client = HshClient::new(settings(&format!("http://127.0.0.1:{port}"))).unwrap();
    let result = client.test_connection().await;
    server.join().unwrap();
    assert!(
        matches!(&result, Err(HshError::CannotReach(_))),
        "{:?}",
        result.as_ref().err()
    );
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
