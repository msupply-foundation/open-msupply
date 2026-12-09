use crate::migrations::*;

pub(crate) struct Migrate;

impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "send_warnings_to_v7_sites"
    }

    /// Warnings had no changelog rows, so v7 sites never got them and their item warnings
    /// failed the foreign key. For central: log the warnings, then the item warnings again
    /// (on a site the rows carry central's id, so nothing pushes them). For a v7 site
    /// upgraded after central, which won't be sent its failed item warnings again: move
    /// them back to pending, so the next sync saves them after their warnings.
    fn migrate(&self, connection: &StorageConnection) -> anyhow::Result<()> {
        for table in ["warning", "item_warning_join"] {
            sql!(
                connection,
                r#"
                INSERT INTO changelog (table_name, record_id, row_action, source_site_id)
                SELECT '{table}', t.id, 'UPSERT',
                    COALESCE(
                        (SELECT value_int FROM key_value_store WHERE id = 'SETTINGS_SYNC_CENTRAL_SERVER_SITE_ID'),
                        0
                    )
                FROM {table} t;
                "#
            )?;
        }

        sql!(
            connection,
            r#"
            UPDATE sync_buffer
                SET is_integrated = FALSE,
                    integration_started_datetime = NULL,
                    integration_datetime = NULL,
                    integration_result = NULL,
                    integration_error = NULL,
                    reference_id = NULL
                WHERE is_integrated = TRUE
                    AND integration_result = 'ERROR'
                    AND action <> 'DELETE'
                    AND cursor IN (
                        SELECT MAX(cursor) FROM sync_buffer
                            WHERE table_name = 'item_warning_join'
                                AND sync_version = 'V7'
                                AND source_site_id = (
                                    SELECT value_int FROM key_value_store
                                        WHERE id = 'SETTINGS_SYNC_CENTRAL_SERVER_SITE_ID'
                                )
                            GROUP BY record_id
                    );
            "#
        )?;

        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use crate::{
        migrations::{v3_04_02::V3_04_02, v3_05_00::V3_05_00, *},
        test_db::*,
    };
    use diesel::{RunQueryDsl, connection::SimpleConnection, prelude::*};

    table! {
        changelog (cursor) {
            cursor -> BigInt,
            table_name -> Text,
            record_id -> Text,
            row_action -> Text,
            source_site_id -> Nullable<Integer>,
        }
    }

    table! {
        sync_buffer (cursor) {
            cursor -> Integer,
            record_id -> Text,
            is_integrated -> Bool,
            integration_error -> Nullable<Text>,
            reference_id -> Nullable<Text>,
        }
    }

    #[actix_rt::test]
    async fn test_send_warnings_to_v7_sites() {
        let SetupResult { connection, .. } = setup_test(SetupOption {
            db_name: "migration_send_warnings_to_v7_sites",
            version: Some(V3_04_02.version()),
            ..Default::default()
        })
        .await;

        // A warning synced from legacy central, and the item warning that points at it,
        // whose changelog row central already sent. Then a v7 site's buffer: item warnings
        // from central (site 42) that failed, one later saved, one from another site and
        // one over v5/v6.
        connection
            .lock()
            .connection()
            .batch_execute(
                r#"
                INSERT INTO key_value_store (id, value_int) VALUES
                    ('SETTINGS_SYNC_CENTRAL_SERVER_SITE_ID', 42);
                INSERT INTO item (id, name, code, default_pack_size, type, legacy_record) VALUES
                    ('item_a', 'Item A', 'A', 1, 'STOCK', '');
                INSERT INTO item_link (id, item_id) VALUES ('item_a', 'item_a');
                INSERT INTO warning (id, warning_text, code) VALUES
                    ('warning_a', 'Avoid alcohol', 'ALC');
                INSERT INTO item_warning_join (id, item_link_id, warning_id, priority) VALUES
                    ('item_warning_a', 'item_a', 'warning_a', true);
                INSERT INTO changelog (table_name, record_id, row_action, source_site_id) VALUES
                    ('item_warning_join', 'item_warning_a', 'UPSERT', 42);

                INSERT INTO sync_buffer (cursor, record_id, received_datetime, integration_datetime,
                    integration_result, integration_error, table_name, action, data, sync_version,
                    source_site_id, reference_id, is_integrated) VALUES
                    (1, 'failed', '2026-01-01 00:00:00', '2026-01-01 00:00:00',
                        'ERROR', 'fk', 'item_warning_join', 'UPSERT', '{}', 'V7', 42, 'request', TRUE),
                    (2, 'saved_later', '2026-01-01 00:00:00', '2026-01-01 00:00:00',
                        'ERROR', 'fk', 'item_warning_join', 'UPSERT', '{}', 'V7', 42, NULL, TRUE),
                    (3, 'saved_later', '2026-01-02 00:00:00', '2026-01-02 00:00:00',
                        'SUCCESS', NULL, 'item_warning_join', 'UPSERT', '{}', 'V7', 42, NULL, TRUE),
                    (4, 'other_site', '2026-01-01 00:00:00', '2026-01-01 00:00:00',
                        'ERROR', 'fk', 'item_warning_join', 'UPSERT', '{}', 'V7', 7, NULL, TRUE),
                    (5, 'over_v6', '2026-01-01 00:00:00', '2026-01-01 00:00:00',
                        'ERROR', 'fk', 'item_warning_join', 'UPSERT', '{}', 'V5_V6', 42, NULL, TRUE);
                "#,
            )
            .unwrap();

        migrate(
            &connection,
            Some(V3_05_00.version()),
            MigrationConfig::default(),
        )
        .unwrap();

        let rows = changelog::table
            .filter(changelog::table_name.eq_any(["warning", "item_warning_join"]))
            .order(changelog::cursor)
            .select((
                changelog::table_name,
                changelog::record_id,
                changelog::row_action,
                changelog::source_site_id,
            ))
            .load::<(String, String, String, Option<i32>)>(connection.lock().connection())
            .unwrap();
        let row = |table: &str, id: &str| {
            (
                table.to_string(),
                id.to_string(),
                "UPSERT".to_string(),
                Some(42),
            )
        };
        // The warning is logged, then the item warning again, after it
        assert_eq!(
            rows,
            vec![
                row("item_warning_join", "item_warning_a"),
                row("warning", "warning_a"),
                row("item_warning_join", "item_warning_a"),
            ]
        );

        let buffer = sync_buffer::table
            .order(sync_buffer::cursor)
            .select((
                sync_buffer::cursor,
                sync_buffer::is_integrated,
                sync_buffer::integration_error,
                sync_buffer::reference_id,
            ))
            .load::<(i32, bool, Option<String>, Option<String>)>(connection.lock().connection())
            .unwrap();
        let failed = |cursor: i32, reference_id: Option<&str>| {
            (
                cursor,
                true,
                Some("fk".to_string()),
                reference_id.map(str::to_string),
            )
        };
        // Only the item warning from central whose newest row failed goes back to pending
        assert_eq!(
            buffer,
            vec![
                (1, false, None, None),
                failed(2, None),
                (3, true, None, None),
                failed(4, None),
                failed(5, None),
            ]
        );
    }
}
