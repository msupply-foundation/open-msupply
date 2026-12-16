use actix_web::web::Data;
use async_graphql::Context;
use async_graphql::*;
use graphql_core::standard_graphql_error::{StandardGraphqlError, validate_auth};

use service::{
    UploadedFile,
    auth::{Resource, ResourceAccessRequest},
    service_provider::ServiceProvider,
    settings::Settings,
};
use util::format_error;

pub async fn install_uploaded_reports(ctx: &Context<'_>, file_id: String) -> Result<Vec<String>> {
    let user = validate_auth(
        ctx,
        &ResourceAccessRequest {
            resource: Resource::ConfigurePlugin,
            store_id: None,
            require_central_standalone: false,
        },
    )?;

    let service_provider = ctx.data_unchecked::<Data<ServiceProvider>>().clone();
    let settings = ctx.data_unchecked::<Data<Settings>>().clone();
    let upload = UploadedFile {
        file_id,
        user_id: user.user_id,
    };

    // Reads the upload from disk and writes the reports, so on the blocking pool rather than
    // this worker
    tokio::task::spawn_blocking(move || {
        let service_ctx = service_provider
            .basic_context()
            .map_err(|e| StandardGraphqlError::InternalError(format_error(&e)).extend())?;
        service_provider
            .report_service
            .install_uploaded_reports(&service_ctx, &settings, upload)
            .map_err(|e| StandardGraphqlError::InternalError(format_error(&e)).extend())
    })
    .await
    .map_err(StandardGraphqlError::from_join_error)?
}
