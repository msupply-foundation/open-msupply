use super::{CentralUserConnector, CentralUserNode, permission_to_graphql};
use crate::validate;
use async_graphql::*;
use graphql_core::{
    ContextExt, pagination::PaginationInput, standard_graphql_error::StandardGraphqlError,
};
use graphql_types::types::UserPermission;
use repository::{UserAccountSort, UserAccountSortField};
use service::{
    auth::Resource,
    central_records::{
        user::{self, UserListFilter},
        user_permission,
    },
};

#[derive(InputObject, Default)]
pub struct CentralUserFilterInput {
    /// In the username, first name or last name, in any letter case.
    pub search: Option<String>,
    pub is_active: Option<bool>,
    /// Users who can log in to this store.
    pub store_id: Option<String>,
}

#[derive(Enum, Copy, Clone, PartialEq, Eq)]
#[graphql(rename_items = "camelCase")]
pub enum CentralUserSortFieldInput {
    Username,
    /// Last name, then first name, then username.
    Name,
}

#[derive(InputObject)]
pub struct CentralUserSortInput {
    pub key: CentralUserSortFieldInput,
    pub desc: Option<bool>,
}

pub fn users(
    ctx: &Context<'_>,
    store_id: &str,
    page: Option<PaginationInput>,
    filter: Option<CentralUserFilterInput>,
    sort: Option<CentralUserSortInput>,
) -> Result<CentralUserConnector> {
    validate(ctx, Resource::QueryCentralUsers, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let CentralUserFilterInput {
        search,
        is_active,
        store_id,
    } = filter.unwrap_or_default();
    let sort = sort.map(|CentralUserSortInput { key, desc }| UserAccountSort {
        key: match key {
            CentralUserSortFieldInput::Username => UserAccountSortField::Username,
            CentralUserSortFieldInput::Name => UserAccountSortField::Name,
        },
        desc,
    });
    let users = user::users(
        &service_context,
        page.map(Into::into),
        UserListFilter {
            search,
            is_active,
            store_id,
        },
        sort,
    )
    .map_err(StandardGraphqlError::from_list_error)?;
    Ok(CentralUserConnector {
        total_count: users.count,
        nodes: users
            .rows
            .into_iter()
            .map(|user| CentralUserNode { user })
            .collect(),
    })
}

pub fn user(ctx: &Context<'_>, store_id: &str, id: &str) -> Result<Option<CentralUserNode>> {
    validate(ctx, Resource::QueryCentralUsers, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let user =
        user::user(&service_context, id).map_err(StandardGraphqlError::from_repository_error)?;
    Ok(user.map(|user| CentralUserNode { user }))
}

pub fn permission_types(ctx: &Context<'_>, store_id: &str) -> Result<Vec<UserPermission>> {
    validate(ctx, Resource::QueryCentralUsers, store_id)?;
    Ok(user_permission::permission_types()
        .iter()
        .filter_map(permission_to_graphql)
        .collect())
}
