use repository::assets::asset::{Asset, AssetFilter, AssetRepository, AssetSort};
use repository::{EqualFilter, PaginationOption, StorageConnection};

use super::validate::asset_store_scope;
use crate::{
    ListError, ListResult, SingleRecordError, get_pagination_or_default, i64_to_u32,
    service_provider::ServiceContext,
};

/// Lists the equipment a user working in `store_id` can see: the store's own and
/// equipment with no store. A central server manages equipment for every store, so
/// there the list covers every store's (the same rule as changing or deleting it).
pub fn get_assets(
    connection: &StorageConnection,
    store_id: &str,
    pagination: Option<PaginationOption>,
    filter: Option<AssetFilter>,
    sort: Option<AssetSort>,
) -> Result<ListResult<Asset>, ListError> {
    let pagination = get_pagination_or_default(pagination)?;
    let filter = match asset_store_scope(store_id) {
        Some(store_id) => Some(filter.unwrap_or_default().in_store_or_unassigned(store_id)),
        None => filter,
    };
    let repository = AssetRepository::new(connection);

    Ok(ListResult {
        rows: repository.query(pagination, filter.clone(), sort)?,
        count: i64_to_u32(repository.count(filter)?),
    })
}

pub fn get_asset(ctx: &ServiceContext, id: String) -> Result<Asset, SingleRecordError> {
    let repository = AssetRepository::new(&ctx.connection);

    let mut result =
        repository.query_by_filter(AssetFilter::new().id(EqualFilter::equal_to(id.to_string())))?;

    if let Some(record) = result.pop() {
        Ok(record)
    } else {
        Err(SingleRecordError::NotFound(id))
    }
}
