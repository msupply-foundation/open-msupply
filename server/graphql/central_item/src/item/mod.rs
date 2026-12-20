mod mutations;
mod node;

use crate::validate;
use async_graphql::*;
use graphql_core::{
    ContextExt, pagination::PaginationInput, standard_graphql_error::StandardGraphqlError,
};
use graphql_types::types::ItemNodeType;
pub use mutations::*;
pub use node::*;
use repository::{ItemSort, ItemSortField};
use service::{
    auth::Resource,
    central_records::item::{self as service_item, ItemListFilter},
};

#[derive(InputObject, Default)]
pub struct CentralItemFilterInput {
    /// Part of the code or the name, in any letter case.
    pub code_or_name: Option<String>,
    pub r#type: Option<ItemNodeType>,
    /// Left out, inactive items are listed too.
    pub is_active: Option<bool>,
}

#[derive(Enum, Copy, Clone, PartialEq, Eq)]
#[graphql(rename_items = "camelCase")]
pub enum CentralItemSortFieldInput {
    Code,
    Name,
}

#[derive(InputObject)]
pub struct CentralItemSortInput {
    pub key: CentralItemSortFieldInput,
    pub desc: Option<bool>,
}

#[derive(SimpleObject)]
pub struct CentralItemConnector {
    /// How many items match the filter, on every page.
    pub total_count: u32,
    pub nodes: Vec<CentralItemNode>,
}

#[derive(Default, Clone)]
pub struct CentralItemQueries;

#[Object]
impl CentralItemQueries {
    /// A page of every item, inactive ones too, not narrowed to what a store sees. By code unless
    /// `sort` says otherwise.
    pub async fn items(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        page: Option<PaginationInput>,
        filter: Option<CentralItemFilterInput>,
        sort: Option<CentralItemSortInput>,
    ) -> Result<CentralItemConnector> {
        validate(ctx, Resource::QueryCentralRecords, &store_id)?;
        let service_context = ctx.service_provider().basic_context()?;

        let CentralItemFilterInput {
            code_or_name,
            r#type,
            is_active,
        } = filter.unwrap_or_default();
        let filter = ItemListFilter {
            code_or_name,
            r#type: r#type.map(Into::into),
            is_active,
        };
        let sort = sort.map(|CentralItemSortInput { key, desc }| ItemSort {
            key: match key {
                CentralItemSortFieldInput::Code => ItemSortField::Code,
                CentralItemSortFieldInput::Name => ItemSortField::Name,
            },
            desc,
        });
        let result = service_item::items(&service_context, page.map(Into::into), filter, sort)
            .map_err(StandardGraphqlError::from_list_error)?;
        Ok(CentralItemConnector {
            total_count: result.count,
            nodes: CentralItemNode::from_items(&service_context, result.rows)
                .map_err(StandardGraphqlError::from_repository_error)?,
        })
    }

    /// The item with `id`, active or not; `null` when there's none.
    pub async fn item(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        id: String,
    ) -> Result<Option<CentralItemNode>> {
        validate(ctx, Resource::QueryCentralRecords, &store_id)?;
        let service_context = ctx.service_provider().basic_context()?;
        item_node(&service_context, &id)
    }
}

/// The node for the item with `id`, as saved.
pub(crate) fn item_node(
    service_context: &service::service_provider::ServiceContext,
    id: &str,
) -> Result<Option<CentralItemNode>> {
    let item = service_item::item(service_context, id)
        .map_err(StandardGraphqlError::from_repository_error)?;
    Ok(
        CentralItemNode::from_items(service_context, item.into_iter().collect())
            .map_err(StandardGraphqlError::from_repository_error)?
            .pop(),
    )
}

#[derive(Default, Clone)]
pub struct CentralItemMutations;

#[Object]
impl CentralItemMutations {
    pub async fn insert_item(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: InsertCentralItemInput,
    ) -> Result<InsertCentralItemResponse> {
        insert_item(ctx, &store_id, input)
    }

    /// There's no delete: an item is made inactive.
    pub async fn update_item(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UpdateCentralItemInput,
    ) -> Result<UpdateCentralItemResponse> {
        update_item(ctx, &store_id, input)
    }
}

#[cfg(test)]
mod tests;
