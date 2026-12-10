use super::{Migration, MigrationFragment, version::Version};
use crate::StorageConnection;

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
}
