mod insert;
mod queries;
mod update;

use async_graphql::*;
pub use insert::*;
pub use queries::*;
pub use update::*;

#[derive(Default, Clone)]
pub struct CentralVVMStatusQueries;

#[Object]
impl CentralVVMStatusQueries {
    /// Every VVM status, inactive ones too.
    pub async fn vvm_statuses(
        &self,
        ctx: &Context<'_>,
        store_id: String,
    ) -> Result<CentralVVMStatusConnector> {
        vvm_statuses(ctx, &store_id)
    }
}

#[derive(Default, Clone)]
pub struct CentralVVMStatusMutations;

#[Object]
impl CentralVVMStatusMutations {
    pub async fn insert_vvm_status(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: InsertCentralVVMStatusInput,
    ) -> Result<InsertCentralVVMStatusResponse> {
        insert_vvm_status(ctx, &store_id, input)
    }

    pub async fn update_vvm_status(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UpdateCentralVVMStatusInput,
    ) -> Result<UpdateCentralVVMStatusResponse> {
        update_vvm_status(ctx, &store_id, input)
    }
}

pub struct CentralVVMStatusDescriptionRequired;
#[Object]
impl CentralVVMStatusDescriptionRequired {
    pub async fn description(&self) -> &str {
        "A VVM status needs a description"
    }
}

pub struct CentralVVMStatusCodeRequired;
#[Object]
impl CentralVVMStatusCodeRequired {
    pub async fn description(&self) -> &str {
        "A VVM status needs a code"
    }
}

pub struct CentralVVMStatusReasonNotFound;
#[Object]
impl CentralVVMStatusReasonNotFound {
    pub async fn description(&self) -> &str {
        "The reason the VVM status links to doesn't exist"
    }
}

#[cfg(test)]
mod tests;
