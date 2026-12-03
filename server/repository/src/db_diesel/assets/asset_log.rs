use super::super::user_row::user_account;
use super::asset_log_row::{AssetLogRow, asset_log};
use super::asset_row::asset;
use diesel::{
    dsl::{IntoBoxed, sql},
    prelude::*,
    sql_types::Text,
};

use crate::asset_log_row::{AssetLogStatus, AssetLogType, latest_asset_log};
use crate::{
    DBType, DatetimeFilter, EqualFilter, Pagination, Sort, StorageConnection, StringFilter,
    diesel_macros::{apply_date_filter, apply_equal_filter, apply_sort, apply_string_filter},
    repository_error::RepositoryError,
};

pub type AssetLog = AssetLogRow;

pub enum AssetLogSortField {
    Status,
    LogDatetime,
}

pub type AssetLogSort = Sort<AssetLogSortField>;

#[derive(Clone, Default)]
pub struct AssetLogFilter {
    pub id: Option<EqualFilter<String>>,
    pub asset_id: Option<EqualFilter<String>>,
    pub status: Option<EqualFilter<AssetLogStatus>>,
    pub log_datetime: Option<DatetimeFilter>,
    pub user: Option<StringFilter>,
    pub reason_id: Option<EqualFilter<String>>,
    pub r#type: Option<EqualFilter<AssetLogType>>,
    /// Only logs of assets held by this store or by no store
    pub asset_in_store_or_unassigned: Option<String>,
}

impl AssetLogFilter {
    pub fn new() -> AssetLogFilter {
        Self::default()
    }

    pub fn id(mut self, filter: EqualFilter<String>) -> Self {
        self.id = Some(filter);
        self
    }
    pub fn asset_id(mut self, filter: EqualFilter<String>) -> Self {
        self.asset_id = Some(filter);
        self
    }
    pub fn status(mut self, filter: EqualFilter<AssetLogStatus>) -> Self {
        self.status = Some(filter);
        self
    }
    pub fn log_datetime(mut self, filter: DatetimeFilter) -> Self {
        self.log_datetime = Some(filter);
        self
    }
    pub fn user(mut self, filter: StringFilter) -> Self {
        self.user = Some(filter);
        self
    }
    pub fn reason_id(mut self, filter: EqualFilter<String>) -> Self {
        self.reason_id = Some(filter);
        self
    }
    pub fn r#type(mut self, filter: EqualFilter<AssetLogType>) -> Self {
        self.r#type = Some(filter);
        self
    }
    pub fn asset_in_store_or_unassigned(mut self, store_id: &str) -> Self {
        self.asset_in_store_or_unassigned = Some(store_id.to_string());
        self
    }
}

pub struct AssetLogRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> AssetLogRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        AssetLogRepository { connection }
    }

    pub fn count(&self, filter: Option<AssetLogFilter>) -> Result<i64, RepositoryError> {
        let query = create_filtered_query(filter);
        Ok(query
            .count()
            .get_result(self.connection.lock().connection())?)
    }

    pub fn query_one(&self, filter: AssetLogFilter) -> Result<Option<AssetLog>, RepositoryError> {
        Ok(self.query_by_filter(filter)?.pop())
    }

    pub fn query_by_filter(
        &self,
        filter: AssetLogFilter,
    ) -> Result<Vec<AssetLog>, RepositoryError> {
        self.query(Pagination::all(), Some(filter), None)
    }

    pub fn query(
        &self,
        pagination: Pagination,
        filter: Option<AssetLogFilter>,
        sort: Option<AssetLogSort>,
    ) -> Result<Vec<AssetLog>, RepositoryError> {
        let mut query = create_filtered_query(filter);

        if let Some(sort) = sort {
            match sort.key {
                AssetLogSortField::LogDatetime => {
                    apply_sort!(query, sort, asset_log::log_datetime);
                }
                AssetLogSortField::Status => {
                    // By the status text, as SQLite does. Postgres would order
                    // its enum by declaration order, which reads as random.
                    apply_sort!(query, sort, sql::<Text>("CAST(asset_log.status AS TEXT)"));
                }
            }
        } else {
            query = query.order(asset_log::id.asc())
        }

        let final_query = query
            // Stable tiebreaker so paginated results don't shuffle or drop rows
            // when the primary sort column has ties.
            .then_order_by(asset_log::id.asc())
            .offset(pagination.offset as i64)
            .limit(pagination.limit as i64);

        let result = final_query.load::<AssetLog>(self.connection.lock().connection())?;

        Ok(result.into_iter().map(to_domain).collect())
    }

    pub fn query_latest(
        &self,
        filter: Option<AssetLogFilter>,
    ) -> Result<Vec<AssetLog>, RepositoryError> {
        let mut query = create_latest_filtered_query(filter);
        query = query.order(latest_asset_log::log_datetime.desc());

        // Debug diesel query
        // println!(
        //    "{}",
        //     diesel::debug_query::<DBType, _>(&final_query).to_string()
        // );

        let result = query.load::<AssetLog>(self.connection.lock().connection())?;

        Ok(result.into_iter().map(to_domain).collect())
    }
}

fn to_domain(asset_log_row: AssetLogRow) -> AssetLog {
    asset_log_row
}

type BoxedAssetLogQuery = IntoBoxed<'static, asset_log::table, DBType>;

fn create_filtered_query(filter: Option<AssetLogFilter>) -> BoxedAssetLogQuery {
    let mut query = asset_log::table.into_boxed();

    if let Some(f) = filter {
        let AssetLogFilter {
            id,
            asset_id,
            status,
            log_datetime,
            user,
            reason_id,
            r#type,
            asset_in_store_or_unassigned,
        } = f;

        apply_equal_filter!(query, id, asset_log::id);
        apply_equal_filter!(query, status, asset_log::status);
        apply_date_filter!(query, log_datetime, asset_log::log_datetime);

        apply_equal_filter!(query, asset_id, asset_log::asset_id);
        apply_equal_filter!(query, reason_id, asset_log::reason_id);
        apply_equal_filter!(query, r#type, asset_log::type_);

        if let Some(user) = user {
            let mut sub_query = user_account::table.select(user_account::id).into_boxed();
            apply_string_filter!(sub_query, Some(user), user_account::username);
            query = query.filter(asset_log::user_id.eq_any(sub_query));
        }

        if let Some(store_id) = asset_in_store_or_unassigned {
            let asset_ids = asset::table
                .select(asset::id)
                .filter(asset::store_id.eq(store_id).or(asset::store_id.is_null()));
            query = query.filter(asset_log::asset_id.eq_any(asset_ids));
        }
    }
    query
}

type BoxedLatestAssetLogQuery = IntoBoxed<'static, latest_asset_log::table, DBType>;

fn create_latest_filtered_query(filter: Option<AssetLogFilter>) -> BoxedLatestAssetLogQuery {
    let mut query = latest_asset_log::table.into_boxed();

    if let Some(f) = filter {
        let AssetLogFilter { id, .. } = f;
        apply_equal_filter!(query, id, latest_asset_log::id);
    }
    query
}

impl AssetLogStatus {
    pub fn equal_to(&self) -> EqualFilter<Self> {
        EqualFilter {
            equal_to: Some(self.clone()),
            ..Default::default()
        }
    }
}

impl AssetLogType {
    pub fn equal_to(&self) -> EqualFilter<Self> {
        EqualFilter {
            equal_to: Some(self.clone()),
            ..Default::default()
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::{
        EqualFilter, Pagination, Sort,
        assets::asset_log::{AssetLogFilter, AssetLogRepository},
        mock::{MockDataInserts, mock_asset_log_c, mock_asset_logs},
        test_db,
    };

    use super::{AssetLogSort, AssetLogSortField};

    #[actix_rt::test]
    async fn test_asset_log_query_repository() {
        let (_, storage_connection, _, _) = test_db::setup_all(
            "test_asset_log_sort_query_repository",
            MockDataInserts::none().assets().asset_logs(),
        )
        .await;
        let asset_log_repository = AssetLogRepository::new(&storage_connection);

        // test query by one

        let asset_log_id = "log_a".to_string();
        let log = asset_log_repository
            .query_one(AssetLogFilter::new().id(EqualFilter::equal_to(asset_log_id.to_string())))
            .unwrap()
            .unwrap();

        assert_eq!(log.id, asset_log_id);

        // test query multiple
        let logs = asset_log_repository
            .query(Pagination::new(), None, None)
            .unwrap();

        assert_eq!(logs.len(), mock_asset_logs().len());

        // test query multiple with sort
        let logs_sorted_by_datetime = asset_log_repository
            .query(
                Pagination::new(),
                None,
                Some(AssetLogSort {
                    key: AssetLogSortField::LogDatetime,
                    desc: None,
                }),
            )
            .unwrap();

        assert_eq!(logs_sorted_by_datetime[0], mock_asset_log_c());
    }

    // Every sort key, both directions. Postgres rejects a collation on a
    // non-text column (enum, timestamp) when planning, so this needs no rows.
    #[actix_rt::test]
    async fn test_asset_log_sort() {
        let (_, connection, _, _) =
            test_db::setup_all("test_asset_log_sort", MockDataInserts::none()).await;
        let repo = AssetLogRepository::new(&connection);

        for desc in [false, true] {
            for key in [AssetLogSortField::Status, AssetLogSortField::LogDatetime] {
                let sort = Sort {
                    key,
                    desc: Some(desc),
                };
                repo.query(Pagination::all(), None, Some(sort)).unwrap();
            }
        }
    }
}
