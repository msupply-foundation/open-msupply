use crate::migrations::*;
use diesel::{
    prelude::*,
    sql_query,
    sql_types::{Integer, Text},
};

/// Adds the HSH organisation id to names, and fills it in from each non-patient name's newest
/// record in `sync_buffer`. This finishes before the server starts, so HSH can't see a supplier
/// as unlinked while sync catches up.
///
/// Legacy mSupply keeps a merged-away name's `HSH_ID` and marks the name deleted, and its HSH
/// search counts a link only on a name that isn't deleted. So a name whose newest legacy record
/// is marked deleted gets no HSH id, as the name translator does. Deletion itself is left alone.
///
/// Which records are read depends on how the site syncs:
/// - The central server, and v6 remotes: legacy mSupply's records, in its row shape. Central also
///   keeps the v7 records remotes push, including any non-patient name it refused, so those
///   aren't read.
/// - v7 remotes: legacy and v7 records, the newest of either. A remote that moved from v6 to v7 has
///   older legacy records, and a v7 record from central holds `hsh_id` once central runs 3.5.
///   A remote still on 3.4 keeps that record in `sync_buffer` but drops the field, so this is
///   where it gets it. A v7 record from a 3.4 central has no `hsh_id` and leaves the name blank,
///   until central's changelog row below brings it.
///
/// Each name given an HSH id gets a changelog row, stamped with
/// `SETTINGS_SYNC_CENTRAL_SERVER_SITE_ID` (or 0 when it isn't set), as
/// `prescription_request_occupation_prominent` does.
/// - On the open mSupply central server, that key holds legacy mSupply's site id. The rows look
///   as if legacy mSupply sent them, which keeps them out of the v5 push to legacy mSupply.
/// - v7 remotes pull the rows from central.
/// - v6 remotes don't: the v6 name push skips non-patient names. Each fills in from its own
///   `sync_buffer` when it runs this migration.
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
    sync_version: String,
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

        let sync_versions = if is_v7_remote(connection)? {
            "'V5_V6', 'V7'"
        } else {
            "'V5_V6'"
        };

        // `sync_buffer` keeps every version of every record, and on a central server most are
        // patients', so only each non-patient name's newest record is read. Patients carry no
        // HSH link. A merge record is kept under a new id, so it never matches a name here.
        let latest: Vec<LatestCursor> = sql_query(format!(
            r#"
                SELECT MAX(sb.cursor) AS cursor
                FROM sync_buffer sb
                JOIN name n ON n.id = sb.record_id
                WHERE sb.table_name = 'name' AND sb.sync_version IN ({sync_versions})
                    AND n.type <> 'PATIENT'
                GROUP BY sb.record_id
            "#
        ))
        .load(connection.lock().connection())?;

        for batch in latest.chunks(BATCH_SIZE) {
            let cursors = batch
                .iter()
                .map(|latest| latest.cursor.to_string())
                .collect::<Vec<_>>()
                .join(", ");
            let rows: Vec<SyncBufferData> = sql_query(format!(
                "SELECT record_id, sync_version, data FROM sync_buffer WHERE cursor IN ({cursors})"
            ))
            .load(connection.lock().connection())?;

            for row in rows {
                let Ok(serde_json::Value::Object(record)) = serde_json::from_str(&row.data) else {
                    continue;
                };
                let hsh_id = if row.sync_version == "V7" {
                    record.get("hsh_id")
                } else {
                    let is_deleted =
                        record.get("is_deleted").and_then(|value| value.as_bool()) == Some(true);
                    record.get("HSH_ID").filter(|_| !is_deleted)
                };
                let Some(hsh_id) = hsh_id
                    .and_then(|value| value.as_str())
                    .filter(|value| !value.is_empty())
                else {
                    continue;
                };

                sql_query("UPDATE name SET hsh_id = $1 WHERE id = $2")
                    .bind::<Text, _>(hsh_id)
                    .bind::<Text, _>(&row.record_id)
                    .execute(connection.lock().connection())?;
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

        Ok(())
    }
}

/// Whether this site is a remote that syncs over v7: whether a v7 push cursor has ever been
/// written. Only the v7 remote sync client writes it, at first initialisation and on every push,
/// and the central server never runs that client. `SETTINGS_SYNC_VERSION` can't tell them apart:
/// a central server installed on 3.x stores `V7` there too.
fn is_v7_remote(connection: &StorageConnection) -> anyhow::Result<bool> {
    // A scalar subquery so that a missing row reads as null rather than NotFound. The key is an
    // inline literal because on Postgres the id column is the `key_type` enum, which does not
    // compare with a text bind parameter.
    let cursor_key: Option<i32> =
        diesel::select(diesel::dsl::sql::<diesel::sql_types::Nullable<Integer>>(
            "(SELECT 1 FROM key_value_store WHERE id = 'SYNC_PUSH_CURSOR_V7')",
        ))
        .get_result(connection.lock().connection())?;
    Ok(cursor_key.is_some())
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

    /// How the migrated site syncs: `SETTINGS_SYNC_VERSION`, and the push cursor its remote sync
    /// client wrote, if it has one.
    struct Site {
        sync_version: &'static str,
        push_cursor: Option<&'static str>,
    }

    const CENTRAL: Site = Site {
        sync_version: "V5_V6",
        push_cursor: None,
    };
    /// A central server installed on 3.x stores `V7`, as a v7 remote does
    const CENTRAL_INSTALLED_ON_3: Site = Site {
        sync_version: "V7",
        push_cursor: None,
    };
    const V6_REMOTE: Site = Site {
        sync_version: "V5_V6",
        push_cursor: Some("SYNC_PUSH_CURSOR_V6"),
    };
    const V7_REMOTE: Site = Site {
        sync_version: "V7",
        push_cursor: Some("SYNC_PUSH_CURSOR_V7"),
    };

    /// Migrates a database holding names and records for them in `sync_buffer`, on a site whose
    /// central server has `central_site_id` and that syncs as `site` says. Returns the names and
    /// the changelog rows for names.
    async fn migrate_names(
        db_name: &str,
        central_site_id: Option<i32>,
        site: Site,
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
        for (id, r#type) in [
            ("linked", "FACILITY"),
            ("merged_away", "FACILITY"),
            ("deleted_here", "FACILITY"),
            ("patient", "PATIENT"),
            ("v7_newest", "FACILITY"),
            ("v7_without_hsh_id", "FACILITY"),
            ("v7_unlinked", "FACILITY"),
        ] {
            run(&format!(
                "INSERT INTO name (id, type, is_customer, is_supplier, code, name) VALUES ('{id}', '{type}', true, true, '{id}', '{id}');"
            ));
        }
        run("UPDATE name SET deleted_datetime = '2025-06-01 00:00:00' WHERE id = 'deleted_here';");
        // Recorded by the 3.0 migration `populate_sync_version`
        run(&format!(
            "UPDATE key_value_store SET value_string = '{}' WHERE id = 'SETTINGS_SYNC_VERSION';",
            site.sync_version
        ));
        if let Some(push_cursor) = site.push_cursor {
            run(&format!(
                "INSERT INTO key_value_store (id, value_int) VALUES ('{push_cursor}', 1);"
            ));
        }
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
        let legacy = |id: &str, hsh_id: &str, is_deleted: bool| {
            buffer(
                id,
                &format!(
                    r#"{{"ID":"{id}","type":"facility","supplier":true,"HSH_ID":"{hsh_id}","is_deleted":{is_deleted}}}"#
                ),
                "V5_V6",
            )
        };
        // Only a name's newest record counts
        legacy("linked", "old", false);
        legacy("linked", "org_1", false);
        // Merged away in legacy mSupply: it keeps its HSH_ID there, marked deleted
        legacy("merged_away", "org_2", true);
        // Deleted here when the merge arrived. Its newest legacy record is from before the merge
        legacy("deleted_here", "org_4", false);
        // Patients carry no HSH link, so aren't read
        buffer(
            "patient",
            r#"{"ID":"patient","type":"patient","HSH_ID":"org_p","is_deleted":false}"#,
            "V5_V6",
        );
        // Each has a v7 record newer than its legacy one
        legacy("v7_newest", "org_3", false);
        buffer(
            "v7_newest",
            r#"{"id":"v7_newest","hsh_id":"org_3_v7"}"#,
            "V7",
        );
        // From a 3.4 central, before the column
        legacy("v7_without_hsh_id", "org_5", false);
        buffer("v7_without_hsh_id", r#"{"id":"v7_without_hsh_id"}"#, "V7");
        // Unlinked since the site moved to v7
        legacy("v7_unlinked", "org_6", false);
        buffer("v7_unlinked", r#"{"id":"v7_unlinked","hsh_id":null}"#, "V7");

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

    /// The deletion open mSupply already has is left alone
    fn assert_deleted_here_kept(connection: &StorageConnection) {
        let deleted_here: Vec<DeletedDatetime> =
            sql_query("SELECT deleted_datetime FROM name WHERE id = 'deleted_here'")
                .load(connection.lock().connection())
                .unwrap();
        assert_eq!(
            deleted_here[0].deleted_datetime,
            NaiveDate::from_ymd_opt(2025, 6, 1)
                .unwrap()
                .and_hms_opt(0, 0, 0)
        );
    }

    /// On the central server, and v6 remotes, only legacy records are read. Central keeps the v7
    /// records remotes push, including names it refused, whatever `SETTINGS_SYNC_VERSION` says
    #[actix_rt::test]
    async fn migration_add_name_hsh_id() {
        for (db_name, site) in [
            ("migration_add_name_hsh_id", CENTRAL),
            (
                "migration_add_name_hsh_id_central_installed_on_3",
                CENTRAL_INSTALLED_ON_3,
            ),
            ("migration_add_name_hsh_id_v6_remote", V6_REMOTE),
        ] {
            let (connection, names, changelog) = migrate_names(db_name, Some(9), site).await;

            assert_eq!(
                names,
                vec![
                    name("deleted_here", Some("org_4"), true),
                    name("linked", Some("org_1"), false),
                    // Not linked, and not deleted: non-patient names don't read the flag
                    name("merged_away", None, false),
                    name("patient", None, false),
                    name("v7_newest", Some("org_3"), false),
                    name("v7_unlinked", Some("org_6"), false),
                    name("v7_without_hsh_id", Some("org_5"), false),
                ],
                "{db_name}"
            );
            assert_deleted_here_kept(&connection);

            // Only the names given an id are logged, stamped with the central server's site id,
            // so remotes pull them and none pushes them back
            assert_eq!(
                changelog,
                vec![
                    logged("deleted_here", 9),
                    logged("linked", 9),
                    logged("v7_newest", 9),
                    logged("v7_unlinked", 9),
                    logged("v7_without_hsh_id", 9),
                ],
                "{db_name}"
            );
        }
    }

    /// Without a central server site id, the changelog rows are stamped 0
    #[actix_rt::test]
    async fn migration_add_name_hsh_id_without_central_site_id() {
        let (_, _, changelog) = migrate_names(
            "migration_add_name_hsh_id_without_central_site_id",
            None,
            CENTRAL,
        )
        .await;

        assert_eq!(
            changelog,
            vec![
                logged("deleted_here", 0),
                logged("linked", 0),
                logged("v7_newest", 0),
                logged("v7_unlinked", 0),
                logged("v7_without_hsh_id", 0),
            ]
        );
    }

    /// A v7 remote reads each name's newest record, legacy or v7. A v7 record without
    /// `hsh_id` came from a 3.4 central and leaves the name blank, rather than falling back to
    /// an older legacy record
    #[actix_rt::test]
    async fn migration_add_name_hsh_id_on_v7() {
        let (connection, names, changelog) =
            migrate_names("migration_add_name_hsh_id_on_v7", Some(9), V7_REMOTE).await;

        assert_eq!(
            names,
            vec![
                name("deleted_here", Some("org_4"), true),
                name("linked", Some("org_1"), false),
                name("merged_away", None, false),
                name("patient", None, false),
                name("v7_newest", Some("org_3_v7"), false),
                name("v7_unlinked", None, false),
                name("v7_without_hsh_id", None, false),
            ]
        );
        assert_deleted_here_kept(&connection);
        assert_eq!(
            changelog,
            vec![
                logged("deleted_here", 9),
                logged("linked", 9),
                logged("v7_newest", 9),
            ]
        );
    }
}
