use crate::migrations::*;
use diesel::{
    prelude::*,
    sql_query,
    sql_types::{Integer, Text, Timestamp},
};

/// Adds the HSH organisation id to names, and fills it in from each name's latest record from
/// legacy mSupply in `sync_buffer`. Also marks deleted the suppliers legacy mSupply has deleted
/// (it does so when merging one supplier into another), which names didn't read before.
/// Copying from `sync_buffer` finishes before the server starts, so HSH can't see a supplier
/// as unlinked, or a merged-away supplier as live, while sync catches up.
///
/// Each name changed gets a changelog row, so remotes get its id and deleted mark too. A
/// merged-away supplier doesn't change again in legacy mSupply, so without one, remotes would
/// keep it live for good. The row is stamped with the central server's site id, as
/// `prescription_request_occupation_prominent` does: remotes pull it from central, no remote
/// pushes it, and central doesn't send it back to legacy mSupply.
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

        // Records from legacy mSupply (and from v5 and v6 sites) are kept in its row shape.
        // `sync_buffer` keeps every version of every record, and on a central server most are
        // patients', so only each non-patient name's latest record is read. Patients carry no
        // HSH link and their deletions aren't read here.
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

                let is_true =
                    |key: &str| legacy.get(key).and_then(|value| value.as_bool()) == Some(true);
                let is_patient =
                    legacy.get("type").and_then(|value| value.as_str()) == Some("patient");
                if !is_patient && is_true("supplier") && is_true("is_deleted") {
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

    #[actix_rt::test]
    async fn migration_add_name_hsh_id() {
        let SetupResult { connection, .. } = setup_test(SetupOption {
            db_name: "migration_add_name_hsh_id",
            version: Some(V3_04_01.version()),
            ..Default::default()
        })
        .await;

        let run = |statement: &str| {
            sql_query(statement)
                .execute(connection.lock().connection())
                .unwrap()
        };
        for (id, r#type, is_supplier) in [
            ("linked", "FACILITY", true),
            ("merged_away", "FACILITY", true),
            ("deleted_customer", "FACILITY", false),
            ("deleted_patient", "PATIENT", false),
            ("from_v7", "FACILITY", true),
            ("already_deleted", "FACILITY", true),
        ] {
            run(&format!(
                "INSERT INTO name (id, type, is_customer, is_supplier, code, name) VALUES ('{id}', '{type}', true, {is_supplier}, '{id}', '{id}');"
            ));
        }
        run(
            "UPDATE name SET deleted_datetime = '2025-06-01 00:00:00' WHERE id = 'already_deleted';",
        );
        run(
            "INSERT INTO key_value_store (id, value_int) VALUES ('SETTINGS_SYNC_CENTRAL_SERVER_SITE_ID', 9);",
        );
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
        // Deleted customers and patients aren't marked here
        buffer(
            "deleted_customer",
            r#"{"ID":"deleted_customer","type":"facility","supplier":false,"HSH_ID":"","is_deleted":true}"#,
            "V5_V6",
        );
        buffer(
            "deleted_patient",
            r#"{"ID":"deleted_patient","type":"patient","supplier":false,"is_deleted":true}"#,
            "V5_V6",
        );
        // A supplier deleted before keeps the time it was deleted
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
        let name = |id: &str, hsh_id: Option<&str>, is_deleted: bool| NameHsh {
            id: id.to_string(),
            hsh_id: hsh_id.map(str::to_string),
            is_deleted,
        };
        assert_eq!(
            names,
            vec![
                name("already_deleted", None, true),
                name("deleted_customer", None, false),
                name("deleted_patient", None, false),
                name("from_v7", None, false),
                name("linked", Some("org_1"), false),
                name("merged_away", Some("org_2"), true),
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
        let changelog: Vec<ChangelogName> = sql_query(
            "SELECT record_id, source_site_id FROM changelog WHERE table_name = 'name' ORDER BY record_id",
        )
        .load(connection.lock().connection())
        .unwrap();
        assert_eq!(
            changelog,
            vec![
                ChangelogName {
                    record_id: "linked".to_string(),
                    source_site_id: Some(9),
                },
                ChangelogName {
                    record_id: "merged_away".to_string(),
                    source_site_id: Some(9),
                },
            ]
        );
    }
}
