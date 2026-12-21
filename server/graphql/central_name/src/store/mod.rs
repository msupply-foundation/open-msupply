mod insert;
mod queries;
mod update;

use async_graphql::*;
pub use insert::*;
pub use queries::*;
pub use update::*;

#[derive(Default, Clone)]
pub struct CentralStoreQueries;

#[Object]
impl CentralStoreQueries {
    /// Every store, disabled ones too, by code.
    pub async fn stores(
        &self,
        ctx: &Context<'_>,
        store_id: String,
    ) -> Result<CentralStoreConnector> {
        stores(ctx, &store_id)
    }

    pub async fn store(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        id: String,
    ) -> Result<Option<CentralStoreNode>> {
        store(ctx, &store_id, &id)
    }
}

#[derive(Default, Clone)]
pub struct CentralStoreMutations;

#[Object]
impl CentralStoreMutations {
    /// Adds the store and its name, which the store sees.
    pub async fn insert_store(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: InsertCentralStoreInput,
    ) -> Result<InsertCentralStoreResponse> {
        insert_store(ctx, &store_id, input)
    }

    /// A store is never deleted, as remote sites can't apply it: it's disabled.
    pub async fn update_store(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UpdateCentralStoreInput,
    ) -> Result<UpdateCentralStoreResponse> {
        update_store(ctx, &store_id, input)
    }
}

#[cfg(test)]
mod tests;
