use crate::migrations::*;

/// Records when a tender's upload to Health Supply Hub completed and who uploaded it, and adds
/// the activity log events for uploading and for a check finding the tender published
/// (spec/procurement/data.md § tender, spec/procurement/hsh/data.md § activity_log).
pub(crate) struct Migrate;

impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "add_tender_hsh_upload"
    }

    fn migrate(&self, connection: &StorageConnection) -> anyhow::Result<()> {
        sql!(
            connection,
            r#"
                ALTER TABLE tender ADD COLUMN hsh_uploaded_datetime {DATETIME};
                ALTER TABLE tender ADD COLUMN hsh_uploaded_by TEXT REFERENCES user_account(id);
            "#
        )?;

        if cfg!(feature = "postgres") {
            sql!(
                connection,
                r#"
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_UPLOADED_TO_HSH';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_PUBLISHED_ON_HSH';
                "#
            )?;
        }

        Ok(())
    }
}
