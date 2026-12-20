use crate::validate;
use async_graphql::*;
use graphql_core::{ContextExt, standard_graphql_error::StandardGraphqlError};
use repository::UnitRow;
use service::{
    auth::Resource,
    central_records::{item, unit},
};

pub struct CentralUnitNode {
    pub unit: UnitRow,
}

#[Object]
impl CentralUnitNode {
    pub async fn id(&self) -> &str {
        &self.unit.id
    }

    pub async fn name(&self) -> &str {
        &self.unit.name
    }

    pub async fn description(&self) -> &Option<String> {
        &self.unit.description
    }

    /// Where the unit sorts in lists, lowest first.
    pub async fn index(&self) -> i32 {
        self.unit.index
    }

    pub async fn is_active(&self) -> bool {
        self.unit.is_active
    }

    /// How many items, active or not, have the unit. One count per unit: units are few.
    pub async fn item_count(&self, ctx: &Context<'_>) -> Result<u32> {
        let service_context = ctx.service_provider().basic_context()?;
        item::item_count_for_unit(&service_context, &self.unit.id)
            .map_err(StandardGraphqlError::from_repository_error)
    }
}

#[derive(SimpleObject)]
pub struct CentralUnitConnector {
    pub total_count: u32,
    pub nodes: Vec<CentralUnitNode>,
}

pub fn units(ctx: &Context<'_>, store_id: &str) -> Result<CentralUnitConnector> {
    validate(ctx, Resource::QueryCentralRecords, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let units =
        unit::units(&service_context).map_err(StandardGraphqlError::from_repository_error)?;
    Ok(CentralUnitConnector {
        total_count: units.len() as u32,
        nodes: units
            .into_iter()
            .map(|unit| CentralUnitNode { unit })
            .collect(),
    })
}
