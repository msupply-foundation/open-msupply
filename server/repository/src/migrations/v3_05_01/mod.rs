use super::{Migration, MigrationFragment, version::Version};
use crate::StorageConnection;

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
}
