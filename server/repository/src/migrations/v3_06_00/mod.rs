use super::{Migration, MigrationFragment, version::Version};
use crate::StorageConnection;

mod add_site_token_index;
mod add_stock_line_store_item_index;

pub(crate) struct V3_06_00;

impl Migration for V3_06_00 {
    fn version(&self) -> Version {
        Version::from_str("3.6.0")
    }

    fn migrate(&self, _connection: &StorageConnection) -> anyhow::Result<()> {
        Ok(())
    }

    fn migrate_fragments(&self) -> Vec<Box<dyn MigrationFragment>> {
        vec![
            Box::new(add_site_token_index::Migrate),
            Box::new(add_stock_line_store_item_index::Migrate),
        ]
    }
}

#[cfg(test)]
mod test {
    #[actix_rt::test]
    async fn migration_3_06_00() {
        use crate::migrations::*;
        use crate::test_db::*;
        use v3_05_01::V3_05_01;
        use v3_06_00::V3_06_00;

        let previous_version = V3_05_01.version();
        let version = V3_06_00.version();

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
