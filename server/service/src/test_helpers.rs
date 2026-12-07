use std::sync::Arc;

use actix_rt::task::JoinHandle;
use repository::{
    RepositoryError, StorageConnection, StorageConnectionManager,
    mock::{MockData, MockDataInserts},
    test_db::setup_all_with_data,
};

use crate::{
    ledger_fix::ledger_fix_driver::LedgerFixDriver,
    processors::Processors,
    service_provider::{ServiceContext, ServiceProvider},
    settings::{DiscoveryMode, MailSettings, ServerSettings, Settings},
    subscription::SubscriptionTriggerHandle,
    sync::{
        file_sync_driver::FileSyncDriver,
        settings::BatchSize,
        synchroniser_driver::{SiteIsInitialisedCallback, SynchroniserDriver},
    },
};

pub(crate) struct ServiceTestContext {
    pub(crate) connection: StorageConnection,
    pub(crate) service_provider: Arc<ServiceProvider>,
    pub(crate) processors_task: JoinHandle<()>,
    pub(crate) connection_manager: StorageConnectionManager,
    pub(crate) service_context: ServiceContext,
    pub(crate) settings: Settings,
}

// TODO use this method in service tests
pub(crate) async fn setup_all_with_data_and_service_provider(
    db_name: &str,
    inserts: MockDataInserts,
    extra_mock_data: MockData,
) -> ServiceTestContext {
    let (_, connection, connection_manager, db_settings) =
        setup_all_with_data(db_name, inserts, extra_mock_data).await;

    let (processors_trigger, processors) = Processors::init();
    let settings = Settings {
        server: ServerSettings {
            port: 0,
            discovery: DiscoveryMode::Disabled,
            danger_allow_http: false,
            debug_no_access_control: false,
            cors_origins: vec![],
            base_dir: "test_output".to_string(),
            machine_uid: None,
            override_is_central_server: false,
            standalone_store_name: None,
            standalone_admin_username: None,
            standalone_admin_password: None,
            standalone_home_currency_code: None,
            workers: None,
            inactivity_timeout_seconds: crate::settings::DEFAULT_INACTIVITY_TIMEOUT_SECONDS,
            token_refresh_interval_seconds: crate::settings::DEFAULT_TOKEN_REFRESH_INTERVAL_SECONDS,
            frontend_dir: "frontend".to_string(),
        },
        database: db_settings,
        sync: None,
        logging: None,
        backup: None,
        mail: Some(MailSettings {
            port: 1025,
            host: "localhost".to_string(),
            starttls: false,
            username: "".to_string(),
            password: "".to_string(),
            from: "no-reply@msupply.foundation".to_string(),
            interval: 1,
        }),
        features: None,
        changelog_partition: None,
        changelog_dedup: None,
    };
    let (file_sync_trigger, _) = FileSyncDriver::init(&settings);
    let (sync_trigger, _) = SynchroniserDriver::init(file_sync_trigger);
    let (ledger_fix_trigger, _) = LedgerFixDriver::init();
    let (site_is_initialise_trigger, _) = SiteIsInitialisedCallback::init();

    let service_provider = Arc::new(ServiceProvider::new_with_triggers(
        connection_manager.clone(),
        processors_trigger,
        sync_trigger,
        ledger_fix_trigger,
        site_is_initialise_trigger,
        settings.mail.clone(),
        Some(settings.clone()),
        SubscriptionTriggerHandle::new_void(),
        BatchSize::default(),
        false,
    ));

    let processors_task = processors.spawn(service_provider.clone());

    let service_context = service_provider.basic_context().unwrap();

    ServiceTestContext {
        connection,
        service_provider,
        processors_task,
        connection_manager,
        service_context,
        settings,
    }
}

#[cfg(test)]
pub(crate) async fn setup_all_and_service_provider(
    db_name: &str,
    inserts: MockDataInserts,
) -> ServiceTestContext {
    setup_all_with_data_and_service_provider(db_name, inserts, MockData::default()).await
}

pub mod email_test {
    use crate::service_provider::ServiceProvider;

    #[cfg(feature = "email-tests")]
    pub fn send_test_emails(service_provider: &ServiceProvider) {
        service_provider
            .email_service
            .send_queued_emails(&service_provider.basic_context().unwrap())
            .unwrap();
    }

    #[allow(dead_code)]
    #[cfg(not(feature = "email-tests"))]
    pub fn send_test_emails(_service_provider: &ServiceProvider) {
        println!("Skipping email sending");
    }
}

/// Messages of the system log entries of `log_type`, once at least `expected` exist. Entries
/// written with `system_log_in_background` land shortly after the call that spawned them, so
/// this polls for up to five seconds before returning what is there.
pub(crate) fn wait_for_system_log_messages(
    connection: &StorageConnection,
    log_type: repository::SystemLogType,
    expected: usize,
) -> Vec<String> {
    let read = || -> Vec<String> {
        repository::SystemLogRowRepository::new(connection)
            .find_all()
            .unwrap()
            .into_iter()
            .filter(|log| log.r#type == log_type)
            .filter_map(|log| log.message)
            .collect()
    };
    for _ in 0..100 {
        let messages = read();
        if messages.len() >= expected {
            return messages;
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    read()
}

/// Saves a record as an import does: refused with `errors`, every rule it breaks, if there are
/// any; otherwise written by `write`.
pub(crate) fn save_checked<E>(
    errors: Result<Vec<E>, RepositoryError>,
    write: impl FnOnce() -> Result<(), RepositoryError>,
) -> Result<(), Vec<E>> {
    let errors = errors.unwrap();
    if !errors.is_empty() {
        return Err(errors);
    }
    write().unwrap();
    Ok(())
}
