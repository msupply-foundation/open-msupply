mod insert;
mod queries;
mod update;

use async_graphql::*;
pub use insert::*;
pub use queries::*;
pub use update::*;

#[derive(Default, Clone)]
pub struct CentralUnitQueries;

#[Object]
impl CentralUnitQueries {
    /// Every unit, inactive ones too.
    pub async fn units(&self, ctx: &Context<'_>, store_id: String) -> Result<CentralUnitConnector> {
        units(ctx, &store_id)
    }
}

#[derive(Default, Clone)]
pub struct CentralUnitMutations;

#[Object]
impl CentralUnitMutations {
    pub async fn insert_unit(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: InsertCentralUnitInput,
    ) -> Result<InsertCentralUnitResponse> {
        insert_unit(ctx, &store_id, input)
    }

    pub async fn update_unit(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UpdateCentralUnitInput,
    ) -> Result<UpdateCentralUnitResponse> {
        update_unit(ctx, &store_id, input)
    }
}

#[cfg(test)]
mod tests;
