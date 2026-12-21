//! Central records edited one at a time: see `service::central_records`. The pattern every
//! module follows is `graphql_central_item::unit`.
//!
//! Names and stores:
//! - `name`: customers, suppliers, manufacturers and donors (never patients or system names), and
//!   which stores see each;
//! - `store`: stores, each with its name row;
//! - `store_preference`: a store's legacy preferences.

/// An error a screen matches on `__typename`, with a fixed description.
macro_rules! central_error {
    ($name:ident, $description:expr) => {
        pub struct $name;
        #[async_graphql::Object]
        impl $name {
            pub async fn description(&self) -> &str {
                $description
            }
        }
    };
}

pub mod name;
pub mod store;
pub mod store_preference;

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
