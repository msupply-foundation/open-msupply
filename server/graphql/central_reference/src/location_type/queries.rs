use crate::validate;
use async_graphql::*;
use graphql_core::{ContextExt, standard_graphql_error::StandardGraphqlError};
use repository::LocationTypeRow;
use service::{auth::Resource, central_records::location_type};

pub struct CentralLocationTypeNode {
    pub location_type: LocationTypeRow,
}

#[Object]
impl CentralLocationTypeNode {
    pub async fn id(&self) -> &str {
        &self.location_type.id
    }

    pub async fn code(&self) -> &str {
        &self.location_type.code
    }

    pub async fn name(&self) -> &str {
        &self.location_type.name
    }

    /// In degrees Celsius.
    pub async fn min_temperature(&self) -> f64 {
        self.location_type.min_temperature
    }

    /// In degrees Celsius.
    pub async fn max_temperature(&self) -> f64 {
        self.location_type.max_temperature
    }
}

#[derive(SimpleObject)]
pub struct CentralLocationTypeConnector {
    pub total_count: u32,
    pub nodes: Vec<CentralLocationTypeNode>,
}

pub fn location_types(ctx: &Context<'_>, store_id: &str) -> Result<CentralLocationTypeConnector> {
    validate(ctx, Resource::QueryCentralRecords, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let location_types = location_type::location_types(&service_context)
        .map_err(StandardGraphqlError::from_repository_error)?;
    Ok(CentralLocationTypeConnector {
        total_count: location_types.len() as u32,
        nodes: location_types
            .into_iter()
            .map(|location_type| CentralLocationTypeNode { location_type })
            .collect(),
    })
}
