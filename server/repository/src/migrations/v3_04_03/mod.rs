use super::{Migration, MigrationFragment, version::Version};
use crate::StorageConnection;

mod add_sync_buffer_table_name_index;
mod legacy_deletes_on_v7_remote;
mod requeue_failed_legacy_parent_deletes;
mod requeue_failed_line_deletes;

pub(crate) struct V3_04_03;

impl Migration for V3_04_03 {
    fn version(&self) -> Version {
        Version::from_str("3.4.3")
    }

    fn migrate(&self, _connection: &StorageConnection) -> anyhow::Result<()> {
        Ok(())
    }

    // The 3.3.4 fragments again: a database already on 3.4.0 or later skips 3.3.4's.
    fn migrate_fragments(&self) -> Vec<Box<dyn MigrationFragment>> {
        vec![
            Box::new(add_sync_buffer_table_name_index::Migrate),
            Box::new(requeue_failed_legacy_parent_deletes::Migrate),
            Box::new(requeue_failed_line_deletes::Migrate),
        ]
    }
}

#[cfg(test)]
mod test {
    #[actix_rt::test]
    async fn migration_3_04_03() {
        use crate::migrations::*;
        use crate::test_db::*;
        use v3_04_02::V3_04_02;
        use v3_04_03::V3_04_03;

        let previous_version = V3_04_02.version();
        let version = V3_04_03.version();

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

    /// A database already past 3.3.4 when it upgrades never ran 3.3.4's fragments, so
    /// 3.4.3's copies do the work.
    #[actix_rt::test]
    async fn copies_run_on_a_database_that_skipped_3_3_4() {
        use crate::migrations::*;
        use crate::test_db::*;
        use diesel::{connection::SimpleConnection, prelude::*, sql_types::Integer};
        use v3_04_02::V3_04_02;
        use v3_04_03::V3_04_03;

        let SetupResult { connection, .. } = setup_test(SetupOption {
            db_name: "migration_3_04_03_after_skipping_3_3_4",
            version: Some(V3_04_02.version()),
            ..Default::default()
        })
        .await;

        // Test databases run 3.3.4 on the way to 3.4.2. On an empty database that only
        // logs its fragments, so remove those to get a database that never ran it. Then
        // add one failed delete for each copy.
        connection
            .lock()
            .connection()
            .batch_execute(
                "DELETE FROM migration_fragment_log WHERE version_and_identifier LIKE '3.3.4-%'; \
                 INSERT INTO sync_buffer (cursor, record_id, received_datetime, integration_datetime, integration_result, integration_error, table_name, action, data, sync_version, source_site_id, is_integrated) VALUES \
                 (1, 'invoice', '2026-01-01 00:00:00', '2026-01-01 00:00:01', 'ERROR', 'error', 'transact', 'DELETE', '{}', 'V5_V6', 1, TRUE), \
                 (2, 'line', '2026-01-01 00:00:00', '2026-01-01 00:00:01', 'ERROR', 'error', 'requisition_line', 'DELETE', '{}', 'V5_V6', 1, TRUE);",
            )
            .unwrap();

        migrate(
            &connection,
            Some(V3_04_03.version()),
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
