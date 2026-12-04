use repository::assets::asset_log::{AssetLog, AssetLogFilter, AssetLogRepository, AssetLogSort};
use repository::{EqualFilter, PaginationOption, StorageConnection};

use super::validate::asset_store_scope;
use crate::{
    ListError, ListResult, SingleRecordError, get_pagination_or_default, i64_to_u32,
    service_provider::ServiceContext,
};

/// Lists the logs of the equipment a user working in `store_id` can see: see
/// [`super::query::get_assets`].
pub fn get_asset_logs(
    connection: &StorageConnection,
    store_id: &str,
    pagination: Option<PaginationOption>,
    filter: Option<AssetLogFilter>,
    sort: Option<AssetLogSort>,
) -> Result<ListResult<AssetLog>, ListError> {
    let pagination = get_pagination_or_default(pagination)?;
    let filter = match asset_store_scope(store_id) {
        Some(store_id) => Some(
            filter
                .unwrap_or_default()
                .asset_in_store_or_unassigned(store_id),
        ),
        None => filter,
    };
    let repository = AssetLogRepository::new(connection);

    Ok(ListResult {
        rows: repository.query(pagination, filter.clone(), sort)?,
        count: i64_to_u32(repository.count(filter)?),
    })
}

pub fn get_asset_log(ctx: &ServiceContext, id: String) -> Result<AssetLog, SingleRecordError> {
    let repository = AssetLogRepository::new(&ctx.connection);

    let mut result = repository
        .query_by_filter(AssetLogFilter::new().id(EqualFilter::equal_to(id.to_string())))?;

    if let Some(record) = result.pop() {
        Ok(record)
    } else {
        Err(SingleRecordError::NotFound(id))
    }
}
