pub mod delete;
pub mod duplicate;
pub mod finalise;
pub mod insert;
pub mod remove_document_version;
pub mod update;

use async_graphql::*;
use graphql_core::{ContextExt, standard_graphql_error::validate_auth};
use service::{
    auth::{Resource, ResourceAccessRequest},
    service_provider::ServiceContext,
};

/// Checks the user can create and edit tenders in the store, and returns a context for the
/// change.
pub(crate) fn mutate_tender_context(ctx: &Context<'_>, store_id: &str) -> Result<ServiceContext> {
    let user = validate_auth(
        ctx,
        &ResourceAccessRequest {
            resource: Resource::MutateTender,
            store_id: Some(store_id.to_string()),
            require_central_standalone: false,
        },
    )?;
    Ok(ctx
        .service_provider()
        .context(store_id.to_string(), user.user_id)?)
}

/// One tender's result in a batch, each tender done on its own.
#[derive(SimpleObject)]
#[graphql(concrete(name = "DeleteTenderResponseWithId", params(delete::DeleteResponse)))]
#[graphql(concrete(
    name = "DuplicateTenderResponseWithId",
    params(duplicate::DuplicateResponse)
))]
pub struct MutationWithId<T: OutputType> {
    pub id: String,
    pub response: T,
}
