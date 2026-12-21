//! Central records edited one at a time, for the Configure screens of a central server that
//! owns its central data: see `service::central_records`.
//!
//! `unit` is the pattern every module in the `graphql_central_*` crates follows:
//! - one namespace per kind of record under `centralServer` (`centralServer { unit { ... } }`);
//! - every field takes `storeId` first and checks it with `validate`;
//! - every type name starts with `Central`, so none clashes with a store's own view of the
//!   same record (`UnitNode`, `ItemNode`);
//! - a mutation returns a union of the saved node and an error wrapping an interface with
//!   `description`, one member per rule, which the screens match on `__typename`.

mod errors;
pub mod item;
pub mod item_category;
pub mod item_direction;
pub mod item_store_join;
pub mod item_warning;
pub mod unit;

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
