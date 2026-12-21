mod insert;
mod queries;
mod update;

use async_graphql::*;
pub use insert::*;
pub use queries::*;
pub use update::*;

#[derive(Default, Clone)]
pub struct CentralReasonOptionQueries;

#[Object]
impl CentralReasonOptionQueries {
    /// Every reason, inactive ones too.
    pub async fn reason_options(
        &self,
        ctx: &Context<'_>,
        store_id: String,
    ) -> Result<CentralReasonOptionConnector> {
        reason_options(ctx, &store_id)
    }
}

#[derive(Default, Clone)]
pub struct CentralReasonOptionMutations;

#[Object]
impl CentralReasonOptionMutations {
    pub async fn insert_reason_option(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: InsertCentralReasonOptionInput,
    ) -> Result<InsertCentralReasonOptionResponse> {
        insert_reason_option(ctx, &store_id, input)
    }

    pub async fn update_reason_option(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UpdateCentralReasonOptionInput,
    ) -> Result<UpdateCentralReasonOptionResponse> {
        update_reason_option(ctx, &store_id, input)
    }
}

pub struct CentralReasonOptionReasonRequired;
#[Object]
impl CentralReasonOptionReasonRequired {
    pub async fn description(&self) -> &str {
        "A reason needs its text"
    }
}

#[cfg(test)]
mod tests;
