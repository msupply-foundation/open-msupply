mod delete;
mod insert;
mod queries;
mod update;

use async_graphql::*;
pub use delete::*;
pub use insert::*;
pub use queries::*;
pub use update::*;

#[derive(Default, Clone)]
pub struct CentralLocationTypeQueries;

#[Object]
impl CentralLocationTypeQueries {
    /// Every location type.
    pub async fn location_types(
        &self,
        ctx: &Context<'_>,
        store_id: String,
    ) -> Result<CentralLocationTypeConnector> {
        location_types(ctx, &store_id)
    }
}

#[derive(Default, Clone)]
pub struct CentralLocationTypeMutations;

#[Object]
impl CentralLocationTypeMutations {
    pub async fn insert_location_type(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: InsertCentralLocationTypeInput,
    ) -> Result<InsertCentralLocationTypeResponse> {
        insert_location_type(ctx, &store_id, input)
    }

    pub async fn update_location_type(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UpdateCentralLocationTypeInput,
    ) -> Result<UpdateCentralLocationTypeResponse> {
        update_location_type(ctx, &store_id, input)
    }

    /// Refused while a location, item, item variant or requisition line refers to it.
    pub async fn delete_location_type(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        id: String,
    ) -> Result<DeleteCentralLocationTypeResponse> {
        delete_location_type(ctx, &store_id, &id)
    }
}

pub struct CentralLocationTypeCodeRequired;
#[Object]
impl CentralLocationTypeCodeRequired {
    pub async fn description(&self) -> &str {
        "A location type needs a code"
    }
}

pub struct CentralLocationTypeNameRequired;
#[Object]
impl CentralLocationTypeNameRequired {
    pub async fn description(&self) -> &str {
        "A location type needs a name"
    }
}

pub struct CentralLocationTypeMaxBelowMin;
#[Object]
impl CentralLocationTypeMaxBelowMin {
    pub async fn description(&self) -> &str {
        "The maximum temperature can't be below the minimum"
    }
}

#[cfg(test)]
mod tests;
