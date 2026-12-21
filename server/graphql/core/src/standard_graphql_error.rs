use crate::ContextExt;

use async_graphql::{Context, ErrorExtensions, Result};
use repository::RepositoryError;
use service::{
    ListError,
    auth::{AuthDeniedKind, AuthError, ResourceAccessRequest, ValidatedUser},
    sync::CentralServerConfig,
};
use thiserror::Error;
use util::format_error;

#[derive(Debug, Error, Clone)]
pub enum StandardGraphqlError {
    #[error("Internal error")]
    InternalError(String),

    #[error("Bad user input")]
    BadUserInput(String),

    #[error("Unauthenticated")]
    Unauthenticated(String),

    #[error("Forbidden")]
    Forbidden(String),

    // Signed in, but no store on this site, e.g. after their store access was removed.
    #[error("No site access")]
    NoSiteAccess(String),
}

impl ErrorExtensions for StandardGraphqlError {
    // lets define our base extensions
    fn extend(&self) -> async_graphql::Error {
        async_graphql::Error::new(format!("{self}")).extend_with(|_, e| match self {
            StandardGraphqlError::InternalError(details) => e.set("details", details.clone()),
            StandardGraphqlError::BadUserInput(details) => e.set("details", details.clone()),
            StandardGraphqlError::Unauthenticated(details) => e.set("details", details.clone()),
            StandardGraphqlError::Forbidden(details) => e.set("details", details.clone()),
            StandardGraphqlError::NoSiteAccess(details) => e.set("details", details.clone()),
        })
    }
}

impl From<RepositoryError> for StandardGraphqlError {
    fn from(err: RepositoryError) -> Self {
        StandardGraphqlError::InternalError(format!("{err:?}"))
    }
}

impl StandardGraphqlError {
    pub fn from_list_error(error: ListError) -> async_graphql::Error {
        let formatted_error = format!("{error:#?}");
        let graphql_error = match error {
            ListError::DatabaseError(error) => error.into(),
            ListError::LimitBelowMin(_) => StandardGraphqlError::BadUserInput(formatted_error),
            ListError::LimitAboveMax(_) => StandardGraphqlError::BadUserInput(formatted_error),
            ListError::PluginError(_) => StandardGraphqlError::InternalError(formatted_error),
        };
        graphql_error.extend()
    }

    pub fn from_repository_error(error: RepositoryError) -> async_graphql::Error {
        StandardGraphqlError::from(error).extend()
    }

    /// Maps a `spawn_blocking` join failure (e.g. the blocking task panicked) to an internal error.
    pub fn from_join_error(error: tokio::task::JoinError) -> async_graphql::Error {
        StandardGraphqlError::InternalError(format!("Blocking task error: {error}")).extend()
    }

    pub fn from_str_slice(str_slice: &str) -> async_graphql::Error {
        StandardGraphqlError::InternalError(str_slice.to_string()).extend()
    }

    pub fn from_error<E: std::error::Error>(error: &E) -> async_graphql::Error {
        StandardGraphqlError::InternalError(format_error(error)).extend()
    }

    pub fn from_debug<E: std::fmt::Debug>(error: E) -> async_graphql::Error {
        StandardGraphqlError::InternalError(format!("{error:#?}")).extend()
    }
}

/// Validates current user is authenticated and authorized
pub fn validate_auth(
    ctx: &Context<'_>,
    access_request: &ResourceAccessRequest,
) -> Result<ValidatedUser> {
    if access_request.require_central_standalone && !CentralServerConfig::is_standalone_central() {
        return Err(StandardGraphqlError::Forbidden(
            "Only available on standalone central servers".to_string(),
        )
        .extend());
    }

    let service_provider = ctx.service_provider();
    let service_ctx = service_provider.basic_context()?;

    let result = service_provider.validation_service.validate(
        &service_ctx,
        ctx.get_auth_data(),
        &ctx.get_auth_token(),
        &ctx.get_override_user_id(),
        access_request,
    );
    result.map_err(|err| auth_error_to_gql_err(err, access_request))
}

fn auth_error_to_gql_err(
    err: AuthError,
    access_request: &ResourceAccessRequest,
) -> async_graphql::Error {
    let graphql_error = match err {
        AuthError::Denied(kind) => match kind {
            AuthDeniedKind::NotAuthenticated(_) => {
                StandardGraphqlError::Unauthenticated(format!("{kind:?}"))
            }
            AuthDeniedKind::InsufficientPermission {
                msg,
                required_permissions,
            } => StandardGraphqlError::Forbidden(format!(
                "{}, Required permissions: {:?}, Store: {:?}",
                msg, required_permissions, access_request.store_id
            )),
            AuthDeniedKind::StoreNotActiveOnSite { store_id } => StandardGraphqlError::Forbidden(
                format!("Store is not active on this site, Store: {store_id}"),
            ),
        },
        AuthError::InternalError(err) => StandardGraphqlError::InternalError(err),
    };
    graphql_error.extend()
}

/// Whether the user may use the resource, without refusing the request when they can't: for
/// showing what a user can do, or holding back what only some users get. "No" covers both a
/// missing permission and a write to a store hosted on another site, since that write is refused
/// too, and so does a request that needs a standalone central server on any other site. A user
/// who isn't signed in is still refused.
pub fn has_access(ctx: &Context<'_>, access_request: &ResourceAccessRequest) -> Result<bool> {
    if access_request.require_central_standalone && !CentralServerConfig::is_standalone_central() {
        return Ok(false);
    }

    let service_provider = ctx.service_provider();
    let service_ctx = service_provider.basic_context()?;

    match service_provider.validation_service.validate(
        &service_ctx,
        ctx.get_auth_data(),
        &ctx.get_auth_token(),
        &ctx.get_override_user_id(),
        access_request,
    ) {
        Ok(_) => Ok(true),
        Err(AuthError::Denied(
            AuthDeniedKind::InsufficientPermission { .. }
            | AuthDeniedKind::StoreNotActiveOnSite { .. },
        )) => Ok(false),
        Err(err) => Err(auth_error_to_gql_err(err, access_request)),
    }
}

pub fn list_error_to_gql_err(err: ListError) -> async_graphql::Error {
    let gql_err = match err {
        ListError::DatabaseError(err) => err.into(),
        ListError::LimitBelowMin(_) => StandardGraphqlError::BadUserInput(format!("{err:?}")),
        ListError::LimitAboveMax(_) => StandardGraphqlError::BadUserInput(format!("{err:?}")),
        _ => StandardGraphqlError::InternalError(format!("{err:?}")),
    };
    gql_err.extend()
}
