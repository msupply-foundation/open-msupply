use async_graphql::*;
use graphql_core::{
    ContextExt,
    standard_graphql_error::{StandardGraphqlError, validate_auth},
};

use graphql_types::types::UserNode;
use service::auth::{Resource, ResourceAccessRequest};
use service::user_account::UserAccountService;

#[derive(Union)]
pub enum UserResponse {
    Response(UserNode),
}

pub fn me(ctx: &Context<'_>) -> Result<UserResponse> {
    let user = validate_auth(
        ctx,
        &ResourceAccessRequest {
            resource: Resource::RouteMe,
            store_id: None,
            require_central_standalone: false,
        },
    )?;

    Ok(UserResponse::Response(user_on_this_site(
        ctx,
        &user.user_id,
    )?))
}

/// The user's details, or `No site access` when they have no store on this site (their access
/// was removed). The login response's `user` field answers the same way.
pub fn user_on_this_site(ctx: &Context<'_>, user_id: &str) -> Result<UserNode> {
    let service_provider = ctx.service_provider();
    let service_ctx = service_provider.context("".to_string(), user_id.to_string())?;
    let user_service = UserAccountService::new(&service_ctx.connection);
    match user_service.find_user_active_on_this_site(user_id) {
        Ok(Some(user)) => Ok(UserNode::from_domain(user)),
        Ok(None) => Err(StandardGraphqlError::NoSiteAccess(
            "User has no store on this site".to_string(),
        )
        .extend()),
        Err(err) => Err(err.into()),
    }
}
