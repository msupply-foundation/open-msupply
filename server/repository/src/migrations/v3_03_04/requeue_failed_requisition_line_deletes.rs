use crate::migrations::*;

pub(crate) struct Migrate;

impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "requeue_failed_requisition_line_deletes"
    }

    /// Move the failed deletes of requisition lines back to pending, so the next integration
    /// applies them. They failed because the delete was run against a view, and integrated
    /// rows are never retried.
    ///
    /// A v7 delete of a requisition then failed on the lines still there, so those go back
    /// to pending too. The legacy ones are left to `requeue_failed_legacy_parent_deletes`.
    ///
    /// Only a delete that is still the latest buffer row for its record, so a record that
    /// was sent again after its delete failed is left alone.
    ///
    /// The reference id is cleared, so a v7 row pulled by a store move is picked up by the
    /// main sync.
    fn migrate(&self, connection: &StorageConnection) -> anyhow::Result<()> {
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
                            WHERE table_name IN ('requisition_line', 'requisition')
                            GROUP BY table_name, record_id
                            HAVING MAX(cursor) = MAX(
                                CASE WHEN action = 'DELETE'
                                        AND integration_result = 'ERROR'
                                        AND (table_name = 'requisition_line'
                                            OR sync_version = 'V7')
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
            reference_id -> Nullable<Text>,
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

    /// The failed deletes of requisition lines, and the failed v7 deletes of requisitions,
    /// that are still their record's latest row go back to pending, with no reference id;
    /// everything else stays integrated.
    #[actix_rt::test]
    async fn requeues_failed_requisition_line_deletes() {
        let SetupResult { connection, .. } = setup_test(SetupOption {
            db_name: "migration_requeue_failed_requisition_line_deletes",
            version: Some(V3_03_04.version()),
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

        // Run on its own, as other migrations of this version requeue rows too
        super::Migrate.migrate(&connection).unwrap();

        assert_eq!(pending(&connection), vec![(1, None), (2, None), (3, None)]);
    }
}
