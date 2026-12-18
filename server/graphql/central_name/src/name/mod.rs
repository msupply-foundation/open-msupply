mod delete;
mod insert;
mod queries;
mod update;
mod visibility;

use async_graphql::*;
pub use delete::*;
use graphql_core::pagination::PaginationInput;
pub use insert::*;
pub use queries::*;
pub use update::*;
pub use visibility::*;

#[derive(Default, Clone)]
pub struct CentralNameQueries;

#[Object]
impl CentralNameQueries {
    /// A page of customers, suppliers, manufacturers and donors, deleted ones too. Never patients
    /// or system names.
    pub async fn names(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        page: Option<PaginationInput>,
        filter: Option<CentralNameFilterInput>,
        sort: Option<CentralNameSortInput>,
    ) -> Result<CentralNameConnector> {
        names(ctx, &store_id, page, filter, sort)
    }

    /// `null` for a patient, a system name or an id not saved.
    pub async fn name(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        id: String,
    ) -> Result<Option<CentralNameNode>> {
        name(ctx, &store_id, &id)
    }

    /// The stores that see the name, by store code.
    pub async fn name_stores(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        name_id: String,
    ) -> Result<CentralNameStoreJoinConnector> {
        name_stores(ctx, &store_id, &name_id)
    }
}

#[derive(Default, Clone)]
pub struct CentralNameMutations;

#[Object]
impl CentralNameMutations {
    pub async fn insert_name(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: InsertCentralNameInput,
    ) -> Result<InsertCentralNameResponse> {
        insert_name(ctx, &store_id, input)
    }

    pub async fn update_name(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UpdateCentralNameInput,
    ) -> Result<UpdateCentralNameResponse> {
        update_name(ctx, &store_id, input)
    }

    /// Marks the name deleted, so what refers to it still finds it.
    pub async fn delete_name(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        id: String,
    ) -> Result<DeleteCentralNameResponse> {
        delete_name(ctx, &store_id, &id)
    }

    /// Adds and removes joins so exactly `storeIds` see the name. A join added takes the name's
    /// customer and supplier flags; one kept keeps its own.
    pub async fn set_name_visibility(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: SetCentralNameVisibilityInput,
    ) -> Result<SetCentralNameVisibilityResponse> {
        set_name_visibility(ctx, &store_id, input)
    }

    /// Lets one more store see the name.
    pub async fn insert_name_store_join(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: InsertCentralNameStoreJoinInput,
    ) -> Result<SaveCentralNameStoreJoinResponse> {
        insert_name_store_join(ctx, &store_id, input)
    }

    /// Changes whether the store sees the name as a customer, a supplier, or both.
    pub async fn update_name_store_join(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UpdateCentralNameStoreJoinInput,
    ) -> Result<SaveCentralNameStoreJoinResponse> {
        update_name_store_join(ctx, &store_id, input)
    }

    /// The store no longer sees the name.
    pub async fn delete_name_store_join(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        id: String,
    ) -> Result<DeleteCentralNameStoreJoinResponse> {
        delete_name_store_join(ctx, &store_id, &id)
    }
}

#[cfg(test)]
mod tests;
