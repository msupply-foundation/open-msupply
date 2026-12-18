use crate::validate;
use async_graphql::*;
use graphql_core::{ContextExt, standard_graphql_error::StandardGraphqlError};
use graphql_types::types::ReasonOptionNodeType;
use repository::reason_option_row::ReasonOptionRow;
use service::{auth::Resource, central_records::reason_option};

pub struct CentralReasonOptionNode {
    pub reason_option: ReasonOptionRow,
}

#[Object]
impl CentralReasonOptionNode {
    pub async fn id(&self) -> &str {
        &self.reason_option.id
    }

    pub async fn r#type(&self) -> ReasonOptionNodeType {
        ReasonOptionNodeType::from(self.reason_option.r#type.clone())
    }

    pub async fn reason(&self) -> &str {
        &self.reason_option.reason
    }

    pub async fn is_active(&self) -> bool {
        self.reason_option.is_active
    }
}

#[derive(SimpleObject)]
pub struct CentralReasonOptionConnector {
    pub total_count: u32,
    pub nodes: Vec<CentralReasonOptionNode>,
}

pub fn reason_options(ctx: &Context<'_>, store_id: &str) -> Result<CentralReasonOptionConnector> {
    validate(ctx, Resource::QueryCentralRecords, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let reason_options = reason_option::reason_options(&service_context)
        .map_err(StandardGraphqlError::from_repository_error)?;
    Ok(CentralReasonOptionConnector {
        total_count: reason_options.len() as u32,
        nodes: reason_options
            .into_iter()
            .map(|reason_option| CentralReasonOptionNode { reason_option })
            .collect(),
    })
}
