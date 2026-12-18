use crate::validate;
use async_graphql::*;
use graphql_core::{ContextExt, standard_graphql_error::StandardGraphqlError};
use service::{
    auth::Resource,
    central_records::master_list::{self, CentralMasterList, MasterListsFilter},
};

pub struct CentralMasterListNode {
    pub master_list: CentralMasterList,
}

#[Object]
impl CentralMasterListNode {
    pub async fn id(&self) -> &str {
        &self.master_list.master_list.id
    }

    pub async fn name(&self) -> &str {
        &self.master_list.master_list.name
    }

    /// Blank for none.
    pub async fn code(&self) -> &str {
        &self.master_list.master_list.code
    }

    pub async fn description(&self) -> &str {
        &self.master_list.master_list.description
    }

    pub async fn is_active(&self) -> bool {
        self.master_list.master_list.is_active
    }

    /// Where an item's default price is read from. Only one list is.
    pub async fn is_default_price_list(&self) -> bool {
        self.master_list.master_list.is_default_price_list
    }

    pub async fn discount_percentage(&self) -> Option<f64> {
        self.master_list.master_list.discount_percentage
    }

    /// Whether the list is a program's. Its program fields aren't edited here.
    pub async fn is_program(&self) -> bool {
        self.master_list.is_program
    }

    /// How many items are on it.
    pub async fn line_count(&self) -> u32 {
        self.master_list.line_count
    }

    /// How many names it's given to.
    pub async fn name_count(&self) -> u32 {
        self.master_list.name_count
    }
}

#[derive(SimpleObject)]
pub struct CentralMasterListConnector {
    pub total_count: u32,
    pub nodes: Vec<CentralMasterListNode>,
}

#[derive(InputObject, Default)]
pub struct CentralMasterListFilterInput {
    /// Part of the name or code, in any letter case.
    pub text: Option<String>,
    pub is_active: Option<bool>,
}

pub fn master_lists(
    ctx: &Context<'_>,
    store_id: &str,
    filter: Option<CentralMasterListFilterInput>,
) -> Result<CentralMasterListConnector> {
    validate(ctx, Resource::QueryCentralRecords, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let CentralMasterListFilterInput { text, is_active } = filter.unwrap_or_default();
    let master_lists =
        master_list::master_lists(&service_context, MasterListsFilter { text, is_active })
            .map_err(StandardGraphqlError::from_repository_error)?;
    Ok(CentralMasterListConnector {
        total_count: master_lists.len() as u32,
        nodes: master_lists
            .into_iter()
            .map(|master_list| CentralMasterListNode { master_list })
            .collect(),
    })
}

pub fn master_list(
    ctx: &Context<'_>,
    store_id: &str,
    id: &str,
) -> Result<Option<CentralMasterListNode>> {
    validate(ctx, Resource::QueryCentralRecords, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    Ok(master_list::master_list(&service_context, id)
        .map_err(StandardGraphqlError::from_repository_error)?
        .map(|master_list| CentralMasterListNode { master_list }))
}
