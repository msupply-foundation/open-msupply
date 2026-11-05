mod graphql {
    use async_graphql::EmptyMutation;
    use graphql_core::{assert_graphql_query, test_helpers::setup_graphql_test};
    use repository::mock::MockDataInserts;
    use serde_json::json;

    use crate::GeneralQueries;

    #[actix_rt::test]
    async fn test_graphql_activity_logs_query() {
        let (_, _, _, settings) = setup_graphql_test(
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

        let variables = json!({
            "storeId": "store_a"
        });

        let expected = json!({
            "activityLogs": {
                "nodes": [
                    {
                        "datetime": "2020-01-01T00:00:00+00:00",
                        "id": "log_a",
                        "type": "USER_LOGGED_IN",
                        "recordId": null,
                        "storeId": null,
                    },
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
            "storeId": "store_a",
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

    /// A tender's Log tab: entries for the tender, filtered by event and by high risk, each
    /// marked high risk or not.
    #[actix_rt::test]
    async fn test_graphql_activity_logs_tender_filters() {
        use graphql_core::test_helpers::{run_test_gql_query, setup_graphql_test_with_data};
        use repository::{ActivityLogRow, ActivityLogType, mock::MockData};

        let log = |id: &str, record_id: &str, r#type: ActivityLogType| ActivityLogRow {
            id: id.to_string(),
            r#type,
            user_id: Some("user_account_a".to_string()),
            store_id: Some("store_a".to_string()),
            record_id: Some(record_id.to_string()),
            datetime: chrono::NaiveDate::from_ymd_opt(2026, 1, 1)
                .unwrap()
                .and_hms_opt(0, 0, 0)
                .unwrap(),
            changed_to: None,
            changed_from: None,
        };
        let (_, _, _, settings) = setup_graphql_test_with_data(
            GeneralQueries,
            EmptyMutation,
            "test_activity_logs_tender_filters",
            MockDataInserts::all(),
            MockData {
                activity_logs: vec![
                    log("created", "tender_a", ActivityLogType::TenderCreated),
                    log("quote", "tender_a", ActivityLogType::TenderQuoteChanged),
                    log(
                        "uploaded",
                        "tender_a",
                        ActivityLogType::TenderDocumentVersionUploaded,
                    ),
                    log(
                        "other_quote",
                        "tender_b",
                        ActivityLogType::TenderQuoteChanged,
                    ),
                ],
                ..Default::default()
            },
        )
        .await;

        let query = r#"query activityLogs($storeId: String!, $filter: ActivityLogFilterInput!) {
            activityLogs(storeId: $storeId, filter: $filter, sort: { key: id }) {
                ... on ActivityLogConnector { nodes { id isHighRisk } }
            }
        }"#;
        let logs = async |filter: serde_json::Value| -> Vec<(String, bool)> {
            let response = run_test_gql_query(
                &settings,
                query,
                &Some(json!({ "storeId": "store_a", "filter": filter })),
                None,
            )
            .await;
            response["data"]["activityLogs"]["nodes"]
                .as_array()
                .unwrap_or_else(|| panic!("{response}"))
                .iter()
                .map(|node| {
                    (
                        node["id"].as_str().unwrap().to_string(),
                        node["isHighRisk"].as_bool().unwrap(),
                    )
                })
                .collect()
        };
        let entry = |id: &str, high_risk: bool| (id.to_string(), high_risk);
        let tender_a = json!({ "equalTo": "tender_a" });

        // covers: OMS-REG-PRCM-06.12
        assert_eq!(
            logs(json!({ "recordId": tender_a })).await,
            vec![
                entry("created", false),
                entry("quote", true),
                entry("uploaded", false),
            ]
        );

        // covers: OMS-REG-PRCM-06.6
        assert_eq!(
            logs(json!({
                "recordId": tender_a,
                "type": { "equalAny": ["TENDER_CREATED", "TENDER_DOCUMENT_VERSION_UPLOADED"] }
            }))
            .await,
            vec![entry("created", false), entry("uploaded", false)]
        );

        // covers: OMS-REG-PRCM-06.7
        assert_eq!(
            logs(json!({ "recordId": tender_a, "isHighRisk": true })).await,
            vec![entry("quote", true)]
        );
        assert_eq!(
            logs(json!({ "recordId": tender_a, "isHighRisk": false })).await,
            vec![entry("created", false), entry("uploaded", false)]
        );
        // High risk within the chosen events.
        assert_eq!(
            logs(json!({
                "recordId": tender_a,
                "type": { "equalAny": ["TENDER_CREATED"] },
                "isHighRisk": true
            }))
            .await,
            vec![]
        );
    }
}
