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
                resource: Resource::ManualSync,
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

#[cfg(test)]
mod test {
    use graphql_core::{assert_standard_graphql_error, test_helpers::setup_graphql_test};
    use repository::mock::MockDataInserts;
    use serde_json::json;
    use service::sync::CentralServerConfig;

    use crate::{GeneralMutations, GeneralQueries};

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
