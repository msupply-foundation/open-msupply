use super::{version::Version, Migration, MigrationFragment};
use crate::StorageConnection;

mod add_sync_buffer_table_name_index;
mod legacy_deletes_on_v7_remote;
mod requeue_failed_legacy_parent_deletes;
mod requeue_failed_line_deletes;

pub(crate) struct V3_03_04;

impl Migration for V3_03_04 {
    fn version(&self) -> Version {
        Version::from_str("3.3.4")
    }

    fn migrate(&self, _connection: &StorageConnection) -> anyhow::Result<()> {
        Ok(())
    }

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
    async fn migration_3_03_04() {
        use crate::migrations::*;
        use crate::test_db::*;
        use v3_03_01::V3_03_01;
        use v3_03_04::V3_03_04;

        let previous_version = V3_03_01.version();
        let version = V3_03_04.version();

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
