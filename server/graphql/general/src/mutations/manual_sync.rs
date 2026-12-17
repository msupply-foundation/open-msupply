use async_graphql::*;

use graphql_core::{
    ContextExt,
    standard_graphql_error::{StandardGraphqlError, validate_auth},
};
use service::{
    auth::{Resource, ResourceAccessRequest},
    sync::{
        CentralServerConfig, maintenance_mode::is_maintenance_mode,
        sync_status::status::InitialisationStatus,
    },
};

pub fn manual_sync(ctx: &Context<'_>, with_auth: bool) -> Result<String> {
    if with_auth {
        validate_auth(
            ctx,
            &ResourceAccessRequest {
                resource: manual_sync_resource(),
                store_id: None,
                require_central_standalone: false,
            },
        )?;
    }

    // A standalone central server has no upstream: its sync driver never runs, so a trigger
    // would be acknowledged and then never acted on.
    if CentralServerConfig::is_standalone_central() {
        return Err(StandardGraphqlError::BadUserInput(
            "A standalone central server has no upstream server to sync with".to_string(),
        )
        .extend());
    }

    let service_provider = ctx.service_provider();
    let service_context = service_provider.basic_context()?;

    let initialisation_status = service_provider
        .sync_status_service
        .get_initialisation_status(&service_context)?;

    if initialisation_status == InitialisationStatus::PreInitialisation {
        return Err(StandardGraphqlError::BadUserInput(
            "Cannot trigger sync in pre initialisation state".to_string(),
        )
        .extend());
    };

    // The admin pause only applies once initialised: an initialising site must still be able
    // to trigger its first sync with the flag set.
    if matches!(initialisation_status, InitialisationStatus::Initialised(_))
        && service_provider.settings.is_sync_paused(&service_context)?
    {
        // In maintenance mode (#840) a manual sync is how a server admin runs the integration
        // the mode exists for, so it is forced past the pause. Only server admins can be
        // signed in while the mode is on.
        if is_maintenance_mode(&service_context.connection)? {
            service_provider.sync_trigger.trigger_forced();
            return Ok("Sync triggered".to_string());
        }

        return Err(StandardGraphqlError::BadUserInput(
            "Sync is paused. A server administrator can resume it from sync settings".to_string(),
        )
        .extend());
    }

    service_provider.sync_trigger.trigger();

    Ok("Sync triggered".to_string())
}

/// On a central server only a server admin can start a sync (#3352). Every run ends with each
/// open tab re-reading its data, and on a busy central most presses came from ordinary users
/// pressing again while waiting for a record. The scheduled sync brings the same data in.
/// A remote site's users can still sync whenever they need to.
fn manual_sync_resource() -> Resource {
    if CentralServerConfig::is_central_server() {
        Resource::ServerAdmin
    } else {
        Resource::ManualSync
    }
}

#[cfg(test)]
mod test {
    use std::sync::Arc;

    use graphql_core::{
        assert_standard_graphql_error,
        test_helpers::{TestGraphqlSettings, run_test_gql_query, setup_graphql_test},
    };
    use repository::{
        PermissionType, StorageConnection, StorageConnectionManager, UserAccountRow,
        UserAccountRowRepository, UserPermissionRow, UserPermissionRowRepository,
        mock::{MockDataInserts, mock_store_a},
    };
    use serde_json::json;
    use service::{
        auth::{AuthError, AuthService, AuthServiceTrait, ResourceAccessRequest, ValidatedUser},
        auth_data::AuthData,
        service_provider::{ServiceContext, ServiceProvider},
        sync::{CentralServerConfig, test_util_set_is_central_server},
    };

    use crate::{GeneralMutations, GeneralQueries};

    const SERVER_ADMIN: &str = "server_admin";
    const NOT_ADMIN: &str = "not_admin";
    const MANUAL_SYNC: &str = r#"mutation { manualSync }"#;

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

    fn add_user(connection: &StorageConnection, user_id: &str, permission: PermissionType) {
        UserAccountRowRepository::new(connection)
            .upsert_one(&UserAccountRow {
                id: user_id.to_string(),
                username: user_id.to_string(),
                ..Default::default()
            })
            .unwrap();
        UserPermissionRowRepository::new(connection)
            .upsert_one(&UserPermissionRow {
                id: format!("{user_id}_{permission:?}"),
                user_id: user_id.to_string(),
                store_id: Some(mock_store_a().id),
                permission,
                context_id: None,
            })
            .unwrap();
    }

    /// The first error a trigger from this user gets
    async fn first_error(
        settings: &TestGraphqlSettings<GeneralQueries, GeneralMutations>,
        connection_manager: &StorageConnectionManager,
        user_id: &'static str,
    ) -> serde_json::Value {
        let response = run_test_gql_query(
            settings,
            MANUAL_SYNC,
            &None,
            Some(checked_as(connection_manager, user_id)),
        )
        .await;
        response["errors"][0].clone()
    }

    fn assert_refused(error: &serde_json::Value) {
        assert_eq!(error["message"], "Forbidden", "{error:#}");
    }

    /// Got past the permission check. The test site isn't initialised, so the trigger stops at
    /// the next check instead.
    fn assert_permitted(error: &serde_json::Value) {
        assert_eq!(
            error["extensions"]["details"], "Cannot trigger sync in pre initialisation state",
            "{error:#}"
        );
    }

    #[actix_rt::test]
    async fn test_graphql_manual_sync_needs_server_admin_on_central() {
        // covers: OMS-REG-SYNC-03.38
        let (_, connection, connection_manager, settings) = setup_graphql_test(
            GeneralQueries,
            GeneralMutations,
            "test_graphql_manual_sync_needs_server_admin_on_central",
            MockDataInserts::none().names().stores(),
        )
        .await;
        // Process-wide state: nextest runs each test in its own process.
        test_util_set_is_central_server(true);
        add_user(&connection, SERVER_ADMIN, PermissionType::ServerAdmin);
        add_user(&connection, NOT_ADMIN, PermissionType::StoreAccess);

        assert_refused(&first_error(&settings, &connection_manager, NOT_ADMIN).await);
        assert_permitted(&first_error(&settings, &connection_manager, SERVER_ADMIN).await);
    }

    #[actix_rt::test]
    async fn test_graphql_manual_sync_open_to_any_user_on_remote_site() {
        // covers: OMS-REG-SYNC-03.39
        let (_, connection, connection_manager, settings) = setup_graphql_test(
            GeneralQueries,
            GeneralMutations,
            "test_graphql_manual_sync_open_to_any_user_on_remote_site",
            MockDataInserts::none().names().stores(),
        )
        .await;
        test_util_set_is_central_server(false);
        add_user(&connection, NOT_ADMIN, PermissionType::StoreAccess);

        assert_permitted(&first_error(&settings, &connection_manager, NOT_ADMIN).await);
    }

    #[actix_rt::test]
    async fn test_graphql_manual_sync_refused_on_standalone_central() {
        let (_, _, _, settings) = setup_graphql_test(
            GeneralQueries,
            GeneralMutations,
            "test_graphql_manual_sync_refused_on_standalone_central",
            MockDataInserts::none(),
        )
        .await;
        // Process-wide state: nextest runs each test in its own process.
        CentralServerConfig::set_standalone_central();

        let variables: Option<serde_json::Value> = None;
        assert_standard_graphql_error!(
            &settings,
            r#"mutation { manualSync }"#,
            &variables,
            "Bad user input",
            Some(json!({
                "details": "A standalone central server has no upstream server to sync with"
            })),
            None
        );
    }
}
