mod mutations;
pub mod plugin_data;
mod plugin_graphql;
mod queries;
pub mod types;

use async_graphql::*;
use graphql_core::pagination::PaginationInput;
use plugin_data::query::{PluginDataFilterInput, PluginDataResponse, PluginDataSortInput};
use queries::uploaded_info::PluginInfoNode;

#[derive(Default, Clone)]
pub struct PluginQueries;

#[Object]
impl PluginQueries {
    async fn plugin_data(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        plugin_code: String,
        #[graphql(desc = "Pagination option (first and offset)")] page: Option<PaginationInput>,
        filter: Option<PluginDataFilterInput>,
        sort: Option<Vec<PluginDataSortInput>>,
    ) -> Result<PluginDataResponse> {
        plugin_data::query::get_plugin_data(ctx, &store_id, &plugin_code, page, filter, sort)
    }

    async fn plugin_graphql_query(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        plugin_code: String,
        input: serde_json::Value,
    ) -> Result<serde_json::Value> {
        plugin_graphql::query::plugin_graphql_query(ctx, &store_id, &plugin_code, input).await
    }
}

#[derive(Default, Clone)]
pub struct CentralPluginQueries;
#[Object]
impl CentralPluginQueries {
    async fn uploaded_plugin_info(
        &self,
        ctx: &Context<'_>,
        file_id: String,
    ) -> Result<queries::uploaded_info::UploadedPluginInfoResponse> {
        queries::uploaded_info::uploaded_plugin_info(ctx, file_id).await
    }

    async fn installed_plugins(
        &self,
        ctx: &Context<'_>,
    ) -> Result<queries::installed_plugins::InstalledPluginConnector> {
        queries::installed_plugins::installed_plugins(ctx)
    }
}

#[derive(Default, Clone)]
pub struct CentralPluginMutations;
#[Object]
impl CentralPluginMutations {
    /// `programs` chooses the program for each of a form plugin's program keys
    /// (a key left out keeps the program it is already bound to); `takeOver`
    /// names document types whose existing entry, installed by no plugin, the
    /// plugin may take over; `blankOldUi` names taken-over types whose form
    /// on sites still running the old client may go blank, because the type
    /// carries no legacy UI schema (refused otherwise).
    async fn install_uploaded_plugin(
        &self,
        ctx: &Context<'_>,
        file_id: String,
        programs: Option<Vec<mutations::install::PluginProgramInput>>,
        take_over: Option<Vec<String>>,
        blank_old_ui: Option<Vec<String>>,
    ) -> Result<PluginInfoNode> {
        mutations::install::install_uploaded_plugin(ctx, file_id, programs, take_over, blank_old_ui)
            .await
    }

    async fn uninstall_plugin(
        &self,
        ctx: &Context<'_>,
        id: String,
    ) -> Result<mutations::uninstall::UninstallPluginNode> {
        mutations::uninstall::uninstall_plugin(ctx, id)
    }
}

#[derive(Default, Clone)]
pub struct PluginMutations;

#[Object]
impl PluginMutations {
    async fn insert_plugin_data(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: plugin_data::mutations::insert::InsertPluginDataInput,
    ) -> Result<plugin_data::mutations::insert::InsertResponse> {
        plugin_data::mutations::insert::insert_plugin_data(ctx, &store_id, input)
    }

    async fn update_plugin_data(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: plugin_data::mutations::update::UpdatePluginDataInput,
    ) -> Result<plugin_data::mutations::update::UpdateResponse> {
        plugin_data::mutations::update::update_plugin_data(ctx, &store_id, input)
    }

    async fn delete_plugin_data(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        id: String,
    ) -> Result<plugin_data::mutations::delete::DeleteResponse> {
        plugin_data::mutations::delete::delete_plugin_data(ctx, &store_id, id)
    }
}
