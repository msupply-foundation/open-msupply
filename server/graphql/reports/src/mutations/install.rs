use async_graphql::Context;
use async_graphql::*;
use graphql_core::{
    ContextExt,
    standard_graphql_error::{StandardGraphqlError, validate_auth},
};

use service::{
    UploadedFile,
    auth::{Resource, ResourceAccessRequest},
};
use util::format_error;

pub fn install_uploaded_reports(ctx: &Context<'_>, file_id: String) -> Result<Vec<String>> {
    let user = validate_auth(
        ctx,
        &ResourceAccessRequest {
            resource: Resource::ConfigurePlugin,
            store_id: None,
            require_central_standalone: false,
        },
    )?;

    let service_provider = ctx.service_provider();
    let settings = ctx.get_settings();
    let service_ctx = service_provider
        .basic_context()
        .map_err(|e| StandardGraphqlError::InternalError(format_error(&e)).extend())?;

    service_provider
        .report_service
        .install_uploaded_reports(
            &service_ctx,
            settings,
            UploadedFile {
                file_id,
                user_id: user.user_id,
            },
        )
        .map_err(|e| StandardGraphqlError::InternalError(format_error(&e)).extend())
}
