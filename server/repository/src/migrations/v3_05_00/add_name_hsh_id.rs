use crate::migrations::*;
use diesel::{
    prelude::*,
    sql_query,
    sql_types::{Integer, Text, Timestamp},
};

/// Adds the HSH organisation id to names, and fills it in from each name's latest record from
/// legacy mSupply in `sync_buffer`. Also marks deleted the non-patient names legacy mSupply has
/// deleted, which those names didn't read before. Legacy mSupply deletes one only when merging
/// it into another name. Copying from `sync_buffer` finishes before the server starts, so HSH
/// can't see a supplier as unlinked, or a merged-away name as live, while sync catches up.
///
/// Each name changed gets a changelog row, stamped with `SETTINGS_SYNC_CENTRAL_SERVER_SITE_ID`
/// (or 0 when it isn't set), as `prescription_request_occupation_prominent` does. A merged-away
/// name doesn't change again in legacy mSupply, so without a row, a remote would never be told.
/// - On the open mSupply central server, that key holds legacy mSupply's site id. The rows look
///   as if legacy mSupply sent them, which keeps them out of the v5 push to legacy mSupply.
/// - v7 remotes pull the rows from central.
/// - v6 remotes don't: the v6 name push skips non-patient names. Each gets the values from its
///   own run of this migration, over the legacy records in its own `sync_buffer`.
///
/// A site that syncs over v7 skips the fill-in. Its legacy records date from before it moved to
/// v7 and may be stale, and central's changelog rows bring it the values.
pub(crate) struct Migrate;

/// How many `sync_buffer` records are read at a time
const BATCH_SIZE: usize = 500;

#[derive(QueryableByName)]
struct LatestCursor {
    #[diesel(sql_type = Integer)]
    cursor: i32,
}

#[derive(QueryableByName)]
struct SyncBufferData {
    #[diesel(sql_type = Text)]
    record_id: String,
    #[diesel(sql_type = Text)]
    data: String,
}

impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "add_name_hsh_id"
    }

    fn migrate(&self, connection: &StorageConnection) -> anyhow::Result<()> {
        sql!(
            connection,
            r#"
                ALTER TABLE name ADD COLUMN hsh_id TEXT;
                CREATE INDEX index_name_hsh_id ON name (hsh_id);
            "#
        )?;

        if is_on_v7(connection)? {
            return Ok(());
        }

        // Records from legacy mSupply (and from v5 and v6 sites) are kept in its row shape.
        // `sync_buffer` keeps every version of every record, and on a central server most are
        // patients', so only each non-patient name's latest record is read. Patients carry no
        // HSH link, and they already read their deletions.
        let latest: Vec<LatestCursor> = sql_query(
            r#"
                SELECT MAX(sb.cursor) AS cursor
                FROM sync_buffer sb
                JOIN name n ON n.id = sb.record_id
                WHERE sb.table_name = 'name' AND sb.sync_version = 'V5_V6' AND n.type <> 'PATIENT'
                GROUP BY sb.record_id
            "#,
        )
        .load(connection.lock().connection())?;

        let now = chrono::Utc::now().naive_utc();
        for batch in latest.chunks(BATCH_SIZE) {
            let cursors = batch
                .iter()
                .map(|latest| latest.cursor.to_string())
                .collect::<Vec<_>>()
                .join(", ");
            let rows: Vec<SyncBufferData> = sql_query(format!(
                "SELECT record_id, data FROM sync_buffer WHERE cursor IN ({cursors})"
            ))
            .load(connection.lock().connection())?;

            for row in rows {
                let Ok(serde_json::Value::Object(legacy)) = serde_json::from_str(&row.data) else {
                    continue;
                };
                let mut changed = 0;

                if let Some(hsh_id) = legacy
                    .get("HSH_ID")
                    .and_then(|value| value.as_str())
                    .filter(|value| !value.is_empty())
                {
                    changed += sql_query("UPDATE name SET hsh_id = $1 WHERE id = $2")
                        .bind::<Text, _>(hsh_id)
                        .bind::<Text, _>(&row.record_id)
                        .execute(connection.lock().connection())?;
                }

                let is_patient =
                    legacy.get("type").and_then(|value| value.as_str()) == Some("patient");
                let is_deleted =
                    legacy.get("is_deleted").and_then(|value| value.as_bool()) == Some(true);
                if !is_patient && is_deleted {
                    changed += sql_query(
                        "UPDATE name SET deleted_datetime = $1 WHERE id = $2 AND deleted_datetime IS NULL",
                    )
                    .bind::<Timestamp, _>(now)
                    .bind::<Text, _>(&row.record_id)
                    .execute(connection.lock().connection())?;
                }

                if changed > 0 {
                    sql_query(
                        r#"
                            INSERT INTO changelog (table_name, record_id, row_action, source_site_id)
                            VALUES ('name', $1, 'UPSERT', COALESCE(
                                (SELECT value_int FROM key_value_store WHERE id = 'SETTINGS_SYNC_CENTRAL_SERVER_SITE_ID'),
                                0
                            ))
                        "#,
                    )
                    .bind::<Text, _>(&row.record_id)
                    .execute(connection.lock().connection())?;
                }
            }
        }

        Ok(())
    }
}

/// Whether `SETTINGS_SYNC_VERSION` says this site syncs over v7. The 3.0 migration
/// `populate_sync_version` recorded it for every database. A central server stores `V5_V6`:
/// it syncs with legacy mSupply over v5, and a database left on `V7` can't initialise from
/// legacy mSupply.
fn is_on_v7(connection: &StorageConnection) -> anyhow::Result<bool> {
    // A scalar subquery so that a missing row reads as null rather than NotFound. The key is an
    // inline literal because on Postgres the id column is the `key_type` enum, which does not
    // compare with a text bind parameter.
    let version: Option<String> =
        diesel::select(diesel::dsl::sql::<diesel::sql_types::Nullable<Text>>(
            "(SELECT value_string FROM key_value_store WHERE id = 'SETTINGS_SYNC_VERSION')",
        ))
        .get_result(connection.lock().connection())?;
    Ok(version.as_deref() == Some("V7"))
}

#[cfg(test)]
mod test {
    use crate::migrations::*;
    use crate::test_db::*;
    use chrono::{NaiveDate, NaiveDateTime};
    use diesel::{RunQueryDsl, sql_query};
    use v3_04_01::V3_04_01;
    use v3_05_00::V3_05_00;

    #[derive(QueryableByName, Debug, PartialEq)]
    struct NameHsh {
        #[diesel(sql_type = diesel::sql_types::Text)]
        id: String,
        #[diesel(sql_type = diesel::sql_types::Nullable<diesel::sql_types::Text>)]
        hsh_id: Option<String>,
        #[diesel(sql_type = diesel::sql_types::Bool)]
        is_deleted: bool,
    }

    #[derive(QueryableByName)]
    struct DeletedDatetime {
        #[diesel(sql_type = diesel::sql_types::Nullable<diesel::sql_types::Timestamp>)]
        deleted_datetime: Option<NaiveDateTime>,
    }

    #[derive(QueryableByName, Debug, PartialEq)]
    struct ChangelogName {
        #[diesel(sql_type = diesel::sql_types::Text)]
        record_id: String,
        #[diesel(sql_type = diesel::sql_types::Nullable<diesel::sql_types::Integer>)]
        source_site_id: Option<i32>,
    }

    fn name(id: &str, hsh_id: Option<&str>, is_deleted: bool) -> NameHsh {
        NameHsh {
            id: id.to_string(),
            hsh_id: hsh_id.map(str::to_string),
            is_deleted,
        }
    }

    fn logged(record_id: &str, source_site_id: i32) -> ChangelogName {
        ChangelogName {
            record_id: record_id.to_string(),
            source_site_id: Some(source_site_id),
        }
    }

    /// Migrates a database holding names and legacy records for them in `sync_buffer`, on a
    /// site whose central server has `central_site_id` and that syncs over `sync_version`.
    /// Returns the names and the changelog rows for names.
    async fn migrate_names(
        db_name: &str,
        central_site_id: Option<i32>,
        sync_version: &str,
    ) -> (StorageConnection, Vec<NameHsh>, Vec<ChangelogName>) {
        let SetupResult { connection, .. } = setup_test(SetupOption {
            db_name,
            version: Some(V3_04_01.version()),
            ..Default::default()
        })
        .await;

        let run = |statement: &str| {
            sql_query(statement)
                .execute(connection.lock().connection())
                .unwrap()
        };
        for (id, r#type, is_customer, is_supplier) in [
            ("linked", "FACILITY", true, true),
            ("merged_away", "FACILITY", true, true),
            ("merged_away_customer", "FACILITY", true, false),
            ("deleted_patient", "PATIENT", false, false),
            ("from_v7", "FACILITY", true, true),
            ("already_deleted", "FACILITY", true, true),
        ] {
            run(&format!(
                "INSERT INTO name (id, type, is_customer, is_supplier, code, name) VALUES ('{id}', '{type}', {is_customer}, {is_supplier}, '{id}', '{id}');"
            ));
        }
        run(
            "UPDATE name SET deleted_datetime = '2025-06-01 00:00:00' WHERE id = 'already_deleted';",
        );
        // Recorded by the 3.0 migration `populate_sync_version`
        run(&format!(
            "UPDATE key_value_store SET value_string = '{sync_version}' WHERE id = 'SETTINGS_SYNC_VERSION';"
        ));
        if let Some(central_site_id) = central_site_id {
            run(&format!(
                "INSERT INTO key_value_store (id, value_int) VALUES ('SETTINGS_SYNC_CENTRAL_SERVER_SITE_ID', {central_site_id});"
            ));
        }
        let buffer = |id: &str, data: &str, sync_version: &str| {
            run(&format!(
                "INSERT INTO sync_buffer (record_id, received_datetime, table_name, action, data, sync_version, is_integrated, source_site_id) VALUES ('{id}', '2026-01-01 00:00:00', 'name', 'UPSERT', '{data}', '{sync_version}', true, 1);"
            ));
        };
        // Only a name's latest record counts
        buffer(
            "linked",
            r#"{"ID":"linked","type":"facility","supplier":true,"HSH_ID":"old","is_deleted":true}"#,
            "V5_V6",
        );
        buffer(
            "linked",
            r#"{"ID":"linked","type":"facility","supplier":true,"HSH_ID":"org_1","is_deleted":false}"#,
            "V5_V6",
        );
        buffer(
            "merged_away",
            r#"{"ID":"merged_away","type":"facility","supplier":true,"HSH_ID":"org_2","is_deleted":true}"#,
            "V5_V6",
        );
        // A merged-away facility that is only a customer is marked deleted too
        buffer(
            "merged_away_customer",
            r#"{"ID":"merged_away_customer","type":"facility","customer":true,"supplier":false,"HSH_ID":"","is_deleted":true}"#,
            "V5_V6",
        );
        // Patients already read their deletion, so aren't marked here
        buffer(
            "deleted_patient",
            r#"{"ID":"deleted_patient","type":"patient","supplier":false,"is_deleted":true}"#,
            "V5_V6",
        );
        // A name deleted before keeps the time it was deleted
        buffer(
            "already_deleted",
            r#"{"ID":"already_deleted","type":"facility","supplier":true,"HSH_ID":"","is_deleted":true}"#,
            "V5_V6",
        );
        // A v7 record isn't in legacy mSupply's shape
        buffer(
            "from_v7",
            r#"{"id":"from_v7","HSH_ID":"org_3","supplier":true,"is_deleted":true}"#,
            "V7",
        );

        migrate(
            &connection,
            Some(V3_05_00.version()),
            MigrationConfig::default(),
        )
        .unwrap();

        let names: Vec<NameHsh> = sql_query(
            "SELECT id, hsh_id, deleted_datetime IS NOT NULL AS is_deleted FROM name ORDER BY id",
        )
        .load(connection.lock().connection())
        .unwrap();
        let changelog: Vec<ChangelogName> = sql_query(
            "SELECT record_id, source_site_id FROM changelog WHERE table_name = 'name' ORDER BY record_id",
        )
        .load(connection.lock().connection())
        .unwrap();
        (connection, names, changelog)
    }

    #[actix_rt::test]
    async fn migration_add_name_hsh_id() {
        let (connection, names, changelog) =
            migrate_names("migration_add_name_hsh_id", Some(9), "V5_V6").await;

        assert_eq!(
            names,
            vec![
                name("already_deleted", None, true),
                name("deleted_patient", None, false),
                name("from_v7", None, false),
                name("linked", Some("org_1"), false),
                name("merged_away", Some("org_2"), true),
                name("merged_away_customer", None, true),
            ]
        );
        let already_deleted: Vec<DeletedDatetime> =
            sql_query("SELECT deleted_datetime FROM name WHERE id = 'already_deleted'")
                .load(connection.lock().connection())
                .unwrap();
        assert_eq!(
            already_deleted[0].deleted_datetime,
            NaiveDate::from_ymd_opt(2025, 6, 1)
                .unwrap()
                .and_hms_opt(0, 0, 0)
        );

        // Only the names changed are logged, stamped with the central server's site id, so
        // remotes pull them and none pushes them back
        assert_eq!(
            changelog,
            vec![
                logged("linked", 9),
                logged("merged_away", 9),
                logged("merged_away_customer", 9),
            ]
        );
    }

    /// Without a central server site id, the changelog rows are stamped 0
    #[actix_rt::test]
    async fn migration_add_name_hsh_id_without_central_site_id() {
        let (_, _, changelog) = migrate_names(
            "migration_add_name_hsh_id_without_central_site_id",
            None,
            "V5_V6",
        )
        .await;

        assert_eq!(
            changelog,
            vec![
                logged("linked", 0),
                logged("merged_away", 0),
                logged("merged_away_customer", 0),
            ]
        );
    }

    /// A site on v7 adds the column but fills nothing in: its legacy records may be stale, and
    /// central's changelog rows bring it the values
    #[actix_rt::test]
    async fn migration_add_name_hsh_id_on_v7() {
        let (_, names, changelog) =
            migrate_names("migration_add_name_hsh_id_on_v7", Some(9), "V7").await;

        assert_eq!(
            names,
            vec![
                name("already_deleted", None, true),
                name("deleted_patient", None, false),
                name("from_v7", None, false),
                name("linked", None, false),
                name("merged_away", None, false),
                name("merged_away_customer", None, false),
            ]
        );
        assert_eq!(changelog, vec![]);
    }
}
