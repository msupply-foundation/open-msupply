use serde::{Deserialize, Serialize};

use repository::{StorageConnection, SyncBufferRow, WarningRow};

use super::{PullTranslateResult, SyncTranslation};

#[derive(Deserialize, Serialize)]
pub struct LegacyWarningRow {
    #[serde(rename = "ID")]
    pub id: String,

    pub warning_text: String,
    pub code: String,
}

// Needs to be added to all_translators()
#[deny(dead_code)]
pub(crate) fn boxed() -> Box<dyn SyncTranslation> {
    Box::new(WarningTranslation)
}

pub(super) struct WarningTranslation;
impl SyncTranslation for WarningTranslation {
    fn table_name(&self) -> &str {
        "warning"
    }

    fn pull_dependencies(&self) -> Vec<&str> {
        vec![]
    }

    fn try_translate_from_upsert_sync_record(
        &self,
        _connection: &StorageConnection,
        _fk_checker: &crate::sync::translations::FkChecker,
        sync_record: &SyncBufferRow,
    ) -> Result<PullTranslateResult, anyhow::Error> {
        let LegacyWarningRow {
            id,
            warning_text,
            code,
        } = sync_record.deserialize()?;

        let result = WarningRow {
            id,
            code,
            warning_text,
        };
        Ok(PullTranslateResult::upsert(result))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use repository::{mock::MockDataInserts, test_db::setup_all};

    /// Warnings only come from legacy central, and reach v7 sites over v7, so v5/v6 never
    /// send them on: not to legacy central, and not between OMS central and its sites.
    #[test]
    fn test_warning_not_sent_over_v5_or_v6() {
        use crate::sync::translations::ToSyncRecordTranslationType::*;
        use repository::{ChangelogRow, ChangelogTableName};

        let row = ChangelogRow {
            table_name: ChangelogTableName::Warning,
            record_id: "warning_a".to_string(),
            ..Default::default()
        };
        for r#type in [
            PushToLegacyCentral,
            PushToOmSupplyCentral,
            PullFromOmSupplyCentral,
        ] {
            assert!(!WarningTranslation.should_translate_to_sync_record(&row, &r#type));
        }
    }

    #[actix_rt::test]
    async fn test_warning_translation() {
        use crate::sync::test::test_data::warning as test_data;
        let translator = WarningTranslation {};

        let (_, connection, _, _) =
            setup_all("test_warning_translation", MockDataInserts::none()).await;

        for record in test_data::test_pull_upsert_records() {
            assert!(translator.should_translate_from_sync_record(&record.sync_buffer_row));
            let translation_result = translator
                .try_translate_from_upsert_sync_record(
                    &connection,
                    &crate::sync::translations::FkChecker::new(),
                    &record.sync_buffer_row,
                )
                .unwrap();

            assert_eq!(translation_result, record.translated_record);
        }
    }
}
