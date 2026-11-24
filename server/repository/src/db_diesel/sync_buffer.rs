use std::{ops::Deref, str::FromStr};

use super::{DBType, StorageConnection};
use crate::{
    KeyType, KeyValueStoreRepository,
    diesel_macros::{diesel_json_type, diesel_string_enum},
    migrations::Version,
    repository_error::RepositoryError,
};
use chrono::{NaiveDateTime, Utc};
use diesel::{
    prelude::*,
    sql_types::{Integer, Text, Timestamp},
};
use serde::{Deserialize, Serialize, de::DeserializeOwned};

diesel_string_enum! {
    #[derive(Clone, Eq)]
    #[strum(serialize_all = "SCREAMING_SNAKE_CASE")]
    pub enum SyncAction {
        #[default]
        Upsert,
        Delete,
        Merge,
    }
}

diesel_string_enum! {
    #[derive(Clone, Copy, Eq)]
    pub enum SyncVersion {
        #[default]
        #[strum(serialize = "V5_V6")]
        V5V6,
        V7,
    }
}

impl SyncVersion {
    /// Single source of truth for which sync flow this site should run.
    /// `is_central` is passed by the caller (`CentralServerConfig::is_central_server()`
    /// lives in the `service` crate) — when true, V5V6 is forced regardless of the
    /// stored value.
    pub fn get(
        connection: &StorageConnection,
        is_central: bool,
    ) -> Result<SyncVersion, RepositoryError> {
        if is_central {
            return Ok(SyncVersion::V5V6);
        }
        let raw =
            KeyValueStoreRepository::new(connection).get_string(KeyType::SettingsSyncVersion)?;
        Ok(raw
            .and_then(|s| SyncVersion::from_str(&s).ok())
            .unwrap_or_default())
    }

    pub fn set(
        connection: &StorageConnection,
        version: SyncVersion,
    ) -> Result<(), RepositoryError> {
        KeyValueStoreRepository::new(connection)
            .set_string(KeyType::SettingsSyncVersion, Some(version.to_string()))
    }

    /// Parse the free-text `sync_version` field from the legacy server (4D
    /// site row, v5 site_info response, etc). Anything other than "v7"
    /// (case-insensitive, trimmed) — including empty, missing, or unknown —
    /// maps to V5V6.
    pub fn from_legacy_string(raw: Option<&str>) -> SyncVersion {
        match raw.map(str::trim).map(str::to_ascii_lowercase).as_deref() {
            Some("v7") => SyncVersion::V7,
            _ => SyncVersion::V5V6,
        }
    }
}

diesel_string_enum! {
    #[derive(Clone, Copy, Eq)]
    #[strum(serialize_all = "SCREAMING_SNAKE_CASE")]
    pub enum IntegrationResult {
        #[default]
        Success,
        Error,
        Ignored,
    }
}

diesel_json_type! {
    #[derive(Clone, Debug, Default, PartialEq)]
    pub struct SyncRecordData(pub serde_json::Value);
}

impl Deref for SyncRecordData {
    type Target = serde_json::Value;

    fn deref(&self) -> &Self::Target {
        &self.0
    }
}

diesel_json_type! {
    #[derive(Clone, Debug, PartialEq)]
    pub struct AppVersion(pub Version);
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CursorDirection {
    Asc,
    Desc,
}

table! {
    sync_buffer (cursor) {
        cursor -> Integer,
        record_id -> Text,
        received_datetime -> Timestamp,
        integration_started_datetime -> Nullable<Timestamp>,
        integration_datetime -> Nullable<Timestamp>,
        integration_error -> Nullable<Text>,
        integration_result -> Nullable<Text>,
        table_name -> Text,
        action -> Text,
        data -> Text,
        sync_version -> Text,
        app_version -> Nullable<Text>,
        source_site_id -> Integer,
        store_id -> Nullable<Text>,
        transfer_store_id -> Nullable<Text>,
        patient_id -> Nullable<Text>,
        reference_id -> Nullable<Text>,
        is_integrated -> Bool,
    }
}

#[derive(Clone, Queryable, Serialize, Deserialize, Debug, PartialEq, Default)]
pub struct SyncBufferRow {
    #[serde(default)]
    pub cursor: i32,
    pub record_id: String,
    pub received_datetime: NaiveDateTime,
    #[serde(default)]
    pub integration_started_datetime: Option<NaiveDateTime>,
    pub integration_datetime: Option<NaiveDateTime>,
    pub integration_error: Option<String>,
    #[serde(default)]
    pub integration_result: Option<IntegrationResult>,
    pub table_name: String,
    pub action: SyncAction,
    pub data: SyncRecordData,
    #[serde(default)]
    pub sync_version: SyncVersion,
    #[serde(default)]
    pub app_version: Option<AppVersion>,
    pub source_site_id: i32,
    #[serde(default)]
    pub store_id: Option<String>,
    #[serde(default)]
    pub transfer_store_id: Option<String>,
    #[serde(default)]
    pub patient_id: Option<String>,
    /// Logical FK to sync_request.reference_id. Set by the v7 sync layer
    /// when a sync_request is run; identifies which run produced this row
    /// so integrate can scope its work to that run on retry.
    #[serde(default)]
    pub reference_id: Option<String>,
    #[serde(default)]
    pub is_integrated: bool,
}

impl SyncBufferRow {
    pub fn deserialize<T: DeserializeOwned>(&self) -> Result<T, serde_json::Error> {
        serde_json::from_value(self.data.0.clone())
    }
}

/// Insert shape for `sync_buffer` — `cursor` is auto-assigned by the DB
/// (SERIAL on Postgres / INTEGER PRIMARY KEY AUTOINCREMENT on SQLite).
#[derive(Clone, Insertable, Debug, PartialEq, Default)]
#[diesel(table_name = sync_buffer)]
pub struct SyncBufferRowInsert {
    pub record_id: String,
    pub received_datetime: NaiveDateTime,
    pub table_name: String,
    pub action: SyncAction,
    pub data: SyncRecordData,
    pub sync_version: SyncVersion,
    pub app_version: Option<AppVersion>,
    pub source_site_id: i32,
    pub store_id: Option<String>,
    pub transfer_store_id: Option<String>,
    pub patient_id: Option<String>,
    pub reference_id: Option<String>,
}

/// Number of columns inserted per `SyncBufferRowInsert` (keep in sync with the
/// struct above). Used to bound the insert batch under the bind-parameter limit.
const SYNC_BUFFER_COLUMNS: usize = 12;
/// The active backend's limit on bind parameters per statement. Mirrors the
/// backend selection in `db_diesel` (postgres feature wins when both are on).
///
/// Only the postgres value matters in practice. Postgres inserts every row in
/// one statement (`rows * columns` parameters), so a large batch can go over
/// 65535. On SQLite, diesel inserts one row at a time (12 parameters each), so
/// this limit is never reached — the SQLite value is here is for consistency
#[cfg(feature = "postgres")]
const MAX_BIND_PARAMS: usize = 65535;
#[cfg(not(feature = "postgres"))]
const MAX_BIND_PARAMS: usize = 32766;
/// Rows per insert statement, so `rows * columns` stays under the limit. A large
/// pull batch (e.g. remote_pull = 10000 → 120k params) would otherwise overflow
/// a single insert.
const INSERT_CHUNK_SIZE: usize = MAX_BIND_PARAMS / SYNC_BUFFER_COLUMNS;
/// Cursor window per statement in `update_source_site_id`.
const UPDATE_BATCH_SIZE: i32 = 10_000;

impl From<SyncBufferRow> for SyncBufferRowInsert {
    fn from(row: SyncBufferRow) -> Self {
        SyncBufferRowInsert {
            record_id: row.record_id,
            received_datetime: row.received_datetime,
            table_name: row.table_name,
            action: row.action,
            data: row.data,
            sync_version: row.sync_version,
            app_version: row.app_version,
            source_site_id: row.source_site_id,
            store_id: row.store_id,
            transfer_store_id: row.transfer_store_id,
            patient_id: row.patient_id,
            reference_id: row.reference_id,
        }
    }
}

pub struct PendingQuery<'a> {
    pub source_site_id: i32,
    pub sync_version: SyncVersion,
    pub reference_id: Option<&'a str>,
    pub table_name: &'a str,
    pub action: SyncAction,
    pub direction: CursorDirection,
    pub limit: i64,
}

pub struct SyncBufferRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> SyncBufferRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        SyncBufferRepository { connection }
    }

    /// The only insertion path. Cursor is auto-assigned per row. Chunked to stay
    /// under the bind-parameter limit (see `INSERT_CHUNK_SIZE`).
    pub fn insert_many(&self, rows: &[SyncBufferRowInsert]) -> Result<(), RepositoryError> {
        for chunk in rows.chunks(INSERT_CHUNK_SIZE) {
            diesel::insert_into(sync_buffer::table)
                .values(chunk)
                .execute(self.connection.lock().connection())?;
        }
        Ok(())
    }

    /// The only filtered list query. Always filters `is_integrated = false`,
    /// orders by `cursor` in the requested direction, and returns all matching rows.
    pub fn pending_ordered_by_cursor(
        &self,
        query: PendingQuery,
    ) -> Result<Vec<SyncBufferRow>, RepositoryError> {
        let PendingQuery {
            source_site_id,
            sync_version,
            reference_id,
            table_name,
            action,
            direction,
            limit,
        } = query;

        let mut q = sync_buffer::table
            .filter(sync_buffer::is_integrated.eq(false))
            .filter(sync_buffer::sync_version.eq(sync_version))
            .filter(sync_buffer::table_name.eq(table_name.to_string()))
            .filter(sync_buffer::action.eq(action))
            .filter(sync_buffer::source_site_id.eq(source_site_id))
            .limit(limit)
            .into_boxed();

        if let Some(reference_id) = reference_id {
            q = q.filter(sync_buffer::reference_id.eq(reference_id.to_string()));
        } else {
            q = q.filter(sync_buffer::reference_id.is_null());
        }

        let rows = match direction {
            CursorDirection::Asc => q
                .order(sync_buffer::cursor.asc())
                .load(self.connection.lock().connection())?,
            CursorDirection::Desc => q
                .order(sync_buffer::cursor.desc())
                .load(self.connection.lock().connection())?,
        };

        Ok(rows)
    }

    /// Total pending rows across all tables and actions, for the given
    /// source/version/reference_id. Used for progress reporting.
    ///
    /// `table_names`, when given, restricts the count to those tables. Integration only
    /// visits tables it has translators for, so the buffer can hold rows (e.g. legacy
    /// tables with no translator) that will never integrate — pass the set of tables
    /// integration will actually visit so those rows don't report as forever-pending.
    pub fn count_pending(
        &self,
        source_site_id: i32,
        sync_version: SyncVersion,
        reference_id: Option<&str>,
        table_names: Option<&[&str]>,
    ) -> Result<i64, RepositoryError> {
        let mut q = sync_buffer::table
            .filter(sync_buffer::is_integrated.eq(false))
            .filter(sync_buffer::sync_version.eq(sync_version))
            .filter(sync_buffer::source_site_id.eq(source_site_id))
            .into_boxed();

        if let Some(reference_id) = reference_id {
            q = q.filter(sync_buffer::reference_id.eq(reference_id.to_string()));
        } else {
            q = q.filter(sync_buffer::reference_id.is_null());
        }

        if let Some(table_names) = table_names {
            let table_names: Vec<String> = table_names.iter().map(|s| s.to_string()).collect();
            q = q.filter(sync_buffer::table_name.eq_any(table_names));
        }

        let count: i64 = q.count().get_result(self.connection.lock().connection())?;
        Ok(count)
    }

    /// Latest-wins pre-pass for v7 integration (#12610): marks every pending row that has a
    /// newer pending row for the same `(table_name, record_id)` as Ignored, with `message` as
    /// its `integration_error`, and returns how many rows it marked. Same predicate as
    /// `pending_ordered_by_cursor` / `count_pending` (exact `reference_id` match, or IS NULL),
    /// restricted to Upsert/Delete — Merge rows are never integrated by v7 and must neither
    /// win nor lose supersession. `table_names` must be the set integration will actually
    /// visit, so rows for unrecognised tables stay pending untouched (they integrate after an
    /// upgrade — see #12361).
    ///
    /// One statement, so the pending keys never come into memory: a site initialising with
    /// over a million pending rows ran out of allocations loading them (#1284). Rows are
    /// ranked with a window function rather than `NOT IN (SELECT MAX(cursor) .. GROUP BY ..)`,
    /// which Postgres can only hash while the subquery fits in `work_mem`, and otherwise
    /// rescans for every row.
    pub fn ignore_superseded_pending(
        &self,
        source_site_id: i32,
        sync_version: SyncVersion,
        reference_id: Option<&str>,
        table_names: &[&str],
        message: &str,
    ) -> Result<usize, RepositoryError> {
        if table_names.is_empty() {
            return Ok(0);
        }

        // $1..$8 are bound in this order below, then one placeholder per table name and,
        // last, the reference_id.
        let mut next_bind = 8;
        let mut placeholder = || {
            next_bind += 1;
            format!("${next_bind}")
        };
        let table_placeholders: Vec<String> = table_names.iter().map(|_| placeholder()).collect();
        let reference_filter = match reference_id {
            Some(_) => format!("reference_id = {}", placeholder()),
            None => "reference_id IS NULL".to_string(),
        };

        // `is_integrated = FALSE` is a literal, not a bind, so it matches the partial pending
        // index (SQLite) and prunes to the pending partition (Postgres).
        let sql = format!(
            r#"
            UPDATE sync_buffer SET
                integration_started_datetime = $1,
                integration_datetime = $2,
                integration_result = $3,
                integration_error = $4,
                is_integrated = TRUE
            WHERE is_integrated = FALSE AND cursor IN (
                SELECT cursor FROM (
                    SELECT cursor, ROW_NUMBER() OVER (
                        PARTITION BY table_name, record_id ORDER BY cursor DESC
                    ) AS newest_first
                    FROM sync_buffer
                    WHERE is_integrated = FALSE
                        AND source_site_id = $5
                        AND sync_version = $6
                        AND action IN ($7, $8)
                        AND table_name IN ({tables})
                        AND {reference_filter}
                ) ranked
                WHERE newest_first > 1
            )
            "#,
            tables = table_placeholders.join(", "),
        );

        let now = Utc::now().naive_utc();
        let mut query = diesel::sql_query(sql)
            .into_boxed::<DBType>()
            .bind::<Timestamp, _>(now)
            .bind::<Timestamp, _>(now)
            .bind::<Text, _>(IntegrationResult::Ignored.to_string())
            .bind::<Text, _>(message.to_string())
            .bind::<Integer, _>(source_site_id)
            .bind::<Text, _>(sync_version.to_string())
            .bind::<Text, _>(SyncAction::Upsert.to_string())
            .bind::<Text, _>(SyncAction::Delete.to_string());
        for table_name in table_names {
            query = query.bind::<Text, _>(table_name.to_string());
        }
        if let Some(reference_id) = reference_id {
            query = query.bind::<Text, _>(reference_id.to_string());
        }

        Ok(query.execute(self.connection.lock().connection())?)
    }

    /// Moves the newest row of each record of `table_name` back to pending, so the next
    /// integration translates it again with this version's translator. Only the newest row per
    /// record, so a record whose latest row is a delete is deleted again, and an older row never
    /// overwrites a newer one. Returns how many rows were moved.
    ///
    /// Ranked with a window function, as `ignore_superseded_pending` is, so Postgres doesn't
    /// rescan for every row when the table is large.
    pub fn requeue_newest_per_record(
        &self,
        table_name: &str,
        sync_version: SyncVersion,
    ) -> Result<usize, RepositoryError> {
        let sql = r#"
            UPDATE sync_buffer SET
                is_integrated = FALSE,
                integration_started_datetime = NULL,
                integration_datetime = NULL,
                integration_result = NULL,
                integration_error = NULL
            WHERE is_integrated = TRUE AND cursor IN (
                SELECT cursor FROM (
                    SELECT cursor, ROW_NUMBER() OVER (
                        PARTITION BY record_id ORDER BY cursor DESC
                    ) AS newest_first
                    FROM sync_buffer
                    WHERE table_name = $1 AND sync_version = $2
                ) ranked
                WHERE newest_first = 1
            )
        "#;

        Ok(diesel::sql_query(sql)
            .bind::<Text, _>(table_name)
            .bind::<Text, _>(sync_version.to_string())
            .execute(self.connection.lock().connection())?)
    }

    /// Records the outcome of integrating a single buffer row.
    ///
    /// `started_datetime` is captured by the caller immediately before integration begins
    /// and passed in here once integration completes (success, error, or ignored). Sets
    /// `is_integrated = true`, which moves the row out of the pending partition (PG) and
    /// drops it from the partial pending index (SQLite).
    pub fn set_integration_result(
        &self,
        cursor: i32,
        started_datetime: NaiveDateTime,
        result: IntegrationResult,
        error: Option<&str>,
    ) -> Result<(), RepositoryError> {
        diesel::update(sync_buffer::table.filter(sync_buffer::cursor.eq(cursor)))
            .set((
                sync_buffer::integration_started_datetime.eq(Some(started_datetime)),
                sync_buffer::integration_datetime.eq(Some(Utc::now().naive_utc())),
                sync_buffer::integration_result.eq(Some(result)),
                sync_buffer::integration_error.eq(error.map(|s| s.to_string())),
                sync_buffer::is_integrated.eq(true),
            ))
            .execute(self.connection.lock().connection())?;
        Ok(())
    }

    /// Returns the most recent (highest cursor) row matching the record_id, across both
    /// pending and integrated rows.
    ///
    /// SLOW — there is no index on `sync_buffer.record_id`, so this is a full-table scan
    /// ordered by cursor. Test/diagnostic use only; do not call from translators or any other
    /// hot path (it was a measurable slow-down on integration).
    pub fn find_latest_by_record_id_slow_unindexed(
        &self,
        record_id: &str,
    ) -> Result<Option<SyncBufferRow>, RepositoryError> {
        let result = sync_buffer::table
            .filter(sync_buffer::record_id.eq(record_id))
            .order(sync_buffer::cursor.desc())
            .first(self.connection.lock().connection())
            .optional()?;
        Ok(result)
    }

    /// Every sync buffer row ever written, pending and integrated, ordered by cursor.
    ///
    /// SLOW and UNBOUNDED — a full-table scan that loads the whole buffer (millions of rows,
    /// each carrying its `data` payload) into memory. Tests and offline CLI tooling only; never
    /// call this from the server. To read the rows integration cares about, use
    /// `pending_ordered_by_cursor`, which is backed by the pending index.
    pub fn get_all(&self) -> Result<Vec<SyncBufferRow>, RepositoryError> {
        Ok(sync_buffer::table
            .order(sync_buffer::cursor.asc())
            .load(self.connection.lock().connection())?)
    }

    /// Rewrite one `source_site_id` to another, returning the number of rows changed.
    /// Not a general purpose update: it exists for `repair_source_site_id`, which corrects the
    /// `0` stamped by `repository/src/migrations/v3_00_00/rebuild_sync_buffer.rs` when it copied
    /// rows into the new table and the central site id was unknown. Integration selects by
    /// `source_site_id`, so a row left at `0` is never picked up.
    ///
    /// Covers integrated rows as well as pending ones. Nothing reads an integrated row's
    /// `source_site_id` today, but the buffer is append-only and migrations do move rows back to
    /// pending to be re-read (see the `reintegrate_*` fragments in
    /// `repository/src/migrations/v3_00_00/`), which would make a row left at `0` invisible all
    /// over again.
    ///
    /// Walks the table in cursor windows, one statement (and so one implicit transaction) per
    /// window, so a buffer holding every record the site has ever received doesn't become a
    /// single long-running statement.
    pub fn update_source_site_id(&self, from: i32, to: i32) -> Result<usize, RepositoryError> {
        let max_cursor: Option<i32> = sync_buffer::table
            .select(diesel::dsl::max(sync_buffer::cursor))
            .first(self.connection.lock().connection())?;
        let max_cursor = max_cursor.unwrap_or(0);

        let mut changed = 0;
        let mut start = 0;

        while start <= max_cursor {
            let end = start.saturating_add(UPDATE_BATCH_SIZE - 1);
            changed += diesel::update(
                sync_buffer::table
                    .filter(sync_buffer::cursor.between(start, end))
                    .filter(sync_buffer::source_site_id.eq(from)),
            )
            .set(sync_buffer::source_site_id.eq(to))
            .execute(self.connection.lock().connection())?;

            // `end` saturates at the maximum cursor, so stop rather than wrapping past it
            let Some(next) = end.checked_add(1) else {
                break;
            };
            start = next;
        }

        Ok(changed)
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use crate::{mock::MockDataInserts, test_db};

    fn insert(record_id: &str, table_name: &str) -> SyncBufferRowInsert {
        SyncBufferRowInsert {
            record_id: record_id.to_string(),
            table_name: table_name.to_string(),
            action: SyncAction::Upsert,
            data: SyncRecordData(serde_json::json!({})),
            ..Default::default()
        }
    }

    #[actix_rt::test]
    async fn test_sync_buffer_insert_and_query() {
        let (_, connection, _, _) =
            test_db::setup_all("test_sync_buffer_insert_and_query", MockDataInserts::none()).await;

        let repo = SyncBufferRepository::new(&connection);

        // Insert four rows in order — cursor must reflect insertion order
        repo.insert_many(&[
            SyncBufferRowInsert {
                source_site_id: 1,
                sync_version: SyncVersion::V5V6,
                ..insert("a1", "store")
            },
            SyncBufferRowInsert {
                source_site_id: 1,
                sync_version: SyncVersion::V5V6,
                ..insert("a2", "store")
            },
            SyncBufferRowInsert {
                source_site_id: 2,
                sync_version: SyncVersion::V7,
                ..insert("b1", "store")
            },
            SyncBufferRowInsert {
                source_site_id: 1,
                sync_version: SyncVersion::V5V6,
                reference_id: Some("batch-x".to_string()),
                ..insert("c1", "store")
            },
        ])
        .unwrap();

        // reference_id: None matches IS NULL — c1 (batch-x) is excluded
        let rows = repo
            .pending_ordered_by_cursor(PendingQuery {
                source_site_id: 1,
                sync_version: SyncVersion::V5V6,
                reference_id: None,
                table_name: "store",
                action: SyncAction::Upsert,
                direction: CursorDirection::Asc,
                limit: i64::MAX,
            })
            .unwrap();
        let ids: Vec<_> = rows.iter().map(|r| r.record_id.as_str()).collect();
        assert_eq!(ids, vec!["a1", "a2"]);

        // Filter narrowed to the batch reference
        let rows = repo
            .pending_ordered_by_cursor(PendingQuery {
                source_site_id: 1,
                sync_version: SyncVersion::V5V6,
                reference_id: Some("batch-x"),
                table_name: "store",
                action: SyncAction::Upsert,
                direction: CursorDirection::Asc,
                limit: i64::MAX,
            })
            .unwrap();
        let ids: Vec<_> = rows.iter().map(|r| r.record_id.as_str()).collect();
        assert_eq!(ids, vec!["c1"]);

        // Reverse direction (deletes use Desc within table)
        let rows = repo
            .pending_ordered_by_cursor(PendingQuery {
                source_site_id: 1,
                sync_version: SyncVersion::V5V6,
                reference_id: None,
                table_name: "store",
                action: SyncAction::Upsert,
                direction: CursorDirection::Desc,
                limit: i64::MAX,
            })
            .unwrap();
        let ids: Vec<_> = rows.iter().map(|r| r.record_id.as_str()).collect();
        assert_eq!(ids, vec!["a2", "a1"]);

        // V7 partition is isolated
        let rows = repo
            .pending_ordered_by_cursor(PendingQuery {
                source_site_id: 2,
                sync_version: SyncVersion::V7,
                reference_id: None,
                table_name: "store",
                action: SyncAction::Upsert,
                direction: CursorDirection::Asc,
                limit: i64::MAX,
            })
            .unwrap();
        let ids: Vec<_> = rows.iter().map(|r| r.record_id.as_str()).collect();
        assert_eq!(ids, vec!["b1"]);
    }

    #[actix_rt::test]
    async fn test_sync_buffer_requeue_newest_per_record() {
        let (_, connection, _, _) = test_db::setup_all(
            "test_sync_buffer_requeue_newest_per_record",
            MockDataInserts::none(),
        )
        .await;

        let repo = SyncBufferRepository::new(&connection);
        let v5 = |row: SyncBufferRowInsert| SyncBufferRowInsert {
            sync_version: SyncVersion::V5V6,
            ..row
        };
        repo.insert_many(&[
            // 1, 2: two versions of us1; only the newer comes back
            v5(insert("us1", "user_store")),
            v5(insert("us1", "user_store")),
            // 3: a delete is the newest for us2, so it is applied again
            v5(SyncBufferRowInsert {
                action: SyncAction::Delete,
                ..insert("us2", "user_store")
            }),
            // 4: another table
            v5(insert("s1", "store")),
            // 5: another transport
            SyncBufferRowInsert {
                sync_version: SyncVersion::V7,
                ..insert("us3", "user_store")
            },
            // 6: never integrated, so already pending
            v5(insert("us4", "user_store")),
        ])
        .unwrap();

        for row in repo.get_all().unwrap().iter().take(5) {
            repo.set_integration_result(
                row.cursor,
                Utc::now().naive_utc(),
                IntegrationResult::Error,
                Some("failed"),
            )
            .unwrap();
        }

        let requeued = repo
            .requeue_newest_per_record("user_store", SyncVersion::V5V6)
            .unwrap();
        assert_eq!(requeued, 2);

        let rows = repo.get_all().unwrap();
        let pending: Vec<usize> = rows
            .iter()
            .enumerate()
            .filter(|(_, row)| !row.is_integrated)
            .map(|(i, _)| i + 1)
            .collect();
        assert_eq!(pending, vec![2, 3, 6]);
        for n in [2, 3] {
            let row = &rows[n - 1];
            assert_eq!(row.integration_datetime, None);
            assert_eq!(row.integration_result, None);
            assert_eq!(row.integration_error, None);
        }
    }

    #[actix_rt::test]
    async fn test_sync_buffer_ignore_superseded_pending() {
        let (_, connection, _, _) = test_db::setup_all(
            "test_sync_buffer_ignore_superseded_pending",
            MockDataInserts::none(),
        )
        .await;

        let repo = SyncBufferRepository::new(&connection);
        let v7 = |row: SyncBufferRowInsert| SyncBufferRowInsert {
            source_site_id: 1,
            sync_version: SyncVersion::V7,
            ..row
        };

        repo.insert_many(&[
            // 1: superseded by the delete at 2
            v7(insert("u1", "unit")),
            // 2: newest for unit/u1
            v7(SyncBufferRowInsert {
                action: SyncAction::Delete,
                ..insert("u1", "unit")
            }),
            // 3: same record_id in another table is an independent key
            v7(insert("u1", "item")),
            // 4: a newer Merge does not supersede it
            v7(insert("u2", "unit")),
            // 5: Merge rows take no part
            v7(SyncBufferRowInsert {
                action: SyncAction::Merge,
                ..insert("u2", "unit")
            }),
            // 6, 7: table not in the visited set
            v7(insert("x1", "table_from_the_future")),
            v7(insert("x1", "table_from_the_future")),
            // 8: a newer row from another source site does not supersede it
            v7(insert("u3", "unit")),
            // 9
            SyncBufferRowInsert {
                source_site_id: 2,
                ..v7(insert("u3", "unit"))
            },
            // 10, 11: V5V6
            SyncBufferRowInsert {
                sync_version: SyncVersion::V5V6,
                ..v7(insert("u4", "unit"))
            },
            SyncBufferRowInsert {
                sync_version: SyncVersion::V5V6,
                ..v7(insert("u4", "unit"))
            },
            // 12, 13: scoped to a reference, so only that reference's pass sees them
            SyncBufferRowInsert {
                reference_id: Some("batch-x".to_string()),
                ..v7(insert("u5", "unit"))
            },
            SyncBufferRowInsert {
                reference_id: Some("batch-x".to_string()),
                ..v7(insert("u5", "unit"))
            },
            // 14: its newer row (15) is already integrated, so it stays pending
            v7(insert("u6", "unit")),
            // 15
            v7(insert("u6", "unit")),
        ])
        .unwrap();

        let cursor_at = |n: usize| repo.get_all().unwrap()[n - 1].cursor;
        repo.set_integration_result(
            cursor_at(15),
            Utc::now().naive_utc(),
            IntegrationResult::Success,
            None,
        )
        .unwrap();

        let ignored = |rows: &[SyncBufferRow]| -> Vec<usize> {
            rows.iter()
                .enumerate()
                .filter(|(_, r)| r.integration_result == Some(IntegrationResult::Ignored))
                .map(|(i, _)| i + 1)
                .collect()
        };

        let marked = repo
            .ignore_superseded_pending(1, SyncVersion::V7, None, &["unit", "item"], "superseded")
            .unwrap();
        assert_eq!(marked, 1);
        let rows = repo.get_all().unwrap();
        assert_eq!(ignored(&rows), vec![1]);
        assert!(rows[0].is_integrated);
        assert_eq!(rows[0].integration_error.as_deref(), Some("superseded"));
        assert!(rows[0].integration_started_datetime.is_some());
        assert!(rows[0].integration_datetime.is_some());

        let marked = repo
            .ignore_superseded_pending(1, SyncVersion::V7, Some("batch-x"), &["unit"], "superseded")
            .unwrap();
        assert_eq!(marked, 1);
        assert_eq!(ignored(&repo.get_all().unwrap()), vec![1, 12]);

        // Nothing left to supersede
        let marked = repo
            .ignore_superseded_pending(1, SyncVersion::V7, None, &["unit", "item"], "superseded")
            .unwrap();
        assert_eq!(marked, 0);
    }

    #[actix_rt::test]
    async fn test_sync_buffer_count_pending() {
        let (_, connection, _, _) =
            test_db::setup_all("test_sync_buffer_count_pending", MockDataInserts::none()).await;

        let repo = SyncBufferRepository::new(&connection);

        repo.insert_many(&[
            SyncBufferRowInsert {
                source_site_id: 1,
                ..insert("s1", "store")
            },
            SyncBufferRowInsert {
                source_site_id: 1,
                ..insert("n1", "name")
            },
            // Legacy table with no translator — never visited by integration
            SyncBufferRowInsert {
                source_site_id: 1,
                ..insert("p1", "pref")
            },
        ])
        .unwrap();

        // Unfiltered count includes the unsupported table
        assert_eq!(
            repo.count_pending(1, SyncVersion::V5V6, None, None)
                .unwrap(),
            3
        );

        // Filtered to the tables integration will visit, the unsupported row is excluded
        assert_eq!(
            repo.count_pending(1, SyncVersion::V5V6, None, Some(&["store", "name"]))
                .unwrap(),
            2
        );
    }

    #[actix_rt::test]
    async fn test_sync_buffer_set_integration_result() {
        let (_, connection, _, _) = test_db::setup_all(
            "test_sync_buffer_set_integration_result",
            MockDataInserts::none(),
        )
        .await;

        let repo = SyncBufferRepository::new(&connection);

        repo.insert_many(&[
            SyncBufferRowInsert {
                source_site_id: 1,
                ..insert("r1", "store")
            },
            SyncBufferRowInsert {
                source_site_id: 1,
                ..insert("r2", "store")
            },
            SyncBufferRowInsert {
                source_site_id: 1,
                ..insert("r3", "store")
            },
        ])
        .unwrap();

        let rows = repo
            .pending_ordered_by_cursor(PendingQuery {
                source_site_id: 1,
                sync_version: SyncVersion::V5V6,
                reference_id: None,
                table_name: "store",
                action: SyncAction::Upsert,
                direction: CursorDirection::Asc,
                limit: i64::MAX,
            })
            .unwrap();
        assert_eq!(rows.len(), 3);

        let started = chrono::Utc::now().naive_utc();
        repo.set_integration_result(rows[0].cursor, started, IntegrationResult::Success, None)
            .unwrap();
        repo.set_integration_result(
            rows[1].cursor,
            started,
            IntegrationResult::Error,
            Some("oh no"),
        )
        .unwrap();
        repo.set_integration_result(
            rows[2].cursor,
            started,
            IntegrationResult::Ignored,
            Some("not for us"),
        )
        .unwrap();

        // After recording results, no rows are pending
        let pending = repo
            .pending_ordered_by_cursor(PendingQuery {
                source_site_id: 1,
                sync_version: SyncVersion::V5V6,
                reference_id: None,
                table_name: "store",
                action: SyncAction::Upsert,
                direction: CursorDirection::Asc,
                limit: i64::MAX,
            })
            .unwrap();
        assert!(pending.is_empty());

        let r1 = repo
            .find_latest_by_record_id_slow_unindexed("r1")
            .unwrap()
            .unwrap();
        assert_eq!(r1.integration_result, Some(IntegrationResult::Success));
        assert_eq!(r1.integration_error, None);
        assert!(r1.integration_started_datetime.is_some());
        assert!(r1.integration_datetime.is_some());

        let r2 = repo
            .find_latest_by_record_id_slow_unindexed("r2")
            .unwrap()
            .unwrap();
        assert_eq!(r2.integration_result, Some(IntegrationResult::Error));
        assert_eq!(r2.integration_error.as_deref(), Some("oh no"));

        let r3 = repo
            .find_latest_by_record_id_slow_unindexed("r3")
            .unwrap()
            .unwrap();
        assert_eq!(r3.integration_result, Some(IntegrationResult::Ignored));
        assert_eq!(r3.integration_error.as_deref(), Some("not for us"));
    }

    #[actix_rt::test]
    async fn test_sync_buffer_find_latest_by_record_id_unindexed_returns_most_recent() {
        let (_, connection, _, _) = test_db::setup_all(
            "test_sync_buffer_find_latest_by_record_id_unindexed_returns_most_recent",
            MockDataInserts::none(),
        )
        .await;

        let repo = SyncBufferRepository::new(&connection);

        repo.insert_many(&[insert("dup", "store"), insert("dup", "store")])
            .unwrap();

        let pending = repo
            .pending_ordered_by_cursor(PendingQuery {
                source_site_id: 0,
                sync_version: SyncVersion::V5V6,
                reference_id: None,
                table_name: "store",
                action: SyncAction::Upsert,
                direction: CursorDirection::Asc,
                limit: i64::MAX,
            })
            .unwrap();
        assert_eq!(pending.len(), 2);

        let latest = repo
            .find_latest_by_record_id_slow_unindexed("dup")
            .unwrap()
            .unwrap();
        assert_eq!(latest.cursor, pending[1].cursor);
    }

    /// `rebuild_sync_buffer` stamps `source_site_id = 0` when the central site id isn't known
    /// (see `repair_source_site_id`). Integration selects by `source_site_id`, so those rows are
    /// never picked up. Integrated rows are restamped too: migrations move rows back to pending
    /// to be re-read, and a row left at `0` would be invisible all over again.
    #[actix_rt::test]
    async fn test_sync_buffer_update_source_site_id() {
        let (_, connection, _, _) = test_db::setup_all(
            "test_sync_buffer_update_source_site_id",
            MockDataInserts::none(),
        )
        .await;

        const CENTRAL_SITE_ID: i32 = 1;
        let repo = SyncBufferRepository::new(&connection);

        repo.insert_many(&[
            // Backfilled, still pending - invisible to integration until restamped
            SyncBufferRowInsert {
                source_site_id: 0,
                ..insert("pending_backfilled", "item")
            },
            // Backfilled and already integrated - restamped so a later re-flag still works
            SyncBufferRowInsert {
                source_site_id: 0,
                ..insert("integrated_backfilled", "item")
            },
            // Pushed up by a remote site - must not be touched
            SyncBufferRowInsert {
                source_site_id: 7,
                ..insert("from_other_site", "item")
            },
        ])
        .unwrap();

        let integrated_cursor = repo
            .find_latest_by_record_id_slow_unindexed("integrated_backfilled")
            .unwrap()
            .unwrap()
            .cursor;
        repo.set_integration_result(
            integrated_cursor,
            Utc::now().naive_utc(),
            IntegrationResult::Success,
            None,
        )
        .unwrap();

        let pending_for = |site_id: i32| -> Vec<String> {
            SyncBufferRepository::new(&connection)
                .pending_ordered_by_cursor(PendingQuery {
                    source_site_id: site_id,
                    sync_version: SyncVersion::V5V6,
                    reference_id: None,
                    table_name: "item",
                    action: SyncAction::Upsert,
                    direction: CursorDirection::Asc,
                    limit: 100,
                })
                .unwrap()
                .into_iter()
                .map(|row| row.record_id)
                .collect()
        };

        // Before: integration sees nothing for the central site
        assert!(pending_for(CENTRAL_SITE_ID).is_empty());

        assert_eq!(repo.update_source_site_id(0, CENTRAL_SITE_ID).unwrap(), 2);

        // After: the pending row is visible, and the other site's row is untouched
        assert_eq!(pending_for(CENTRAL_SITE_ID), vec!["pending_backfilled"]);
        assert_eq!(pending_for(7), vec!["from_other_site"]);

        // The integrated row was restamped but left integrated
        let integrated = repo
            .find_latest_by_record_id_slow_unindexed("integrated_backfilled")
            .unwrap()
            .unwrap();
        assert_eq!(integrated.source_site_id, CENTRAL_SITE_ID);
        assert!(integrated.is_integrated);
    }
}
