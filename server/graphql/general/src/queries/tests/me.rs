mod graphql {
    use async_graphql::EmptyMutation;
    use graphql_core::{assert_standard_graphql_error, test_helpers::setup_graphql_test};
    use repository::{
        KeyType, KeyValueStoreRepository,
        mock::{MockDataInserts, mock_store_a},
    };
    use serde_json::json;

    use crate::GeneralQueries;

    /// A signed-in user with no store on this site (their access was removed by sync) gets
    /// "No site access", which the front end tells apart from an unexpected error.
    #[actix_rt::test]
    async fn test_graphql_me_no_site_access() {
        let (_, connection, _, settings) = setup_graphql_test(
            GeneralQueries,
            EmptyMutation,
            "test_graphql_me_no_site_access",
            MockDataInserts::none()
                .names()
                .stores()
                .user_accounts()
                .user_store_joins(),
        )
        .await;

        KeyValueStoreRepository::new(&connection)
            .set_i32(KeyType::SettingsSyncSiteId, Some(mock_store_a().site_id))
            .unwrap();

        // Without a token the test server validates as "dummy_user", who has no store here.
        let query = r#"query { me { ... on UserNode { userId } } }"#;

        assert_standard_graphql_error!(
            &settings,
            query,
            &None,
            "No site access",
            Some(json!({ "details": "User has no store on this site" })),
            None
        );
    }
}
