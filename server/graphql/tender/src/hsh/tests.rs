use std::sync::Arc;

use graphql_core::test_helpers::{run_test_gql_query, setup_graphql_test};
use httpmock::{Method::POST, MockServer};
use repository::{
    PermissionType, StorageConnection, StorageConnectionManager, UserAccountRow,
    UserAccountRowRepository, UserPermissionRow, UserPermissionRowRepository,
    mock::{MockDataInserts, mock_store_a},
};
use serde_json::{Value, json};
use service::{
    auth::{AuthError, AuthService, AuthServiceTrait, ResourceAccessRequest, ValidatedUser},
    auth_data::AuthData,
    service_provider::{ServiceContext, ServiceProvider},
    sync::test_util_set_is_central_server,
};

use super::{HshCentralMutations, HshCentralQueries};

const SETTINGS: &str =
    r#"query { settings { isEnabled url defaultUrl username isConnected organisationName } }"#;

const UPDATE: &str = r#"mutation update($input: HshSettingsInputNode!) {
    updateSettings(input: $input) {
        __typename
        ... on HshSettingsNode { isEnabled url username isConnected organisationName }
        ... on UpdateHshSettingsError { error { __typename } }
    }
}"#;

/// A mock HSH that accepts the sign-in with the password "typed", and reports a user with the
/// given permissions
fn mock_hsh(permissions: &[&str]) -> MockServer {
    let hsh = MockServer::start();
    hsh.mock(|when, then| {
        when.method(POST)
            .path("/graphql")
            .body_includes("authToken")
            .body_includes("\"password\":\"typed\"");
        then.status(200)
            .json_body(json!({ "data": { "authToken": { "token": "t1" } } }));
    });
    hsh.mock(|when, then| {
        when.method(POST).path("/graphql").body_includes("query Me");
        then.status(200).json_body(json!({ "data": { "me": {
            "id": "user", "username": "oms", "displayName": "open mSupply",
            "permissions": permissions,
            "organisation": { "id": "org", "code": "MOH", "name": "Ministry of Health" }
        } } }));
    });
    hsh
}

const TEST: &str = r#"mutation test($input: HshSettingsInputNode!) {
    testConnection(input: $input) {
        __typename
        ... on HshConnectionTestNode { username organisationName }
        ... on TestHshConnectionError { error { __typename description } }
    }
}"#;

#[actix_rt::test]
async fn hsh_settings_graphql() {
    let (_, _, _, settings) = setup_graphql_test(
        HshCentralQueries,
        HshCentralMutations,
        "hsh_settings_graphql",
        MockDataInserts::none(),
    )
    .await;
    test_util_set_is_central_server(true);
    let run = |query: &'static str, variables: Value| {
        let settings = &settings;
        async move {
            let response = run_test_gql_query(settings, query, &Some(variables), None).await;
            if let Some(errors) = response.get("errors") {
                panic!("Request failed: {errors:#}");
            }
            response["data"].clone()
        }
    };

    // covers: OMS-REG-PRCM-HSH-01.16
    let data = run(SETTINGS, json!({})).await;
    assert_eq!(
        data["settings"],
        json!({
            "isEnabled": false,
            "url": "https://health-supply-hub.msupply.org",
            "defaultUrl": "https://health-supply-hub.msupply.org",
            "username": "",
            "isConnected": false,
            "organisationName": null,
        })
    );

    // covers: OMS-REG-PRCM-HSH-01.23
    let data = run(
        UPDATE,
        json!({ "input": {
            "isEnabled": true, "url": "https://hsh.example.org", "username": "", "password": "secret"
        } }),
    )
    .await;
    assert_eq!(
        data["updateSettings"]["error"]["__typename"],
        "HshMissingDetails"
    );

    // covers: OMS-REG-PRCM-HSH-01.22
    let person = mock_hsh(&["ORGANISATION_ACCESS"]);
    let data = run(
        UPDATE,
        json!({ "input": {
            "isEnabled": true, "url": person.base_url(), "username": "oms", "password": "typed"
        } }),
    )
    .await;
    assert_eq!(
        data["updateSettings"]["error"]["__typename"],
        "HshNotIntegrationUser"
    );

    // covers: OMS-REG-PRCM-HSH-01.2, OMS-REG-PRCM-HSH-01.19
    let hsh = mock_hsh(&["ORGANISATION_INTEGRATION"]);
    let data = run(
        UPDATE,
        json!({ "input": {
            "isEnabled": true, "url": hsh.base_url(), "username": "oms", "password": "typed"
        } }),
    )
    .await;
    assert_eq!(
        data["updateSettings"],
        json!({
            "__typename": "HshSettingsNode",
            "isEnabled": true,
            "url": hsh.base_url(),
            "username": "oms",
            "isConnected": true,
            "organisationName": "Ministry of Health",
        })
    );

    // covers: OMS-REG-PRCM-HSH-01.20
    // Turned off without the password, the rest is kept
    let data = run(
        UPDATE,
        json!({ "input": {
            "isEnabled": false, "url": hsh.base_url(), "username": "oms", "password": ""
        } }),
    )
    .await;
    assert_eq!(
        data["updateSettings"],
        json!({
            "__typename": "HshSettingsNode",
            "isEnabled": false,
            "url": hsh.base_url(),
            "username": "oms",
            "isConnected": false,
            "organisationName": "Ministry of Health",
        })
    );
    // covers: OMS-REG-PRCM-HSH-01.7
    // The password is never sent back
    let response =
        run_test_gql_query(&settings, r#"query { settings { password } }"#, &None, None).await;
    assert!(response.get("errors").is_some());

    // covers: OMS-REG-PRCM-HSH-02.9
    // A blank password is refused, even with one saved, and nothing is sent to HSH
    let other = MockServer::start();
    let other_calls = other.mock(|when, then| {
        when.method(POST).path("/graphql");
        then.status(200)
            .json_body(json!({ "data": { "authToken": { "token": "t1" } } }));
    });
    let data = run(
        TEST,
        json!({ "input": {
            "isEnabled": true, "url": other.base_url(), "username": "oms", "password": ""
        } }),
    )
    .await;
    assert_eq!(
        data["testConnection"]["error"]["__typename"],
        "HshMissingDetails"
    );
    other_calls.assert_calls(0);

    // covers: OMS-REG-PRCM-HSH-02.13
    let data = run(
        TEST,
        json!({ "input": {
            "isEnabled": true, "url": person.base_url(), "username": "oms", "password": "typed"
        } }),
    )
    .await;
    assert_eq!(
        data["testConnection"]["error"]["__typename"],
        "HshNotIntegrationUser"
    );

    // covers: OMS-REG-PRCM-HSH-02.1
    let data = run(
        TEST,
        json!({ "input": {
            "isEnabled": true, "url": hsh.base_url(), "username": "oms", "password": "typed"
        } }),
    )
    .await;
    assert_eq!(
        data["testConnection"],
        json!({
            "__typename": "HshConnectionTestNode",
            "username": "oms",
            "organisationName": "Ministry of Health",
        })
    );

    // covers: OMS-REG-PRCM-HSH-02.3
    let data = run(
        TEST,
        json!({ "input": {
            "isEnabled": true, "url": "http://127.0.0.1:9", "username": "oms", "password": "typed"
        } }),
    )
    .await;
    assert_eq!(
        data["testConnection"]["error"]["__typename"],
        "HshCannotReach"
    );
}

const SERVER_ADMIN: &str = "server_admin";
const NOT_ADMIN: &str = "not_admin";

/// The server's own permission check, with access control on, for one user
struct CheckedAuth {
    auth: AuthService,
    auth_data: AuthData,
    user_id: &'static str,
}

impl AuthServiceTrait for CheckedAuth {
    fn validate(
        &self,
        context: &ServiceContext,
        _: &AuthData,
        auth_token: &Option<String>,
        _: &Option<String>,
        resource_request: &ResourceAccessRequest,
    ) -> Result<ValidatedUser, AuthError> {
        self.auth.validate(
            context,
            &self.auth_data,
            auth_token,
            &Some(self.user_id.to_string()),
            resource_request,
        )
    }
}

fn checked_as(
    connection_manager: &StorageConnectionManager,
    user_id: &'static str,
) -> ServiceProvider {
    let mut service_provider = ServiceProvider::new(connection_manager.clone());
    service_provider.validation_service = Box::new(CheckedAuth {
        auth: AuthService::new(),
        auth_data: AuthData {
            session_store: Arc::new(Default::default()),
            cookie_suffix: "test".to_string(),
            no_ssl: true,
            debug_no_access_control: false,
        },
        user_id,
    });
    service_provider
}

fn add_user(connection: &StorageConnection, user_id: &str, permissions: &[PermissionType]) {
    UserAccountRowRepository::new(connection)
        .upsert_one(&UserAccountRow {
            id: user_id.to_string(),
            username: user_id.to_string(),
            ..Default::default()
        })
        .unwrap();
    for permission in permissions {
        UserPermissionRowRepository::new(connection)
            .upsert_one(&UserPermissionRow {
                id: format!("{user_id}_{permission:?}"),
                user_id: user_id.to_string(),
                store_id: Some(mock_store_a().id),
                permission: permission.clone(),
                context_id: None,
            })
            .unwrap();
    }
}

#[actix_rt::test]
async fn hsh_settings_need_server_admin() {
    // covers: OMS-REG-PRCM-HSH-01.13
    let (_, connection, connection_manager, settings) = setup_graphql_test(
        HshCentralQueries,
        HshCentralMutations,
        "hsh_settings_need_server_admin",
        MockDataInserts::none().names().stores(),
    )
    .await;
    test_util_set_is_central_server(true);
    add_user(&connection, SERVER_ADMIN, &[PermissionType::ServerAdmin]);
    add_user(&connection, NOT_ADMIN, &[PermissionType::StoreAccess]);

    let input = json!({ "input": {
        "isEnabled": false, "url": "https://hsh.example.org", "username": "oms", "password": "secret"
    } });
    for (query, variables) in [
        (SETTINGS, json!({})),
        (UPDATE, input.clone()),
        (TEST, input.clone()),
    ] {
        let refused = run_test_gql_query(
            &settings,
            query,
            &Some(variables.clone()),
            Some(checked_as(&connection_manager, NOT_ADMIN)),
        )
        .await;
        assert_eq!(refused["errors"][0]["message"], "Forbidden", "{refused:#}");
    }

    // A Server Admin is let through
    let allowed = run_test_gql_query(
        &settings,
        SETTINGS,
        &None,
        Some(checked_as(&connection_manager, SERVER_ADMIN)),
    )
    .await;
    assert!(allowed.get("errors").is_none(), "{allowed:#}");
    assert_eq!(allowed["data"]["settings"]["isConnected"], false);
}
