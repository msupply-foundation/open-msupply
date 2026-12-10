use super::legacy_deletes_on_v7_remote::{
    LegacyDelete, is_v7_remote, rewrite_failed_legacy_deletes_as_v7,
};
use crate::migrations::*;

pub(crate) struct Migrate;

const REQUISITION_LINE: LegacyDelete = LegacyDelete {
    legacy_table: "requisition_line",
    table: "requisition_line",
    store_id: "SELECT r.store_id FROM requisition_line rl
        JOIN requisition r ON r.id = rl.requisition_id
        WHERE rl.id = sync_buffer.record_id",
    transfer_store_id: "SELECT s.id FROM requisition_line rl
        JOIN requisition r ON r.id = rl.requisition_id
        JOIN name_link requisition_name_link ON requisition_name_link.id = r.name_link_id
        JOIN name_link store_name_link ON store_name_link.name_id = requisition_name_link.name_id
        JOIN store s ON s.name_link_id = store_name_link.id
        WHERE rl.id = sync_buffer.record_id
        ORDER BY s.is_disabled, s.id
        LIMIT 1",
    patient_id: "NULL",
};

impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "requeue_failed_line_deletes"
    }

    /// Move failed deletes of requisition lines, R&R form lines and their parents back to
    /// pending, so the next integration applies them. Integrated rows are never retried.
    ///
    /// Legacy requisition deletes are left to `requeue_failed_legacy_parent_deletes`.
    ///
    /// Only a delete that is still the latest buffer row for its record, so a record that
    /// was sent again after its delete failed is left alone.
    ///
    /// The reference id is cleared, so a v7 row pulled by a store move is picked up by the
    /// main sync.
    ///
    /// On a remote site already on v7 the failed legacy deletes are rewritten as v7 rows
    /// instead, see `rewrite_failed_legacy_deletes_as_v7`, and only v7 rows go back to
    /// pending, as nothing on a v7 site reads a pending legacy row.
    fn migrate(&self, connection: &StorageConnection) -> anyhow::Result<()> {
        let retried = if is_v7_remote(connection)? {
            rewrite_failed_legacy_deletes_as_v7(connection, &REQUISITION_LINE)?;
            "sync_version = 'V7'"
        } else {
            "(table_name IN ('requisition_line', 'rnr_form_line', 'rnr_form') OR sync_version = 'V7')"
        };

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
                    WHERE cursor IN (
                        SELECT MAX(cursor) FROM sync_buffer
                            WHERE table_name IN (
                                'requisition_line',
                                'requisition',
                                'rnr_form_line',
                                'rnr_form'
                            )
                            GROUP BY table_name, record_id
                            HAVING MAX(cursor) = MAX(
                                CASE WHEN action = 'DELETE'
                                        AND integration_result = 'ERROR'
                                        AND {retried}
                                    THEN cursor END
                            )
                    );
            "#
        )?;

        Ok(())
    }
}

#[cfg(test)]
mod test {
    use crate::{
        migrations::{v3_04_03::V3_04_03, *},
        test_db::*,
    };
    use diesel::{RunQueryDsl, connection::SimpleConnection, prelude::*, sql_query};

    table! {
        sync_buffer (cursor) {
            cursor -> Integer,
            is_integrated -> Bool,
            reference_id -> Nullable<Text>,
            sync_version -> Text,
            source_site_id -> Integer,
            store_id -> Nullable<Text>,
            transfer_store_id -> Nullable<Text>,
        }
    }

    /// An integrated buffer row with the given result.
    fn insert_row(
        connection: &StorageConnection,
        cursor: i32,
        (table_name, record_id, action): (&str, &str, &str),
        sync_version: &str,
        result: &str,
        reference_id: Option<&str>,
    ) {
        let reference_id = reference_id
            .map(|id| format!("'{id}'"))
            .unwrap_or("NULL".to_string());
        sql_query(format!(
            "INSERT INTO sync_buffer (cursor, record_id, received_datetime, integration_datetime, integration_result, integration_error, table_name, action, data, sync_version, source_site_id, reference_id, is_integrated) \
             VALUES ({cursor}, '{record_id}', '2026-01-01 00:00:00', '2026-01-01 00:00:01', '{result}', 'error', '{table_name}', '{action}', '{{}}', '{sync_version}', 1, {reference_id}, TRUE);"
        ))
        .execute(connection.lock().connection())
        .unwrap();
    }

    fn pending(connection: &StorageConnection) -> Vec<(i32, Option<String>)> {
        sync_buffer::table
            .filter(sync_buffer::is_integrated.eq(false))
            .select((sync_buffer::cursor, sync_buffer::reference_id))
            .order(sync_buffer::cursor)
            .load(connection.lock().connection())
            .unwrap()
    }

    /// Failed deletes go back to pending, with no reference id, if they are still their
    /// record's latest row. Everything else stays integrated.
    #[actix_rt::test]
    async fn requeues_failed_line_deletes() {
        let SetupResult { connection, .. } = setup_test(SetupOption {
            db_name: "migration_3_04_03_requeue_failed_line_deletes",
            version: Some(V3_04_03.version()),
            ..Default::default()
        })
        .await;

        let delete = |table_name, id| (table_name, id, "DELETE");
        let line = "requisition_line";
        insert_row(&connection, 1, delete(line, "a"), "V5_V6", "ERROR", None);
        insert_row(&connection, 2, delete(line, "b"), "V7", "ERROR", None);
        insert_row(
            &connection,
            3,
            delete("requisition", "c"),
            "V7",
            "ERROR",
            Some("store_move"),
        );
        // A legacy delete of a requisition is for `requeue_failed_legacy_parent_deletes`
        insert_row(
            &connection,
            4,
            delete("requisition", "d"),
            "V5_V6",
            "ERROR",
            None,
        );
        // Sent again after its delete failed: the delete stays put
        insert_row(&connection, 5, delete(line, "e"), "V7", "ERROR", None);
        insert_row(&connection, 6, (line, "e", "UPSERT"), "V7", "SUCCESS", None);
        // Another table, a delete that worked, an ignored delete and a failed upsert
        insert_row(
            &connection,
            7,
            delete("trans_line", "f"),
            "V5_V6",
            "ERROR",
            None,
        );
        insert_row(&connection, 8, delete(line, "g"), "V7", "SUCCESS", None);
        insert_row(&connection, 9, delete(line, "h"), "V7", "IGNORED", None);
        insert_row(
            &connection,
            10,
            (line, "i", "UPSERT"),
            "V5_V6",
            "ERROR",
            None,
        );
        // R&R form lines and forms, legacy and v7
        insert_row(
            &connection,
            11,
            delete("rnr_form_line", "j"),
            "V5_V6",
            "ERROR",
            None,
        );
        insert_row(
            &connection,
            12,
            delete("rnr_form_line", "k"),
            "V7",
            "ERROR",
            None,
        );
        insert_row(
            &connection,
            13,
            delete("rnr_form", "l"),
            "V7",
            "ERROR",
            None,
        );
        insert_row(
            &connection,
            14,
            delete("rnr_form", "m"),
            "V5_V6",
            "ERROR",
            None,
        );

        // Run on its own, as other migrations of this version requeue rows too
        super::Migrate.migrate(&connection).unwrap();

        assert_eq!(
            pending(&connection),
            vec![
                (1, None),
                (2, None),
                (3, None),
                (11, None),
                (12, None),
                (13, None),
                (14, None)
            ]
        );
    }

    /// On a remote site already on v7, the failed legacy delete of a requisition line
    /// becomes a pending v7 row with the stores of its requisition, the failed v7 deletes
    /// go back to pending, and a legacy row that can't be rewritten is left as it is.
    #[actix_rt::test]
    async fn rewrites_failed_legacy_line_deletes_as_v7_on_a_v7_remote() {
        let SetupResult { connection, .. } = setup_test(SetupOption {
            db_name: "migration_3_04_03_requeue_failed_line_deletes_v7_remote",
            version: Some(V3_04_03.version()),
            ..Default::default()
        })
        .await;

        // This site has `our_store`. The requisition belongs to `their_store` on another
        // site, with `our_store` as the other party.
        connection
            .lock()
            .connection()
            .batch_execute(
                r#"
                DELETE FROM key_value_store WHERE id = 'SETTINGS_SYNC_VERSION';
                INSERT INTO key_value_store (id, value_string) VALUES
                    ('SETTINGS_SYNC_VERSION', 'V7'),
                    ('SETTINGS_SYNC_V7_TOKEN', 'token');
                INSERT INTO key_value_store (id, value_int) VALUES
                    ('SYNC_PUSH_CURSOR_V7', 10),
                    ('SETTINGS_SYNC_CENTRAL_SERVER_SITE_ID', 2);

                INSERT INTO name (id, type, is_customer, is_supplier, code, name) VALUES
                    ('our_name', 'FACILITY', true, true, 'OUR', 'Our store'),
                    ('their_name', 'FACILITY', true, true, 'THEIR', 'Their store');
                INSERT INTO name_link (id, name_id) VALUES
                    ('our_name', 'our_name'),
                    ('their_name', 'their_name');
                -- A store merged into `our_store` keeps its row, disabled, on the same name
                INSERT INTO store (id, name_link_id, code, site_id, is_disabled) VALUES
                    ('a_merged_store', 'our_name', 'MERGED', 100, true);
                INSERT INTO store (id, name_link_id, code, site_id) VALUES
                    ('our_store', 'our_name', 'OUR', 100),
                    ('their_store', 'their_name', 'THEIR', 200);

                INSERT INTO item (id, name, code, default_pack_size, type, legacy_record) VALUES
                    ('item', 'Item', 'ITEM', 1.0, 'STOCK', '');
                INSERT INTO item_link (id, item_id) VALUES ('item', 'item');

                INSERT INTO requisition (id, name_link_id, store_id, requisition_number, type, status, created_datetime, max_months_of_stock, min_months_of_stock) VALUES
                    ('requisition', 'our_name', 'their_store', 1, 'REQUEST', 'DRAFT', '2026-01-01 00:00:00', 3.0, 1.0);
                INSERT INTO requisition_line (id, requisition_id, item_link_id, requested_quantity, suggested_quantity, supply_quantity, available_stock_on_hand, average_monthly_consumption) VALUES
                    ('line', 'requisition', 'item', 0, 0, 0, 0, 0);
                "#,
            )
            .unwrap();

        let delete = |table_name, id| (table_name, id, "DELETE");
        let line = "requisition_line";
        insert_row(&connection, 1, delete(line, "line"), "V5_V6", "ERROR", None);
        // The line is no longer here
        insert_row(&connection, 2, delete(line, "gone"), "V5_V6", "ERROR", None);
        // Failed v7 deletes go back to pending as on any other site
        insert_row(&connection, 3, delete(line, "c"), "V7", "ERROR", None);
        insert_row(
            &connection,
            4,
            delete("requisition", "d"),
            "V7",
            "ERROR",
            Some("ref"),
        );
        // Left for the migration of legacy parent deletes
        insert_row(
            &connection,
            5,
            delete("requisition", "requisition"),
            "V5_V6",
            "ERROR",
            None,
        );
        // A failed v7 delete of an R&R form line goes back to pending; a legacy one stays
        insert_row(
            &connection,
            6,
            delete("rnr_form_line", "f"),
            "V7",
            "ERROR",
            None,
        );
        insert_row(
            &connection,
            7,
            delete("rnr_form_line", "g"),
            "V5_V6",
            "ERROR",
            None,
        );

        super::Migrate.migrate(&connection).unwrap();

        assert_eq!(
            pending(&connection),
            vec![(1, None), (3, None), (4, None), (6, None)]
        );

        let rewritten: (String, i32, Option<String>, Option<String>) = sync_buffer::table
            .filter(sync_buffer::cursor.eq(1))
            .select((
                sync_buffer::sync_version,
                sync_buffer::source_site_id,
                sync_buffer::store_id,
                sync_buffer::transfer_store_id,
            ))
            .first(connection.lock().connection())
            .unwrap();
        assert_eq!(
            rewritten,
            (
                "V7".to_string(),
                2,
                Some("their_store".to_string()),
                Some("our_store".to_string())
            )
        );
    }
}
