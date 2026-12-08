use actix_web::{HttpRequest, error::InternalError, http::StatusCode};
use service::{
    auth::{
        AuthDeniedKind, AuthError, Resource, ResourceAccessRequest, ValidatedUser,
        ValidatedUserAuth, validate_auth,
    },
    auth_data::AuthData,
    service_provider::ServiceProvider,
};

/// The session token on a request to an HTTP endpoint outside the GraphQL pipeline. Reads
/// `Authorization: Bearer …` first (used by API integrations and the server CLI, which can't
/// know the `session_{suffix}` cookie name behind port mapping), then falls back to the HttpOnly
/// `session_{suffix}` cookie used by the web client — the same precedence as the GraphQL
/// pipeline's `auth_data_from_request`.
fn request_auth_token(request: &HttpRequest, auth_data: &AuthData) -> Option<String> {
    let cookie_name = format!("session_{}", auth_data.cookie_suffix);
    request
        .headers()
        .get("Authorization")
        .and_then(|header_value| header_value.to_str().ok())
        .and_then(|header| header.strip_prefix("Bearer ").map(|t| t.to_string()))
        .or_else(|| request.cookie(&cookie_name).map(|c| c.value().to_string()))
}

/// Validates that a request comes from a signed-in user (no permissions checked).
pub(crate) fn validate_cookie_auth(
    request: HttpRequest,
    auth_data: &AuthData,
) -> Result<ValidatedUserAuth, AuthError> {
    validate_auth(auth_data, &request_auth_token(&request, auth_data))
}

/// Validates that a request comes from a signed-in user with access to a resource that
/// isn't tied to a store.
pub(crate) fn validate_resource_access(
    request: &HttpRequest,
    service_provider: &ServiceProvider,
    auth_data: &AuthData,
    resource: Resource,
) -> Result<ValidatedUser, AuthError> {
    validate_access(request, service_provider, auth_data, resource, None)
}

/// Validates that a request comes from a signed-in user with access to a resource in a store.
pub(crate) fn validate_store_resource_access(
    request: &HttpRequest,
    service_provider: &ServiceProvider,
    auth_data: &AuthData,
    resource: Resource,
    store_id: &str,
) -> Result<ValidatedUser, AuthError> {
    validate_access(
        request,
        service_provider,
        auth_data,
        resource,
        Some(store_id.to_string()),
    )
}

fn validate_access(
    request: &HttpRequest,
    service_provider: &ServiceProvider,
    auth_data: &AuthData,
    resource: Resource,
    store_id: Option<String>,
) -> Result<ValidatedUser, AuthError> {
    let service_context = service_provider.basic_context()?;
    service_provider.validation_service.validate(
        &service_context,
        auth_data,
        &request_auth_token(request, auth_data),
        &None,
        &ResourceAccessRequest {
            resource,
            store_id,
            require_central_standalone: false,
        },
    )
}

/// Validates that a request comes from a signed-in Server Admin.
pub(crate) fn validate_server_admin(
    request: &HttpRequest,
    service_provider: &ServiceProvider,
    auth_data: &AuthData,
) -> Result<ValidatedUser, AuthError> {
    validate_resource_access(request, service_provider, auth_data, Resource::ServerAdmin)
}

/// The HTTP answer to a refused request on a route outside the GraphQL pipeline: 401 when
/// nobody is signed in, 403 with `denied_message` when the user may not do this, and 500
/// for anything else (a poisoned session store, a database error), which is the server's
/// fault rather than the caller's, so monitoring looks at the server.
pub(crate) fn auth_error_response(error: AuthError, denied_message: &str) -> actix_web::Error {
    match error {
        AuthError::Denied(AuthDeniedKind::NotAuthenticated(_)) => {
            InternalError::new("You need to be logged in", StatusCode::UNAUTHORIZED).into()
        }
        AuthError::Denied(_) => {
            InternalError::new(denied_message.to_string(), StatusCode::FORBIDDEN).into()
        }
        AuthError::InternalError(reason) => {
            log::error!("{reason}");
            InternalError::new(reason, StatusCode::INTERNAL_SERVER_ERROR).into()
        }
    }
}
