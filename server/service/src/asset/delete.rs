use super::validate::asset_store_access;
use crate::{activity_log::activity_log_entry, service_provider::ServiceContext};
use repository::assets::asset_internal_location_row::AssetInternalLocationRowRepository;
use repository::{
    ActivityLogType, RepositoryError, StorageConnection, assets::asset_row::AssetRowRepository,
};

#[derive(PartialEq, Debug)]
pub enum DeleteAssetError {
    AssetDoesNotExist,
    DatabaseError(RepositoryError),
}
impl From<RepositoryError> for DeleteAssetError {
    fn from(error: RepositoryError) -> Self {
        DeleteAssetError::DatabaseError(error)
    }
}

pub fn delete_asset(ctx: &ServiceContext, asset_id: String) -> Result<String, DeleteAssetError> {
    ctx.connection
        .transaction_sync(|connection| {
            validate(connection, &ctx.store_id, &asset_id)?;

            activity_log_entry(
                ctx,
                ActivityLogType::AssetDeleted,
                Some(asset_id.clone()),
                None,
                None,
            )?;

            // This means that on soft deletion of asset, location assignments will be hard deleted.
            // If we bring assets back, they won't retain their location assignments.
            // This was done to make validation checks easier for assigning locations to assets
            let _deleted_location = AssetInternalLocationRowRepository::new(connection)
                .delete_all_for_asset_id(&asset_id);

            AssetRowRepository::new(connection)
                .mark_deleted(&asset_id)
                .map_err(DeleteAssetError::from)
        })
        .map_err(|error| error.to_inner_error())?;
    Ok(asset_id)
}

pub fn validate(
    connection: &StorageConnection,
    ctx_store_id: &str,
    asset_id: &str,
) -> Result<(), DeleteAssetError> {
    AssetRowRepository::new(connection)
        .find_one_by_id(asset_store_access(ctx_store_id), asset_id)?
        .ok_or(DeleteAssetError::AssetDoesNotExist)?;

    Ok(())
}
