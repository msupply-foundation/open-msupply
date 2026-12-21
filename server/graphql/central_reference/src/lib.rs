//! Central records edited one at a time: see `service::central_records`. The pattern every
//! module follows is `graphql_central_item::unit`.
//!
//! The reference lists: currencies, location types, reasons, VVM statuses, abbreviations and
//! diagnoses. Each is one namespace under `centralServer`.

pub mod abbreviation;
pub mod currency;
pub mod diagnosis;
pub mod location_type;
pub mod reason_option;
pub mod vvm_status;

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
