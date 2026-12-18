mod node;
mod permissions;
mod queries;
mod store_access;
mod users;

use async_graphql::*;
use graphql_core::pagination::PaginationInput;
use graphql_types::types::UserPermission;
pub use node::*;
pub use permissions::*;
pub use queries::*;
pub use store_access::*;
pub use users::*;

#[derive(Default, Clone)]
pub struct CentralUserQueries;

#[Object]
impl CentralUserQueries {
    /// Users, inactive ones too: not deleted users, nor the users the server records its own
    /// work as. By username unless `sort` says otherwise.
    pub async fn users(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        page: Option<PaginationInput>,
        filter: Option<CentralUserFilterInput>,
        sort: Option<CentralUserSortInput>,
    ) -> Result<CentralUserConnector> {
        users(ctx, &store_id, page, filter, sort)
    }

    /// `null` for a user never saved, or deleted.
    pub async fn user(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        id: String,
    ) -> Result<Option<CentralUserNode>> {
        user(ctx, &store_id, &id)
    }

    /// Every permission `setUserStorePermissions` can give.
    pub async fn permission_types(
        &self,
        ctx: &Context<'_>,
        store_id: String,
    ) -> Result<Vec<UserPermission>> {
        permission_types(ctx, &store_id)
    }
}

#[derive(Default, Clone)]
pub struct CentralUserMutations;

#[Object]
impl CentralUserMutations {
    pub async fn insert_user(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: InsertCentralUserInput,
    ) -> Result<SaveCentralUserResponse> {
        insert_user(ctx, &store_id, input).await
    }

    pub async fn update_user(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UpdateCentralUserInput,
    ) -> Result<SaveCentralUserResponse> {
        update_user(ctx, &store_id, input).await
    }

    /// Ends the user's open sessions, but the caller's own when they set their own password.
    pub async fn set_user_password(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: SetCentralUserPasswordInput,
    ) -> Result<SaveCentralUserResponse> {
        set_user_password(ctx, &store_id, input).await
    }

    /// Marks the user deleted: they stay on what refers to them, but can't log in and are no
    /// longer listed. Making them inactive is the usual way to remove a user.
    pub async fn delete_user(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: DeleteCentralUserInput,
    ) -> Result<DeleteCentralUserResponse> {
        delete_user(ctx, &store_id, input).await
    }

    /// Lets the user log in to the store.
    pub async fn grant_user_store_access(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: GrantCentralUserStoreAccessInput,
    ) -> Result<CentralUserStoreAccessResponse> {
        grant_user_store_access(ctx, &store_id, input)
    }

    /// Takes the store away. The user's other permissions there are kept.
    pub async fn revoke_user_store_access(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: CentralUserStoreInput,
    ) -> Result<CentralUserStoreAccessResponse> {
        revoke_user_store_access(ctx, &store_id, input)
    }

    /// Makes the store the user's default, and their others not.
    pub async fn set_user_default_store(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: CentralUserStoreInput,
    ) -> Result<CentralUserStoreAccessResponse> {
        set_user_default_store(ctx, &store_id, input)
    }

    /// Replaces the user's permissions in the store with the ones given.
    pub async fn set_user_store_permissions(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: SetCentralUserStorePermissionsInput,
    ) -> Result<SetCentralUserStorePermissionsResponse> {
        set_user_store_permissions(ctx, &store_id, input)
    }
}

#[cfg(test)]
mod tests;
