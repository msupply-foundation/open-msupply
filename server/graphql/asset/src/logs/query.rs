use async_graphql::*;
use graphql_core::{
    ContextExt,
    pagination::PaginationInput,
    standard_graphql_error::{StandardGraphqlError, validate_auth},
};

use repository::{PaginationOption, assets::asset_log::AssetLogFilter};
use service::auth::{Resource, ResourceAccessRequest};

use crate::types::{AssetLogConnector, AssetLogFilterInput, AssetLogSortInput, AssetLogsResponse};

pub fn asset_logs(
    ctx: &Context<'_>,
    store_id: String,
    page: Option<PaginationInput>,
    filter: Option<AssetLogFilterInput>,
    sort: Option<Vec<AssetLogSortInput>>,
) -> Result<AssetLogsResponse> {
    let user = validate_auth(
        ctx,
        &ResourceAccessRequest {
            resource: Resource::QueryAsset,
            store_id: Some(store_id.clone()),
            require_central_standalone: false,
        },
    )?;

    let service_provider = ctx.service_provider();
    let service_context = service_provider.context(store_id.clone(), user.user_id)?;

    let assets = service_provider
        .asset_service
        .get_asset_logs(
            &service_context.connection,
            &store_id,
            page.map(PaginationOption::from),
            filter.map(AssetLogFilter::from),
            // Currently only one sort option is supported, use the first from the list.
            sort.and_then(|mut sort_list| sort_list.pop())
                .map(|sort| sort.to_domain()),
        )
        .map_err(StandardGraphqlError::from_list_error)?;

    Ok(AssetLogsResponse::Response(AssetLogConnector::from_domain(
        assets,
    )))
}
