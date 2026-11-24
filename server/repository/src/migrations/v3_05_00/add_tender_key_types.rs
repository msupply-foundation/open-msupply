use crate::migrations::*;

pub(crate) struct Migrate;

impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "add_tender_key_types"
    }

    fn migrate(&self, connection: &StorageConnection) -> anyhow::Result<()> {
        if cfg!(feature = "postgres") {
            sql!(
                connection,
                r#"
                    ALTER TYPE key_type ADD VALUE IF NOT EXISTS 'SETTINGS_HSH';
                    ALTER TYPE key_type ADD VALUE IF NOT EXISTS 'TENDER_PERMISSION_MAP_APPLIED';
                "#
            )?;
        }

        Ok(())
    }
}
