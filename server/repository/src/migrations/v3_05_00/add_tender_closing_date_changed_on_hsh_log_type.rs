use crate::migrations::*;

pub(crate) struct Migrate;

impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "add_tender_closing_date_changed_on_hsh_log_type"
    }

    /// The log entry a check of a tender on Health Supply Hub writes when it saves the closing
    /// date HSH holds. SQLite stores the enum as text.
    fn migrate(&self, connection: &StorageConnection) -> anyhow::Result<()> {
        if cfg!(feature = "postgres") {
            sql!(
                connection,
                r#"
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_CLOSING_DATE_CHANGED_ON_HSH';
                "#
            )?;
        }
        Ok(())
    }
}
