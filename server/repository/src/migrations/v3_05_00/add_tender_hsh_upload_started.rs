use crate::migrations::*;

/// Records when a tender's upload to Health Supply Hub started: from then on part of it may be on
/// HSH, so what HSH holds can't be corrected and the tender is held as it is
/// (spec/procurement/data.md § tender, spec/procurement/hsh/rules.md § what HSH locks).
pub(crate) struct Migrate;

impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "add_tender_hsh_upload_started"
    }

    fn migrate(&self, connection: &StorageConnection) -> anyhow::Result<()> {
        sql!(
            connection,
            r#"
                ALTER TABLE tender ADD COLUMN hsh_upload_started_datetime {DATETIME};
            "#
        )?;
        Ok(())
    }
}
