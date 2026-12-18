mod errors;
mod insert;
mod line;
mod name_join;
mod queries;
mod update;

use async_graphql::*;
pub use errors::*;
use graphql_core::pagination::PaginationInput;
pub use insert::*;
pub use line::*;
pub use name_join::*;
pub use queries::*;
pub use update::*;

/// Master lists, the items on them and the names they're given to.
#[derive(Default, Clone)]
pub struct CentralMasterListQueries;

#[Object]
impl CentralMasterListQueries {
    /// Every master list, inactive ones too, by name.
    pub async fn master_lists(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        filter: Option<CentralMasterListFilterInput>,
    ) -> Result<CentralMasterListConnector> {
        master_lists(ctx, &store_id, filter)
    }

    pub async fn master_list(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        id: String,
    ) -> Result<Option<CentralMasterListNode>> {
        master_list(ctx, &store_id, &id)
    }

    /// A page of the items on a master list, by item name unless `sort` says otherwise.
    pub async fn master_list_lines(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        master_list_id: String,
        page: Option<PaginationInput>,
        filter: Option<CentralMasterListLineFilterInput>,
        sort: Option<CentralMasterListLineSortInput>,
    ) -> Result<CentralMasterListLineConnector> {
        master_list_lines(ctx, &store_id, &master_list_id, page, filter, sort)
    }

    /// Every name a master list is given to, by name.
    pub async fn master_list_name_joins(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        master_list_id: String,
    ) -> Result<CentralMasterListNameJoinConnector> {
        master_list_name_joins(ctx, &store_id, &master_list_id)
    }
}

#[derive(Default, Clone)]
pub struct CentralMasterListMutations;

#[Object]
impl CentralMasterListMutations {
    pub async fn insert_master_list(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: InsertCentralMasterListInput,
    ) -> Result<InsertCentralMasterListResponse> {
        insert_master_list(ctx, &store_id, input)
    }

    pub async fn update_master_list(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UpdateCentralMasterListInput,
    ) -> Result<UpdateCentralMasterListResponse> {
        update_master_list(ctx, &store_id, input)
    }

    pub async fn insert_master_list_line(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: InsertCentralMasterListLineInput,
    ) -> Result<InsertCentralMasterListLineResponse> {
        insert_master_list_line(ctx, &store_id, input)
    }

    pub async fn update_master_list_line(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UpdateCentralMasterListLineInput,
    ) -> Result<UpdateCentralMasterListLineResponse> {
        update_master_list_line(ctx, &store_id, input)
    }

    pub async fn delete_master_list_line(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: DeleteCentralMasterListLineInput,
    ) -> Result<DeleteCentralMasterListLineResponse> {
        delete_master_list_line(ctx, &store_id, input)
    }

    pub async fn insert_master_list_name_join(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: InsertCentralMasterListNameJoinInput,
    ) -> Result<InsertCentralMasterListNameJoinResponse> {
        insert_master_list_name_join(ctx, &store_id, input)
    }

    pub async fn delete_master_list_name_join(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: DeleteCentralMasterListNameJoinInput,
    ) -> Result<DeleteCentralMasterListNameJoinResponse> {
        delete_master_list_name_join(ctx, &store_id, input)
    }
}

#[cfg(test)]
mod tests;
