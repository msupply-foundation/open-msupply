use crate::migrations::*;

pub(crate) struct Migrate;

impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "requeue_failed_legacy_parent_deletes"
    }

    /// Move the failed legacy (v5/v6) deletes of invoices, purchase orders, purchase order
    /// lines, requisitions and VVM statuses back to pending, so the next integration applies
    /// them. They failed because they were applied before the deletes of the records that
    /// point at them, and integrated rows are never retried.
    ///
    /// Only a delete that is still the latest buffer row for its record, so a record that
    /// was sent again after its delete failed is left alone.
    fn migrate(&self, connection: &StorageConnection) -> anyhow::Result<()> {
        sql!(
            connection,
            r#"
                UPDATE sync_buffer
                    SET is_integrated = FALSE,
                        integration_started_datetime = NULL,
                        integration_datetime = NULL,
                        integration_result = NULL,
                        integration_error = NULL
                    WHERE cursor IN (
                        SELECT MAX(cursor) FROM sync_buffer
                            WHERE table_name IN (
                                'transact',
                                'purchase_order',
                                'purchase_order_line',
                                'requisition',
                                'vaccine_vial_monitor_status'
                            )
                            GROUP BY table_name, record_id
                            HAVING MAX(cursor) = MAX(
                                CASE WHEN action = 'DELETE'
                                        AND sync_version = 'V5_V6'
                                        AND integration_result = 'ERROR'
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
        migrations::{v3_03_04::V3_03_04, *},
        test_db::*,
    };
    use diesel::{prelude::*, sql_query, RunQueryDsl};

    table! {
        sync_buffer (cursor) {
            cursor -> Integer,
            is_integrated -> Bool,
        }
    }

    /// An integrated buffer row with the given result.
    fn insert_row(
        connection: &StorageConnection,
        cursor: i32,
        (table_name, record_id, action): (&str, &str, &str),
        sync_version: &str,
        result: &str,
    ) {
        sql_query(format!(
            "INSERT INTO sync_buffer (cursor, record_id, received_datetime, integration_datetime, integration_result, integration_error, table_name, action, data, sync_version, source_site_id, is_integrated) \
             VALUES ({cursor}, '{record_id}', '2026-01-01 00:00:00', '2026-01-01 00:00:01', '{result}', 'error', '{table_name}', '{action}', '{{}}', '{sync_version}', 1, TRUE);"
        ))
        .execute(connection.lock().connection())
        .unwrap();
    }

    fn pending(connection: &StorageConnection) -> Vec<i32> {
        sync_buffer::table
            .filter(sync_buffer::is_integrated.eq(false))
            .select(sync_buffer::cursor)
            .order(sync_buffer::cursor)
            .load(connection.lock().connection())
            .unwrap()
    }

    /// The failed legacy deletes of the five tables that are still their record's latest
    /// row go back to pending; everything else stays integrated.
    #[actix_rt::test]
    async fn requeues_failed_legacy_parent_deletes() {
        let SetupResult { connection, .. } = setup_test(SetupOption {
            db_name: "migration_requeue_failed_legacy_parent_deletes",
            version: Some(V3_03_04.version()),
            ..Default::default()
        })
        .await;

        let delete = |table_name, id| (table_name, id, "DELETE");
        let tables = [
            "transact",
            "purchase_order",
            "purchase_order_line",
            "requisition",
            "vaccine_vial_monitor_status",
        ];
        for (cursor, table_name) in (1..).zip(tables) {
            insert_row(
                &connection,
                cursor,
                delete(table_name, "a"),
                "V5_V6",
                "ERROR",
            );
        }
        // Sent again after its delete failed: the delete stays put
        insert_row(&connection, 6, delete("transact", "b"), "V5_V6", "ERROR");
        insert_row(
            &connection,
            7,
            ("transact", "b", "UPSERT"),
            "V5_V6",
            "SUCCESS",
        );
        // A v7 delete, another table, a delete that worked, an ignored delete and a failed
        // upsert
        insert_row(&connection, 8, delete("requisition", "c"), "V7", "ERROR");
        insert_row(&connection, 9, delete("trans_line", "d"), "V5_V6", "ERROR");
        insert_row(&connection, 10, delete("transact", "e"), "V5_V6", "SUCCESS");
        insert_row(&connection, 11, delete("transact", "f"), "V5_V6", "IGNORED");
        insert_row(
            &connection,
            12,
            ("transact", "g", "UPSERT"),
            "V5_V6",
            "ERROR",
        );

        // Run on its own, as other migrations of this version requeue rows too
        super::Migrate.migrate(&connection).unwrap();

        assert_eq!(pending(&connection), vec![1, 2, 3, 4, 5]);
    }
}
