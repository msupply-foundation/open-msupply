use super::{Migration, MigrationFragment, version::Version};
use crate::StorageConnection;

mod add_sync_buffer_table_name_index;
mod legacy_deletes_on_v7_remote;
mod requeue_failed_legacy_parent_deletes;
mod requeue_failed_line_deletes;
mod seed_sync_push_request_skipped_by_v6;
mod stamp_stock_relocations_written_on_2x;

pub(crate) struct V3_05_01;

impl Migration for V3_05_01 {
    fn version(&self) -> Version {
        Version::from_str("3.5.1")
    }

    fn migrate(&self, _connection: &StorageConnection) -> anyhow::Result<()> {
        Ok(())
    }

    fn migrate_fragments(&self) -> Vec<Box<dyn MigrationFragment>> {
        vec![
            // 3.3.4's and 3.4.3's index again, first because later fragments filter
            // `sync_buffer` by `table_name`: a database already on 3.5.0 skips both.
            Box::new(add_sync_buffer_table_name_index::Migrate),
            Box::new(stamp_stock_relocations_written_on_2x::Migrate),
            Box::new(seed_sync_push_request_skipped_by_v6::Migrate),
            // The 3.3.4 fragments again: a database already on 3.5.0 skips 3.3.4's.
            Box::new(requeue_failed_legacy_parent_deletes::Migrate),
            Box::new(requeue_failed_line_deletes::Migrate),
        ]
    }
}

#[cfg(test)]
mod test {
    #[actix_rt::test]
    async fn migration_3_05_01() {
        use crate::migrations::*;
        use crate::test_db::*;
        use v3_05_00::V3_05_00;
        use v3_05_01::V3_05_01;

        let previous_version = V3_05_00.version();
        let version = V3_05_01.version();

        let SetupResult { connection, .. } = setup_test(SetupOption {
            db_name: &format!("migration_{version}"),
            version: Some(previous_version.clone()),
            ..Default::default()
        })
        .await;

        // Run this migration
        migrate(
            &connection,
            Some(version.clone()),
            MigrationConfig::default(),
        )
        .unwrap();
        assert_eq!(get_database_version(&connection), version);
    }

    /// A database already past 3.4.3 when it upgrades never ran 3.3.4's or 3.4.3's
    /// fragments, so 3.5.1's copies do the work.
    #[actix_rt::test]
    async fn copies_run_on_a_database_that_skipped_3_3_4_and_3_4_3() {
        use crate::migrations::*;
        use crate::test_db::*;
        use diesel::{connection::SimpleConnection, prelude::*, sql_types::Integer};
        use v3_05_00::V3_05_00;
        use v3_05_01::V3_05_01;

        let SetupResult { connection, .. } = setup_test(SetupOption {
            db_name: "migration_3_05_01_after_skipping_3_3_4_and_3_4_3",
            version: Some(V3_05_00.version()),
            ..Default::default()
        })
        .await;

        // Test databases run 3.3.4 and 3.4.3 on the way to 3.5.0. On an empty database
        // that only logs their fragments, so remove those to get a database that never ran
        // them. Then add one failed delete for each copy.
        connection
            .lock()
            .connection()
            .batch_execute(
                "DELETE FROM migration_fragment_log \
                    WHERE version_and_identifier LIKE '3.3.4-%' \
                    OR version_and_identifier LIKE '3.4.3-%'; \
                 INSERT INTO sync_buffer (cursor, record_id, received_datetime, integration_datetime, integration_result, integration_error, table_name, action, data, sync_version, source_site_id, is_integrated) VALUES \
                 (1, 'invoice', '2026-01-01 00:00:00', '2026-01-01 00:00:01', 'ERROR', 'error', 'transact', 'DELETE', '{}', 'V5_V6', 1, TRUE), \
                 (2, 'line', '2026-01-01 00:00:00', '2026-01-01 00:00:01', 'ERROR', 'error', 'requisition_line', 'DELETE', '{}', 'V5_V6', 1, TRUE);",
            )
            .unwrap();

        migrate(
            &connection,
            Some(V3_05_01.version()),
            MigrationConfig::default(),
        )
        .unwrap();

        #[derive(QueryableByName)]
        struct Cursor {
            #[diesel(sql_type = Integer)]
            cursor: i32,
        }
        let pending: Vec<i32> = diesel::sql_query(
            "SELECT cursor FROM sync_buffer WHERE is_integrated = FALSE ORDER BY cursor",
        )
        .load::<Cursor>(connection.lock().connection())
        .unwrap()
        .into_iter()
        .map(|row| row.cursor)
        .collect();
        assert_eq!(pending, vec![1, 2], "the failed deletes were not requeued");
    }
}
