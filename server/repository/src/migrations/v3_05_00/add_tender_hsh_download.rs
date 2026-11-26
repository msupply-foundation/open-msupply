use crate::migrations::*;

/// Marks the quotes and documents a download from Health Supply Hub brought, by HSH's own ids,
/// and adds the activity log event for a download (spec/procurement/data.md § tender_quote,
/// § tender_document; spec/procurement/hsh/data.md § activity_log). A second download skips a
/// quote line or file it already has. Each id is unique across the whole table, not only within
/// its tender: HSH's ids are its own, and a quote line or file belongs to one tender on HSH.
pub(crate) struct Migrate;

impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "add_tender_hsh_download"
    }

    fn migrate(&self, connection: &StorageConnection) -> anyhow::Result<()> {
        sql!(
            connection,
            r#"
                ALTER TABLE tender_quote ADD COLUMN hsh_quote_line_id TEXT;
                CREATE UNIQUE INDEX index_tender_quote_hsh_quote_line_id
                    ON tender_quote (hsh_quote_line_id);
                ALTER TABLE tender_document ADD COLUMN hsh_file_id TEXT;
                CREATE UNIQUE INDEX index_tender_document_hsh_file_id
                    ON tender_document (hsh_file_id);
            "#
        )?;

        if cfg!(feature = "postgres") {
            sql!(
                connection,
                r#"
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_QUOTES_DOWNLOADED_FROM_HSH';
                "#
            )?;
        }

        Ok(())
    }
}
