use async_graphql::*;
use graphql_core::{ContextExt, standard_graphql_error::validate_auth};
use graphql_types::types::{
    OkResponse, PreferenceDescriptionNode, PreferenceNodeType, PreferencesNode,
};
use service::{
    auth::{Resource, ResourceAccessRequest},
    preference::PreferenceType,
};

mod common_medicine;
mod consumption_estimate;
mod upsert;
pub use common_medicine::{CommonMedicineMutations, CommonMedicineQueries};
use consumption_estimate::*;
use upsert::*;

#[derive(Default, Clone)]
pub struct PreferenceQueries;
#[Object]
impl PreferenceQueries {
    /// Returns the relevant set of preferences based on context (e.g. current store)
    pub async fn preferences(
        &self,
        ctx: &Context<'_>,
        store_id: String,
    ) -> Result<PreferencesNode> {
        let user = validate_auth(
            ctx,
            &ResourceAccessRequest {
                resource: Resource::QueryStorePreferences,
                store_id: Some(store_id.clone()),
                require_central_standalone: false,
            },
        )?;

        let service_provider = ctx.service_provider();
        let service_ctx = service_provider.context(store_id.to_string(), user.user_id)?;
        let service = &service_provider.preference_service;

        // Instead of all service/DB calls, errors handled here, we just get registry
        let pref_registry = service.get_preference_provider();

        // Loading (DB call) of each pref is done in the node resolver, so we only query for the
        // prefs we need
        Ok(PreferencesNode::from_domain(
            service_ctx.connection,
            Some(store_id),
            pref_registry,
        ))
    }

    /// The list of preferences and their current values (used for the admin/edit page)
    pub async fn preference_descriptions(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        pref_type: PreferenceNodeType,
        pref_context: PreferenceDescriptionContext,
    ) -> Result<Vec<PreferenceDescriptionNode>> {
        let user = validate_auth(
            ctx,
            &ResourceAccessRequest {
                resource: Resource::QueryStore,
                store_id: Some(store_id.clone()),
                require_central_standalone: false,
            },
        )?;

        let service_provider = ctx.service_provider();
        let service_context = service_provider.context(store_id.clone(), user.user_id)?;
        let service = &service_provider.preference_service;

        // `pref_context.store_id` is deliberately not limited to the signed-in store: the
        // preferences page is a central-data page (saving needs `EditCentralData`) that
        // reads any store's values to edit them, and preferences are settings, not
        // another store's transactions.
        let prefs = service.get_preference_descriptions(
            service_context.connection,
            pref_context.store_id,
            PreferenceType::from(pref_type),
        )?;

        Ok(prefs
            .into_iter()
            .map(|pref| PreferenceDescriptionNode { pref })
            .collect())
    }

    /// The store's estimated consumption, entered for a store without consumption
    /// history of its own and added on top of real consumption when calculating AMC
    pub async fn consumption_estimates(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        for_store_id: String,
    ) -> Result<ConsumptionEstimatesNode> {
        consumption_estimates(ctx, store_id, for_store_id)
    }
}

// --
// mutations from central only UI

#[derive(Default, Clone)]
pub struct PreferenceMutations;

#[Object]
impl PreferenceMutations {
    pub async fn upsert_preferences(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UpsertPreferencesInput,
    ) -> Result<OkResponse> {
        upsert_preferences(ctx, store_id, input).map_err(|err| {
            log::error!("Error upserting preferences: {err:?}");
            err
        })?;

        Ok(OkResponse)
    }

    /// Replaces the estimated consumption of the items named: each ends up with
    /// exactly the months given, and unchanged months aren't rewritten. Items not
    /// named are left alone. Nothing is saved if any line has a problem; `dryRun`
    /// checks the lines without saving.
    pub async fn replace_consumption_estimates(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: ReplaceConsumptionEstimatesInput,
    ) -> Result<ReplaceConsumptionEstimatesResponse> {
        replace_estimates(ctx, store_id, input)
    }

    /// Removes all of a store's estimated consumption
    pub async fn clear_consumption_estimates(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        for_store_id: String,
    ) -> Result<OkResponse> {
        clear_estimates(ctx, store_id, for_store_id)?;
        Ok(OkResponse)
    }
}

#[derive(InputObject)]
/// The context we are editing pref within (e.g. prefs for given store, user, etc.)
pub struct PreferenceDescriptionContext {
    pub store_id: Option<String>,
}
