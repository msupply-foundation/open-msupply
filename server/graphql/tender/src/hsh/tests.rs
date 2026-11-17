use graphql_core::test_helpers::{run_test_gql_query, setup_graphql_test};
use httpmock::{Method::POST, MockServer};
use repository::mock::MockDataInserts;
use serde_json::{Value, json};
use service::sync::test_util_set_is_central_server;

use super::{HshCentralMutations, HshCentralQueries};

const SETTINGS: &str = r#"query { settings { isEnabled url username hasPassword isConnected } }"#;

const UPDATE: &str = r#"mutation update($input: HshSettingsInputNode!) {
    updateSettings(input: $input) {
        __typename
        ... on HshSettingsNode { isEnabled url username hasPassword isConnected }
        ... on UpdateHshSettingsError { error { __typename } }
    }
}"#;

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

    let data = run(SETTINGS, json!({})).await;
    assert_eq!(data["settings"]["isConnected"], false);
    assert_eq!(data["settings"]["hasPassword"], false);

    // covers: OMS-REG-PRCM-HSH-01.3
    let data = run(
        UPDATE,
        json!({ "input": { "isEnabled": true, "url": "https://hsh.example.org", "username": "oms" } }),
    )
    .await;
    assert_eq!(
        data["updateSettings"]["error"]["__typename"],
        "HshMissingDetails"
    );

    // covers: OMS-REG-PRCM-HSH-01.2
    let data = run(
        UPDATE,
        json!({ "input": {
            "isEnabled": true, "url": "https://hsh.example.org", "username": "oms", "password": "secret"
        } }),
    )
    .await;
    assert_eq!(
        data["updateSettings"],
        json!({
            "__typename": "HshSettingsNode",
            "isEnabled": true,
            "url": "https://hsh.example.org",
            "username": "oms",
            "hasPassword": true,
            "isConnected": true,
        })
    );
    // covers: OMS-REG-PRCM-HSH-01.7
    // The password is never sent back
    let response =
        run_test_gql_query(&settings, r#"query { settings { password } }"#, &None, None).await;
    assert!(response.get("errors").is_some());

    // covers: OMS-REG-PRCM-HSH-02.8
    // Another address with the password left out is refused, and nothing is sent to it
    let other = MockServer::start();
    let other_calls = other.mock(|when, then| {
        when.method(POST).path("/graphql");
        then.status(200)
            .json_body(json!({ "data": { "authToken": { "token": "t1" } } }));
    });
    let data = run(
        TEST,
        json!({ "input": { "isEnabled": true, "url": other.base_url(), "username": "oms" } }),
    )
    .await;
    assert_eq!(
        data["testConnection"]["error"]["__typename"],
        "HshMissingDetails"
    );
    other_calls.assert_calls(0);

    // covers: OMS-REG-PRCM-HSH-02.1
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
            "organisation": { "id": "org", "code": "MOH", "name": "Ministry of Health" }
        } } }));
    });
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
