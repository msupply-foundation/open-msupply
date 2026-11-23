mod graphql {
    use async_graphql::EmptyMutation;
    use graphql_core::{assert_graphql_query, test_helpers::setup_graphql_test};
    use repository::{PermissionType, StorageConnectionManager, mock::MockDataInserts};
    use serde_json::json;
    use service::{
        auth::{
            AuthDeniedKind, AuthError, AuthService, AuthServiceTrait, PermissionDSL, Resource,
            ResourceAccessRequest, ValidatedUser,
        },
        auth_data::AuthData,
        service_provider::{ServiceContext, ServiceProvider},
    };

    use crate::{GeneralMutations, GeneralQueries};

    /// A user without Server Admin: refuses that permission and passes every other
    /// request to the auth service, which lets everything through in these tests (as
    /// it does for a Server Admin when no override is given).
    struct WithoutServerAdmin(AuthService);
    impl AuthServiceTrait for WithoutServerAdmin {
        fn validate(
            &self,
            ctx: &ServiceContext,
            auth_data: &AuthData,
            auth_token: &Option<String>,
            override_user_id: &Option<String>,
            request: &ResourceAccessRequest,
        ) -> Result<ValidatedUser, AuthError> {
            if request.resource == Resource::ServerAdmin {
                return Err(AuthError::Denied(AuthDeniedKind::InsufficientPermission {
                    msg: "Missing permission".to_string(),
                    required_permissions: PermissionDSL::HasPermission(PermissionType::ServerAdmin),
                }));
            }
            self.0
                .validate(ctx, auth_data, auth_token, override_user_id, request)
        }
    }

    fn without_server_admin(connection_manager: &StorageConnectionManager) -> ServiceProvider {
        let mut service_provider = ServiceProvider::new(connection_manager.clone());
        service_provider.validation_service = Box::new(WithoutServerAdmin(AuthService::new()));
        service_provider
    }

    const IDS_QUERY: &str = r#"query activityLogs($storeId: String!, $filter: ActivityLogFilterInput) {
        activityLogs(storeId: $storeId, filter: $filter) {
            ... on ActivityLogConnector {
                nodes {
                    id
                }
            }
        }
    }"#;

    fn ids(ids: &[&str]) -> serde_json::Value {
        let nodes: Vec<_> = ids.iter().map(|id| json!({ "id": id })).collect();
        json!({ "activityLogs": { "nodes": nodes } })
    }

    // Mock entries: log_a has no store, log_b and log_c are store_b's

    #[actix_rt::test]
    async fn test_graphql_activity_logs_store_user() {
        let (_, _, connection_manager, settings) = setup_graphql_test(
            GeneralQueries,
            EmptyMutation,
            "test_activity_logs_store_user",
            MockDataInserts::all(),
        )
        .await;

        // Only the signed-in store's entries: not log_a, which has no store
        assert_graphql_query!(
            &settings,
            IDS_QUERY,
            &Some(json!({ "storeId": "store_b" })),
            Some(&ids(&["log_b", "log_c"])),
            Some(without_server_admin(&connection_manager))
        );
        // Asking for entries with no store through the filter returns none
        assert_graphql_query!(
            &settings,
            IDS_QUERY,
            &Some(json!({
                "storeId": "store_b",
                "filter": { "storeId": { "equalAnyOrNull": ["store_b"] } }
            })),
            Some(&ids(&["log_b", "log_c"])),
            Some(without_server_admin(&connection_manager))
        );
        assert_graphql_query!(
            &settings,
            IDS_QUERY,
            &Some(json!({ "storeId": "store_a" })),
            Some(&ids(&[])),
            Some(without_server_admin(&connection_manager))
        );
    }

    #[actix_rt::test]
    async fn test_graphql_activity_logs_server_admin() {
        let (_, _, _, settings) = setup_graphql_test(
            GeneralQueries,
            EmptyMutation,
            "test_activity_logs_server_admin",
            MockDataInserts::all(),
        )
        .await;

        // The signed-in store's entries and those with no store
        assert_graphql_query!(
            &settings,
            IDS_QUERY,
            &Some(json!({ "storeId": "store_b" })),
            Some(&ids(&["log_a", "log_b", "log_c"])),
            None
        );
        // Never another store's: signed in to store_a, store_b's entries aren't returned
        assert_graphql_query!(
            &settings,
            IDS_QUERY,
            &Some(json!({ "storeId": "store_a" })),
            Some(&ids(&["log_a"])),
            None
        );
        // Nor when the filter names that store
        assert_graphql_query!(
            &settings,
            IDS_QUERY,
            &Some(json!({
                "storeId": "store_a",
                "filter": { "storeId": { "equalTo": "store_b" } }
            })),
            Some(&ids(&[])),
            None
        );
        // A store filter narrows the result to that store's entries
        assert_graphql_query!(
            &settings,
            IDS_QUERY,
            &Some(json!({
                "storeId": "store_b",
                "filter": { "storeId": { "equalTo": "store_b" } }
            })),
            Some(&ids(&["log_b", "log_c"])),
            None
        );
    }

    #[actix_rt::test]
    async fn test_graphql_activity_logs_label_printer_change() {
        let (_, _, connection_manager, settings) = setup_graphql_test(
            GeneralQueries,
            GeneralMutations,
            "test_activity_logs_label_printer_change",
            MockDataInserts::all(),
        )
        .await;

        let mutation = r#"mutation update($input: LabelPrinterSettingsInput!) {
            updateLabelPrinterSettings(input: $input) {
                ... on LabelPrinterUpdateResult { success }
            }
        }"#;
        let input = json!({
            "input": { "address": "10.0.0.9", "labelHeight": 70, "labelWidth": 100, "port": 9100 }
        });
        let expected = json!({ "updateLabelPrinterSettings": { "success": true } });
        assert_graphql_query!(&settings, mutation, &Some(input), &expected, None);

        let query = r#"query activityLogs($storeId: String!) {
            activityLogs(storeId: $storeId, filter: { type: { equalTo: LABEL_PRINTER_SETTINGS_UPDATED } }) {
                ... on ActivityLogConnector {
                    nodes {
                        type
                        storeId
                    }
                }
            }
        }"#;
        let variables = Some(json!({ "storeId": "store_a" }));

        // Saved under no store, so it's returned to a Server Admin
        let expected = json!({
            "activityLogs": {
                "nodes": [{ "type": "LABEL_PRINTER_SETTINGS_UPDATED", "storeId": null }]
            }
        });
        assert_graphql_query!(&settings, query, &variables, &expected, None);

        // and not to a user without Server Admin
        let expected = json!({ "activityLogs": { "nodes": [] } });
        assert_graphql_query!(
            &settings,
            query,
            &variables,
            &expected,
            Some(without_server_admin(&connection_manager))
        );
    }

    #[actix_rt::test]
    async fn test_graphql_activity_logs_query() {
        let (_, _, connection_manager, settings) = setup_graphql_test(
            GeneralQueries,
            EmptyMutation,
            "test_activity_logs_query",
            MockDataInserts::all(),
        )
        .await;

        let query = r#"query activityLogs($storeId: String!) {
            activityLogs(storeId: $storeId) {
                ... on ActivityLogConnector {
                    nodes {
                        datetime
                        id
                        type
                        recordId
                        storeId
                    }
                }
            }
        }"#;

        // Without Server Admin, only the signed-in store's entries: not log_a, which has no store
        let variables = json!({
            "storeId": "store_b"
        });

        let expected = json!({
            "activityLogs": {
                "nodes": [
                    {
                        "datetime": "2020-01-01T00:00:00+00:00",
                        "id": "log_b",
                        "type": "INVOICE_CREATED",
                        "recordId": "outbound_shipment_a",
                        "storeId": "store_b",
                    },
                    {
                        "datetime": "2020-01-01T00:00:00+00:00",
                        "id": "log_c",
                        "type": "INVOICE_STATUS_ALLOCATED",
                        "recordId": "inbound_shipment_a",
                        "storeId": "store_b",
                    },
                ]
            }
        });

        assert_graphql_query!(
            &settings,
            query,
            &Some(variables),
            Some(&expected),
            Some(without_server_admin(&connection_manager))
        );

        // Another store's entries can't be asked for through the filter
        let query = r#"query activityLogs($storeId: String!, $filter: ActivityLogFilterInput!) {
            activityLogs(storeId: $storeId, filter: $filter) {
                ... on ActivityLogConnector {
                    nodes {
                        id
                    }
                }
            }
        }"#;
        let variables = json!({
            "storeId": "store_a",
            "filter": { "storeId": { "equalTo": "store_b" } }
        });
        let expected = json!({ "activityLogs": { "nodes": [] } });
        assert_graphql_query!(&settings, query, &Some(variables), Some(&expected), None);
    }

    #[actix_rt::test]
    async fn test_graphql_activity_logs_query_loaders() {
        let (_, _, _, settings) = setup_graphql_test(
            GeneralQueries,
            EmptyMutation,
            "test_activity_logs_query_loaders",
            MockDataInserts::all(),
        )
        .await;

        let query = r#"query activityLogs($storeId: String!, $activityLogFilter: ActivityLogFilterInput!) {
            activityLogs(storeId: $storeId, filter: $activityLogFilter) {
                ... on ActivityLogConnector {
                    nodes {
                        datetime
                        id
                        type
                        recordId
                        store {
                            id
                        }
                        storeId
                        user {
                            userId
                        }
                    }
                }
            }
        }"#;

        let variables = json!({
            "storeId": "store_b",
            "activityLogFilter": {
                "type": {
                    "equalTo": "INVOICE_CREATED"
                }
            }
        });

        let expected = json!({
            "activityLogs": {
                "nodes": [
                    {
                        "id": "log_b",
                        "type": "INVOICE_CREATED",
                        "recordId": "outbound_shipment_a",
                        "datetime": "2020-01-01T00:00:00+00:00",
                        "store": {
                            "id": "store_b"
                        },
                        "storeId": "store_b",
                        "user": {
                            "userId": "user_account_a"
                        }
                    }
                ]
            }
        });
        assert_graphql_query!(&settings, query, &Some(variables), &expected, None);
    }
}
