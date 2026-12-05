use std::vec;

use async_graphql::dataloader::DataLoader;
use async_graphql::*;
use chrono::{DateTime, Utc};
use graphql_core::generic_filters::{
    DatetimeFilterInput, EqualFilterStringInput, StringFilterInput,
};
use graphql_core::loader::AssetLogReasonLoader;
use graphql_core::loader::SyncFileReferenceLoader;
use graphql_core::loader::UserLoader;
use graphql_core::simple_generic_errors::NodeError;
use graphql_core::{ContextExt, map_filter};
use graphql_types::types::{SyncFileReferenceConnector, UserNode};

use repository::asset_log_reason::{
    AssetLogReason, AssetLogReasonFilter, AssetLogReasonSort, AssetLogReasonSortField,
};

use repository::assets::asset_log::{AssetLog, AssetLogFilter, AssetLogSort, AssetLogSortField};

use repository::EqualFilter;
use repository::{DatetimeFilter, StringFilter};
use service::ListResult;

use repository::asset_log_row::{AssetLogStatus, AssetLogType};
use serde::Serialize;

#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug, Serialize)]
#[graphql(remote = "repository::db_diesel::assets::asset_log_row
::AssetLogStatus")]
pub enum AssetLogStatusNodeType {
    NotInUse,
    Functioning,
    FunctioningButNeedsAttention,
    NotFunctioning,
    Decommissioned,
    Unserviceable,
    NotInstalled,
}

#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug, Serialize)]
#[graphql(remote = "repository::db_diesel::assets::asset_log_row
::AssetLogType")]
pub enum AssetLogTypeNodeType {
    StatusUpdate,
    TemperatureMapping,
}

#[derive(Enum, Copy, Clone, PartialEq, Eq)]
#[graphql(rename_items = "camelCase")]
#[graphql(remote = "repository::db_diesel::assets::asset_log
::AssetLogSortField")]
pub enum AssetLogSortFieldInput {
    Status,
    LogDatetime,
}

#[derive(InputObject)]
pub struct AssetLogSortInput {
    /// Sort query result by `key`
    key: AssetLogSortFieldInput,
    /// Sort query result is sorted descending or ascending (if not provided the default is
    /// ascending)
    desc: Option<bool>,
}

#[derive(InputObject, Clone)]
pub struct AssetLogFilterInput {
    pub id: Option<EqualFilterStringInput>,
    pub asset_id: Option<EqualFilterStringInput>,
    pub status: Option<EqualFilterStatusInput>,
    pub log_datetime: Option<DatetimeFilterInput>,
    pub user: Option<StringFilterInput>,
    pub reason_id: Option<EqualFilterStringInput>,
    pub r#type: Option<EqualFilterAssetLogTypeInput>,
}

impl From<AssetLogFilterInput> for AssetLogFilter {
    fn from(f: AssetLogFilterInput) -> Self {
        AssetLogFilter {
            id: f.id.map(EqualFilter::from),
            asset_id: f.asset_id.map(EqualFilter::from),
            status: f.status.map(|s| map_filter!(s, AssetLogStatus::from)),
            log_datetime: f.log_datetime.map(DatetimeFilter::from),
            user: f.user.map(StringFilter::from),
            reason_id: f.reason_id.map(EqualFilter::from),
            r#type: f.r#type.map(|s| map_filter!(s, AssetLogType::from)),
            // Set by the service from the store, never by the caller
            asset_in_store_or_unassigned: None,
        }
    }
}

#[derive(InputObject, Clone)]
pub struct EqualFilterStatusInput {
    pub equal_to: Option<AssetLogStatusNodeType>,
    pub equal_any: Option<Vec<AssetLogStatusNodeType>>,
    pub not_equal_to: Option<AssetLogStatusNodeType>,
    pub not_equal_all: Option<Vec<AssetLogStatusNodeType>>,
}

#[derive(InputObject, Clone)]
pub struct EqualFilterAssetLogTypeInput {
    pub equal_to: Option<AssetLogTypeNodeType>,
    pub equal_any: Option<Vec<AssetLogTypeNodeType>>,
    pub not_equal_to: Option<AssetLogTypeNodeType>,
    pub not_equal_all: Option<Vec<AssetLogTypeNodeType>>,
}

#[derive(PartialEq, Debug)]
pub struct AssetLogNode {
    pub asset_log: AssetLog,
}

#[derive(SimpleObject)]
pub struct AssetLogConnector {
    total_count: u32,
    nodes: Vec<AssetLogNode>,
}

#[Object]
impl AssetLogNode {
    pub async fn id(&self) -> &str {
        &self.row().id
    }

    pub async fn asset_id(&self) -> &str {
        &self.row().asset_id
    }

    pub async fn user(&self, ctx: &Context<'_>) -> Result<Option<UserNode>> {
        let user_id = &self.row().user_id;
        let loader = ctx.get_loader::<DataLoader<UserLoader>>();
        Ok(loader
            .load_one(user_id.clone())
            .await?
            .map(UserNode::from_domain))
    }

    pub async fn status(&self) -> Option<AssetLogStatusNodeType> {
        self.row().status.clone().map(AssetLogStatusNodeType::from)
    }

    pub async fn comment(&self) -> &Option<String> {
        &self.row().comment
    }

    pub async fn r#type(&self) -> AssetLogTypeNodeType {
        // Historical rows may store NULL — expose those as the default StatusUpdate.
        AssetLogTypeNodeType::from(self.row().r#type.clone().unwrap_or_default())
    }

    pub async fn reason(&self, ctx: &Context<'_>) -> Result<Option<AssetLogReasonNode>> {
        match &self.row().reason_id {
            Some(reason_id) => {
                let loader = ctx.get_loader::<DataLoader<AssetLogReasonLoader>>();
                Ok(loader
                    .load_one(reason_id.clone())
                    .await?
                    .map(AssetLogReasonNode::from_domain))
            }
            None => Ok(None),
        }
    }

    pub async fn log_datetime(&self) -> DateTime<Utc> {
        DateTime::<Utc>::from_naive_utc_and_offset(self.row().log_datetime, Utc)
    }

    pub async fn created_datetime(&self) -> DateTime<Utc> {
        DateTime::<Utc>::from_naive_utc_and_offset(self.row().created_datetime, Utc)
    }

    pub async fn documents(&self, ctx: &Context<'_>) -> Result<SyncFileReferenceConnector> {
        let asset_log_id = &self.row().id;
        let loader = ctx.get_loader::<DataLoader<SyncFileReferenceLoader>>();
        let result_option = loader.load_one(asset_log_id.to_string()).await?;

        let documents = SyncFileReferenceConnector::from_vec(result_option.unwrap_or(vec![]));

        Ok(documents)
    }
}

#[derive(Union)]
pub enum AssetLogsResponse {
    Response(AssetLogConnector),
}

#[derive(Union)]
pub enum AssetLogResponse {
    Error(NodeError),
    Response(AssetLogNode),
}

impl AssetLogNode {
    pub fn from_domain(asset_log: AssetLog) -> AssetLogNode {
        AssetLogNode { asset_log }
    }

    pub fn row(&self) -> &AssetLog {
        &self.asset_log
    }
}

impl AssetLogConnector {
    pub fn from_domain(assets: ListResult<AssetLog>) -> AssetLogConnector {
        AssetLogConnector {
            total_count: assets.count,
            nodes: assets
                .rows
                .into_iter()
                .map(AssetLogNode::from_domain)
                .collect(),
        }
    }
}

impl AssetLogSortInput {
    pub fn to_domain(&self) -> AssetLogSort {
        AssetLogSort {
            key: AssetLogSortField::from(self.key),
            desc: self.desc,
        }
    }
}

// asset log reason

#[derive(Enum, Copy, Clone, PartialEq, Eq)]
#[graphql(rename_items = "camelCase")]
pub enum AssetLogReasonSortFieldInput {
    Status,
}

#[derive(InputObject)]
pub struct AssetLogReasonSortInput {
    /// Sort query result by `key`
    key: AssetLogReasonSortFieldInput,
    /// Sort query result is sorted descending or ascending (if not provided the default is
    /// ascending)
    desc: Option<bool>,
}

#[derive(PartialEq, Debug)]
pub struct AssetLogReasonNode {
    pub asset_log_reason: AssetLogReason,
}

#[derive(SimpleObject)]
pub struct AssetLogReasonConnector {
    total_count: u32,
    nodes: Vec<AssetLogReasonNode>,
}

#[Object]
impl AssetLogReasonNode {
    pub async fn id(&self) -> &str {
        &self.row().id
    }

    pub async fn asset_log_status(&self) -> AssetLogStatusNodeType {
        let asset_log_status = &self.row().asset_log_status;
        AssetLogStatusNodeType::from(asset_log_status.clone())
    }

    pub async fn reason(&self) -> &str {
        &self.row().reason
    }

    pub async fn comments_required(&self) -> bool {
        self.row().comments_required
    }
}

#[derive(Union)]
pub enum AssetLogReasonsResponse {
    Response(AssetLogReasonConnector),
}

#[derive(Union)]
pub enum AssetLogReasonResponse {
    Error(NodeError),
    Response(AssetLogReasonNode),
}

#[derive(InputObject, Clone)]

pub struct AssetLogReasonFilterInput {
    pub id: Option<EqualFilterStringInput>,
    pub asset_log_status: Option<EqualFilterStatusInput>,
    pub reason: Option<StringFilterInput>,
}

impl From<AssetLogReasonFilterInput> for AssetLogReasonFilter {
    fn from(f: AssetLogReasonFilterInput) -> Self {
        AssetLogReasonFilter {
            id: f.id.map(EqualFilter::from),
            asset_log_status: f
                .asset_log_status
                .map(|s| map_filter!(s, AssetLogStatus::from)),
            reason: f.reason.map(StringFilter::from),
        }
    }
}

impl AssetLogReasonNode {
    pub fn from_domain(asset_log_reason: AssetLogReason) -> AssetLogReasonNode {
        AssetLogReasonNode { asset_log_reason }
    }

    pub fn row(&self) -> &AssetLogReason {
        &self.asset_log_reason
    }
}

impl AssetLogReasonConnector {
    pub fn from_domain(assets: ListResult<AssetLogReason>) -> AssetLogReasonConnector {
        AssetLogReasonConnector {
            total_count: assets.count,
            nodes: assets
                .rows
                .into_iter()
                .map(AssetLogReasonNode::from_domain)
                .collect(),
        }
    }
}

impl AssetLogReasonSortInput {
    pub fn to_domain(&self) -> AssetLogReasonSort {
        use AssetLogReasonSortField as to;
        use AssetLogReasonSortFieldInput as from;
        let key = match self.key {
            from::Status => to::AssetLogStatus,
        };

        AssetLogReasonSort {
            key,
            desc: self.desc,
        }
    }
}
