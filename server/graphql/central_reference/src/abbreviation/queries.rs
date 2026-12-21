use crate::validate;
use async_graphql::*;
use graphql_core::{ContextExt, standard_graphql_error::StandardGraphqlError};
use repository::AbbreviationRow;
use service::{auth::Resource, central_records::abbreviation};

pub struct CentralAbbreviationNode {
    pub abbreviation: AbbreviationRow,
}

#[Object]
impl CentralAbbreviationNode {
    pub async fn id(&self) -> &str {
        &self.abbreviation.id
    }

    /// What's typed in directions, matched whatever its letter case.
    pub async fn text(&self) -> &str {
        &self.abbreviation.text
    }

    /// What it expands to.
    pub async fn expansion(&self) -> &str {
        &self.abbreviation.expansion
    }
}

#[derive(SimpleObject)]
pub struct CentralAbbreviationConnector {
    pub total_count: u32,
    pub nodes: Vec<CentralAbbreviationNode>,
}

pub fn abbreviations(ctx: &Context<'_>, store_id: &str) -> Result<CentralAbbreviationConnector> {
    validate(ctx, Resource::QueryCentralRecords, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let abbreviations = abbreviation::abbreviations(&service_context)
        .map_err(StandardGraphqlError::from_repository_error)?;
    Ok(CentralAbbreviationConnector {
        total_count: abbreviations.len() as u32,
        nodes: abbreviations
            .into_iter()
            .map(|abbreviation| CentralAbbreviationNode { abbreviation })
            .collect(),
    })
}
