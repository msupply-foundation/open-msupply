use crate::migrations::*;

pub(crate) struct Migrate;

impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "add_tender_enum_values"
    }

    /// The Postgres enum values tenders use: their activity log entries, and the report context
    /// that tender reports run in. SQLite stores these enums as text.
    fn migrate(&self, connection: &StorageConnection) -> anyhow::Result<()> {
        if cfg!(feature = "postgres") {
            sql!(
                connection,
                r#"
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_CREATED';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_DELETED';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_CONFIRMED';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_RETURNED_TO_PLANNING';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_ADVERTISED';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_RESPONSES_RECEIVED';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_EVALUATION';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_NEGOTIATION_AND_AWARD';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_FINALISED';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_QUOTE_CHANGED';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_DOCUMENT_VERSION_UPLOADED';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_DOCUMENT_VERSION_REMOVED';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_DETAILS_CHANGED';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_LINE_ADDED';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_LINES_IMPORTED';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_LINE_CHANGED';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_LINE_DELETED';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_LINES_MOVED';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_ADVERTISING_ROUTE_CHANGED';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_SUPPLIER_ADDED';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_SUPPLIER_REMOVED';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_SUPPLIER_UPDATED';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_QUOTES_LOADED';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_QUOTES_REPLACED';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_QUOTE_DELETED';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_EXCHANGE_RATES_CONFIRMED';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_QUOTE_EVALUATED';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_LINE_EVALUATION_CHANGED';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_UPLOADED_TO_HSH';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_PUBLISHED_ON_HSH';
                    ALTER TYPE activity_log_type ADD VALUE IF NOT EXISTS 'TENDER_QUOTES_DOWNLOADED_FROM_HSH';
                    ALTER TYPE context_type ADD VALUE IF NOT EXISTS 'TENDER';
                "#
            )?;
        }

        Ok(())
    }
}
