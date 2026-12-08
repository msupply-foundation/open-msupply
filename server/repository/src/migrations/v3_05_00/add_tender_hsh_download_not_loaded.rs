use crate::migrations::*;

pub(crate) struct Migrate;

impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "add_tender_hsh_download_not_loaded"
    }

    /// What the tender's latest download from Health Supply Hub couldn't load, or loaded without
    /// a detail, so the Source tab lists it until a later download no longer finds it. The
    /// tender table never leaves the central server, so nothing syncs.
    fn migrate(&self, connection: &StorageConnection) -> anyhow::Result<()> {
        sql!(
            connection,
            r#"
                ALTER TABLE tender ADD COLUMN hsh_download_not_loaded TEXT;
            "#
        )?;
        Ok(())
    }
}
