use crate::migrations::*;

pub(crate) struct Migrate;

impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "add_tender_activity_log_types"
    }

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
                "#
            )?;
        }

        Ok(())
    }
}
