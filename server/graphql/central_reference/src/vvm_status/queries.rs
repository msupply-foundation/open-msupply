use crate::validate;
use async_graphql::*;
use graphql_core::{ContextExt, standard_graphql_error::StandardGraphqlError};
use repository::vvm_status::vvm_status_row::VVMStatusRow;
use service::{auth::Resource, central_records::vvm_status};

pub struct CentralVVMStatusNode {
    pub vvm_status: VVMStatusRow,
}

#[Object]
impl CentralVVMStatusNode {
    pub async fn id(&self) -> &str {
        &self.vvm_status.id
    }

    pub async fn description(&self) -> &str {
        &self.vvm_status.description
    }

    pub async fn code(&self) -> &str {
        &self.vvm_status.code
    }

    /// The order stock is picked in, lowest first (legacy mSupply's `level`).
    pub async fn priority(&self) -> i32 {
        self.vvm_status.priority
    }

    /// Stock with this status can't be used.
    pub async fn unusable(&self) -> bool {
        self.vvm_status.unusable
    }

    /// The reason recorded when stock reaches this status.
    pub async fn reason_id(&self) -> Option<&str> {
        self.vvm_status.reason_id.as_deref()
    }

    pub async fn is_active(&self) -> bool {
        self.vvm_status.is_active
    }
}

#[derive(SimpleObject)]
pub struct CentralVVMStatusConnector {
    pub total_count: u32,
    pub nodes: Vec<CentralVVMStatusNode>,
}

pub fn vvm_statuses(ctx: &Context<'_>, store_id: &str) -> Result<CentralVVMStatusConnector> {
    validate(ctx, Resource::QueryCentralRecords, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let vvm_statuses = vvm_status::vvm_statuses(&service_context)
        .map_err(StandardGraphqlError::from_repository_error)?;
    Ok(CentralVVMStatusConnector {
        total_count: vvm_statuses.len() as u32,
        nodes: vvm_statuses
            .into_iter()
            .map(|vvm_status| CentralVVMStatusNode { vvm_status })
            .collect(),
    })
}
