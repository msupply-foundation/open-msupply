use self::delete::{DeleteAssetError, delete_asset};
use self::delete_log_reason::{DeleteAssetLogReasonError, delete_log_reason};
use self::insert::{InsertAsset, InsertAssetError, insert_asset};
use self::insert_log::{InsertAssetLog, InsertAssetLogError, insert_asset_log};
use self::insert_log_reason::{
    InsertAssetLogReason, InsertAssetLogReasonError, insert_asset_log_reason,
};
use self::query::{get_asset, get_assets};
use self::query_asset_property::get_asset_properties;
use self::query_log::{get_asset_log, get_asset_logs};
use self::query_log_reason::{get_asset_log_reason, get_asset_log_reasons};
use self::update::{UpdateAsset, UpdateAssetError, update_asset};

use super::{ListError, ListResult};
use crate::{SingleRecordError, service_provider::ServiceContext};
use parse::AssetFromGs1Error;
use repository::asset_log_reason::{AssetLogReason, AssetLogReasonFilter, AssetLogReasonSort};
use repository::asset_property::AssetPropertyFilter;
use repository::asset_property_row::AssetPropertyRow;
use repository::assets::asset::{Asset, AssetFilter, AssetSort};
use repository::assets::asset_log::{AssetLog, AssetLogFilter, AssetLogSort};
use repository::{PaginationOption, StorageConnection};
use util::GS1DataElement;

pub mod delete;
pub mod delete_log_reason;
pub mod insert;
pub mod insert_asset_property;
pub mod insert_log;
pub mod insert_log_reason;
pub mod location;
pub mod parse;
pub mod query;
pub mod query_asset_property;
pub mod query_log;
pub mod query_log_reason;
pub mod update;
mod validate;

// The equipment store rule, shared with the routes and resolvers outside this module
pub use self::validate::{
    asset_store_scope, asset_store_scope_on, check_asset_store_is_allowed,
    check_asset_store_is_allowed_on,
};

pub trait AssetServiceTrait: Sync + Send {
    fn get_assets(
        &self,
        connection: &StorageConnection,
        store_id: &str,
        pagination: Option<PaginationOption>,
        filter: Option<AssetFilter>,
        sort: Option<AssetSort>,
    ) -> Result<ListResult<Asset>, ListError> {
        get_assets(connection, store_id, pagination, filter, sort)
    }

    fn get_asset(&self, ctx: &ServiceContext, id: String) -> Result<Asset, SingleRecordError> {
        get_asset(ctx, id)
    }

    fn insert_asset(
        &self,
        ctx: &ServiceContext,
        input: InsertAsset,
    ) -> Result<Asset, InsertAssetError> {
        insert_asset(ctx, input)
    }

    fn update_asset(
        &self,
        ctx: &ServiceContext,
        input: UpdateAsset,
    ) -> Result<Asset, UpdateAssetError> {
        update_asset(ctx, input)
    }

    fn delete_asset(&self, ctx: &ServiceContext, id: String) -> Result<String, DeleteAssetError> {
        delete_asset(ctx, id)
    }

    fn delete_log_reason(
        &self,
        ctx: &ServiceContext,
        reason_id: String,
    ) -> Result<String, DeleteAssetLogReasonError> {
        delete_log_reason(ctx, reason_id)
    }

    fn get_asset_logs(
        &self,
        connection: &StorageConnection,
        store_id: &str,
        pagination: Option<PaginationOption>,
        filter: Option<AssetLogFilter>,
        sort: Option<AssetLogSort>,
    ) -> Result<ListResult<AssetLog>, ListError> {
        get_asset_logs(connection, store_id, pagination, filter, sort)
    }

    fn get_asset_log(
        &self,
        ctx: &ServiceContext,
        id: String,
    ) -> Result<AssetLog, SingleRecordError> {
        get_asset_log(ctx, id)
    }

    fn insert_asset_log(
        &self,
        ctx: &ServiceContext,
        input: InsertAssetLog,
    ) -> Result<AssetLog, InsertAssetLogError> {
        insert_asset_log(ctx, input)
    }

    fn get_asset_log_reasons(
        &self,
        connection: &StorageConnection,
        pagination: Option<PaginationOption>,
        filter: Option<AssetLogReasonFilter>,
        sort: Option<AssetLogReasonSort>,
    ) -> Result<ListResult<AssetLogReason>, ListError> {
        get_asset_log_reasons(connection, pagination, filter, sort)
    }

    fn get_asset_log_reason(
        &self,
        ctx: &ServiceContext,
        id: String,
    ) -> Result<AssetLogReason, SingleRecordError> {
        get_asset_log_reason(ctx, id)
    }

    fn insert_asset_log_reason(
        &self,
        ctx: &ServiceContext,
        input: InsertAssetLogReason,
    ) -> Result<AssetLogReason, InsertAssetLogReasonError> {
        insert_asset_log_reason(ctx, input)
    }

    fn get_asset_properties(
        &self,
        connection: &StorageConnection,
        filter: Option<AssetPropertyFilter>,
    ) -> Result<ListResult<AssetPropertyRow>, ListError> {
        get_asset_properties(connection, filter)
    }

    fn asset_from_gs1_data(
        &self,
        ctx: &ServiceContext,
        gs1_data: Vec<GS1DataElement>,
    ) -> Result<Asset, AssetFromGs1Error> {
        parse::get_or_create_from_gs1_data(ctx, gs1_data)
    }
}

pub struct AssetService {}
impl AssetServiceTrait for AssetService {}

#[cfg(test)]
mod tests;
