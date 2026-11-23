use super::{ActivityLogRow, DBType, StorageConnection, activity_log_row::activity_log};
use diesel::prelude::*;

use crate::{
    ActivityLogType,
    diesel_macros::{apply_equal_filter, apply_sort, apply_sort_no_case},
    repository_error::RepositoryError,
};

use crate::{EqualFilter, Pagination, Sort};

#[derive(PartialEq, Debug, Clone)]
pub struct ActivityLog {
    pub activity_log_row: ActivityLogRow,
}

#[derive(Clone, PartialEq, Debug, Default)]
pub struct ActivityLogFilter {
    pub id: Option<EqualFilter<String>>,
    pub r#type: Option<EqualFilter<ActivityLogType>>,
    pub user_id: Option<EqualFilter<String>>,
    pub store_id: Option<EqualFilter<String>>,
    pub record_id: Option<EqualFilter<String>>,
    /// The entries a store may see, set with [`ActivityLogFilter::visible_to_store`]. It is
    /// applied on top of `store_id`, so a `store_id` filter can only narrow it.
    pub visible_to_store: Option<EqualFilter<String>>,
}

#[derive(PartialEq, Debug)]
pub enum ActivityLogSortField {
    Id,
    ActivityLogType,
    UserId,
    RecordId,
}

pub type ActivityLogSort = Sort<ActivityLogSortField>;

pub struct ActivityLogRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> ActivityLogRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        ActivityLogRepository { connection }
    }

    pub fn count(&self, filter: Option<ActivityLogFilter>) -> Result<i64, RepositoryError> {
        let query = create_filtered_query(filter);
        Ok(query
            .count()
            .get_result(self.connection.lock().connection())?)
    }

    pub fn query_by_filter(
        &self,
        filter: ActivityLogFilter,
    ) -> Result<Vec<ActivityLog>, RepositoryError> {
        self.query(Pagination::new(), Some(filter), None)
    }

    pub fn query(
        &self,
        pagination: Pagination,
        filter: Option<ActivityLogFilter>,
        sort: Option<ActivityLogSort>,
    ) -> Result<Vec<ActivityLog>, RepositoryError> {
        let mut query = create_filtered_query(filter);
        if let Some(sort) = sort {
            match sort.key {
                ActivityLogSortField::Id => {
                    apply_sort_no_case!(query, sort, activity_log::id)
                }
                ActivityLogSortField::ActivityLogType => {
                    apply_sort!(query, sort, activity_log::type_)
                }
                ActivityLogSortField::UserId => {
                    apply_sort_no_case!(query, sort, activity_log::user_id)
                }
                ActivityLogSortField::RecordId => {
                    apply_sort_no_case!(query, sort, activity_log::record_id)
                }
            }
        } else {
            query = query.order(activity_log::datetime.asc())
        }

        let result = query
            // Stable tiebreaker so paginated results don't shuffle or drop rows
            // when the primary sort column has ties.
            .then_order_by(activity_log::id.asc())
            .offset(pagination.offset as i64)
            .limit(pagination.limit as i64)
            .load::<ActivityLogRow>(self.connection.lock().connection())?;

        Ok(result.into_iter().map(to_domain).collect())
    }
}

type BoxedLogQuery = activity_log::BoxedQuery<'static, DBType>;

fn create_filtered_query(filter: Option<ActivityLogFilter>) -> BoxedLogQuery {
    let mut query = activity_log::table.into_boxed();

    if let Some(filter) = filter {
        apply_equal_filter!(query, filter.id, activity_log::id);
        apply_equal_filter!(query, filter.r#type, activity_log::type_);
        apply_equal_filter!(query, filter.user_id, activity_log::user_id);
        apply_equal_filter!(query, filter.store_id, activity_log::store_id);
        apply_equal_filter!(query, filter.record_id, activity_log::record_id);
        apply_equal_filter!(query, filter.visible_to_store, activity_log::store_id);
    }

    query
}

fn to_domain(activity_log_row: ActivityLogRow) -> ActivityLog {
    ActivityLog { activity_log_row }
}

impl ActivityLogFilter {
    pub fn new() -> ActivityLogFilter {
        Self::default()
    }

    pub fn id(mut self, filter: EqualFilter<String>) -> Self {
        self.id = Some(filter);
        self
    }

    pub fn r#type(mut self, filter: EqualFilter<ActivityLogType>) -> Self {
        self.r#type = Some(filter);
        self
    }

    pub fn user_id(mut self, filter: EqualFilter<String>) -> Self {
        self.user_id = Some(filter);
        self
    }

    pub fn store_id(mut self, filter: EqualFilter<String>) -> Self {
        self.store_id = Some(filter);
        self
    }

    pub fn record_id(mut self, filter: EqualFilter<String>) -> Self {
        self.record_id = Some(filter);
        self
    }

    /// Only the store's entries (`store_id = store`), plus the entries with no store
    /// (`store_id = store OR store_id IS NULL`) when `with_no_store` is set. Entries with no
    /// store are server-wide changes, e.g. to the label printer settings.
    pub fn visible_to_store(mut self, store_id: String, with_no_store: bool) -> Self {
        self.visible_to_store = Some(if with_no_store {
            EqualFilter::equal_any_or_null(vec![store_id])
        } else {
            EqualFilter::equal_to(store_id)
        });
        self
    }
}

impl ActivityLogType {
    pub fn equal_to(&self) -> EqualFilter<ActivityLogType> {
        EqualFilter {
            equal_to: Some(self.clone()),
            not_equal_to: None,
            not_equal_to_or_null: None,
            equal_any: None,
            not_equal_all: None,
            equal_any_or_null: None,
            is_null: None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{ActivityLogRowRepository, mock::MockDataInserts, test_db};

    // log_a has no store, log_b and log_c are store_b's
    #[actix_rt::test]
    async fn test_activity_log_visible_to_store() {
        let (_, connection, _, _) = test_db::setup_all(
            "test_activity_log_visible_to_store",
            MockDataInserts::none()
                .names()
                .stores()
                .user_accounts()
                .activity_logs(),
        )
        .await;
        ActivityLogRowRepository::new(&connection)
            .insert_one(&ActivityLogRow {
                id: "log_store_a".to_string(),
                r#type: ActivityLogType::InvoiceCreated,
                store_id: Some("store_a".to_string()),
                ..Default::default()
            })
            .unwrap();
        let repo = ActivityLogRepository::new(&connection);
        let ids = |filter: ActivityLogFilter| {
            let mut ids: Vec<String> = repo
                .query_by_filter(filter)
                .unwrap()
                .into_iter()
                .map(|log| log.activity_log_row.id)
                .collect();
            ids.sort();
            ids
        };

        assert_eq!(
            ids(ActivityLogFilter::new().visible_to_store("store_b".to_string(), false)),
            vec!["log_b", "log_c"]
        );
        assert_eq!(
            ids(ActivityLogFilter::new().visible_to_store("store_b".to_string(), true)),
            vec!["log_a", "log_b", "log_c"]
        );
        // A store filter only narrows it, never adds another store's entries
        assert_eq!(
            ids(ActivityLogFilter::new()
                .store_id(EqualFilter::equal_to("store_a".to_string()))
                .visible_to_store("store_b".to_string(), true)),
            Vec::<String>::new()
        );
        assert_eq!(
            ids(ActivityLogFilter::new()
                .store_id(EqualFilter::equal_any(vec![
                    "store_a".to_string(),
                    "store_b".to_string()
                ]))
                .visible_to_store("store_b".to_string(), true)),
            vec!["log_b", "log_c"]
        );
    }

    // Every sort key, both directions. Postgres rejects a collation on a
    // non-text column (enum, date, integer) when planning, so this needs no rows.
    #[actix_rt::test]
    async fn test_activity_log_sort() {
        let (_, connection, _, _) =
            test_db::setup_all("test_activity_log_sort", MockDataInserts::none()).await;
        let repo = ActivityLogRepository::new(&connection);

        for desc in [false, true] {
            for key in [
                ActivityLogSortField::Id,
                ActivityLogSortField::ActivityLogType,
                ActivityLogSortField::UserId,
                ActivityLogSortField::RecordId,
            ] {
                let sort = Sort {
                    key,
                    desc: Some(desc),
                };
                repo.query(Pagination::all(), None, Some(sort)).unwrap();
            }
        }
    }
}
