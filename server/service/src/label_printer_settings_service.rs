use repository::{ActivityLogType, KeyType, KeyValueStoreRepository, RepositoryError};

use crate::{
    activity_log::activity_log_entry, service_provider::ServiceContext,
    settings::LabelPrinterSettingNode,
};

pub trait LabelPrinterSettingsServiceTrait: Sync + Send {
    /// Loads the printer settings from the DB
    fn label_printer_settings(
        &self,
        ctx: &ServiceContext,
    ) -> Result<Option<LabelPrinterSettingNode>, RepositoryError> {
        let key_value_store = KeyValueStoreRepository::new(&ctx.connection);

        let label_printer_settings =
            match key_value_store.get_string(KeyType::SettingsLabelPrinter)? {
                Some(value) => serde_json::from_str::<LabelPrinterSettingNode>(&value).ok(),
                None => None,
            };

        Ok(label_printer_settings)
    }

    /// Saves the printer settings, and records the change (who made it, and the
    /// settings before and after) in the activity log, since they decide where the
    /// server sends label data.
    fn update_label_printer_settings(
        &self,
        ctx: &ServiceContext,
        settings: &LabelPrinterSettingNode,
    ) -> anyhow::Result<()> {
        let serialised = serde_json::to_string(settings)?;

        ctx.connection
            .transaction_sync(|connection| {
                let key_value_store = KeyValueStoreRepository::new(connection);
                let previous = key_value_store.get_string(KeyType::SettingsLabelPrinter)?;
                key_value_store
                    .set_string(KeyType::SettingsLabelPrinter, Some(serialised.clone()))?;
                activity_log_entry(
                    ctx,
                    ActivityLogType::LabelPrinterSettingsUpdated,
                    None,
                    previous,
                    Some(serialised),
                )
            })
            .map_err(|error| error.to_inner_error())?;

        Ok(())
    }
}

pub struct LabelPrinterSettingsService {}
impl LabelPrinterSettingsServiceTrait for LabelPrinterSettingsService {}

#[cfg(test)]
mod test {
    use repository::{
        ActivityLogType,
        activity_log::{ActivityLogFilter, ActivityLogRepository},
        mock::{MockDataInserts, mock_user_account_a},
        test_db::setup_all,
    };

    use crate::{service_provider::ServiceProvider, settings::LabelPrinterSettingNode};

    #[actix_rt::test]
    async fn label_printer_settings_changes_are_logged() {
        let (_, connection, connection_manager, _) = setup_all(
            "label_printer_settings_changes_are_logged",
            MockDataInserts::none().names().stores().user_accounts(),
        )
        .await;
        let service_provider = ServiceProvider::new(connection_manager);
        let ctx = service_provider
            .context(String::new(), mock_user_account_a().id)
            .unwrap();
        let service = &service_provider.label_printer_settings_service;
        let settings = |address: &str| LabelPrinterSettingNode {
            address: address.to_string(),
            label_height: 70,
            label_width: 100,
            port: 9100,
        };

        service
            .update_label_printer_settings(&ctx, &settings("10.0.0.1"))
            .unwrap();
        service
            .update_label_printer_settings(&ctx, &settings("10.0.0.2"))
            .unwrap();

        let logs = ActivityLogRepository::new(&connection)
            .query_by_filter(
                ActivityLogFilter::new()
                    .r#type(ActivityLogType::LabelPrinterSettingsUpdated.equal_to()),
            )
            .unwrap();
        assert_eq!(logs.len(), 2);
        let latest = logs
            .iter()
            .find(|log| {
                log.activity_log_row
                    .changed_to
                    .as_deref()
                    .is_some_and(|to| to.contains("10.0.0.2"))
            })
            .unwrap();
        assert_eq!(
            latest.activity_log_row.user_id,
            Some(mock_user_account_a().id)
        );
        assert!(
            latest
                .activity_log_row
                .changed_from
                .as_deref()
                .is_some_and(|from| from.contains("10.0.0.1"))
        );
    }
}
