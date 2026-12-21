//! Central records edited one at a time: see `service::central_records`. The pattern every
//! module follows is `graphql_central_item::unit`.
//!
//! `user` is the users of a standalone central server, the stores they can log in to and their
//! permissions there, together under `centralServer { user { ... } }`.

pub mod user;

use async_graphql::*;
use graphql_core::standard_graphql_error::validate_auth;
use service::auth::{Resource, ResourceAccessRequest, ValidatedUser};

/// Central records are only edited on a central server that owns them, from one of its stores.
pub fn validate(ctx: &Context<'_>, resource: Resource, store_id: &str) -> Result<ValidatedUser> {
    validate_auth(
        ctx,
        &ResourceAccessRequest {
            resource,
            store_id: Some(store_id.to_string()),
            require_central_standalone: true,
        },
    )
}
