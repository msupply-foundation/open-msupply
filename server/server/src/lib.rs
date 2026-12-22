#![recursion_limit = "256"]

#[cfg(not(target_os = "android"))]
extern crate machine_uid;

use crate::{
    central::config_central, certs::Certificates, cold_chain::config_cold_chain,
    cors::warn_on_invalid_cors_origins, custom_translations::config_custom_translations,
    middleware::central_server_only, middleware::wrap_main_server, print::config_print,
    serve_frontend::config_serve_frontend, static_files::config_static_files,
    support::config_support, upload_fridge_tag::config_upload_fridge_tag,
};

use actix_cors::Cors;
use chrono::{Local, NaiveDateTime, Utc};
use graphql_core::loader::{LoaderRegistry, get_loaders};

use graphql::{
    GraphSchemaData, GraphqlSchema, OperationalStatus, PluginExecuteGraphql,
    attach_discovery_graphql_schema, attach_graphql_schema,
};
use log::info;
use repository::{
    StorageConnection, SyncLogV5V6RowRepository, get_storage_connection_manager,
    migrations::{MigrationConfig, migrate},
    system_log_row::SystemLogType,
};

use scheduled_tasks::spawn_scheduled_task_runner;
use service::{
    activity_log::{
        SystemLogMessage, add_migration_results_to_system_log, system_log, system_log_entry,
    },
    auth_data::AuthData,
    boajs::context::BoaJsContext,
    custom_field::builtin::seed_builtin_custom_fields,
    ledger_fix::ledger_fix_driver::LedgerFixDriver,
    plugin::validation::ValidatedPluginBucket,
    processors::Processors,
    service_provider::ServiceProvider,
    session_store::SessionStore,
    settings::{ServerSettings, Settings, is_develop},
    standalone_central::{InitialiseAsCentralServerInput, seed_standalone_central_records},
    standard_reports::StandardReports,
    subscription::{SubscriptionTrigger, SubscriptionWorker},
    sync::{
        CentralServerConfig,
        file_sync_driver::FileSyncDriver,
        sync_status::status::InitialisationStatus,
        synchroniser_driver::{SiteIsInitialisedCallback, SynchroniserDriver},
    },
};

use actix_web::{App, HttpServer, web, web::Data};
use std::sync::{Arc, Mutex, RwLock};
use std::time::Instant;
use util::format_error;

mod authentication;
pub mod certs;
mod changelog_dedup;
mod changelog_partitions;
pub mod cold_chain;
pub mod configuration;
pub mod cors;
#[cfg(test)]
mod cross_store_routes;
mod download_name;
pub mod environment;
mod logging;
pub mod middleware;
mod schedule_plugin;
mod scheduled_tasks;
mod serve_frontend;
#[cfg(test)]
mod sign_in_required_routes;
pub mod static_files;
pub mod support;
mod tender_files;
mod upload_fridge_tag;
pub use self::logging::*;
mod custom_translations;
mod serve_frontend_plugins;
mod upload;

mod central;
pub mod print;

use serve_frontend_plugins::config_server_frontend_plugins;
use upload::{config_upload, get_default_directory};

// Only import discovery for non android features (otherwise build for android targets would fail due to local-ip-address)
#[cfg(any(target_os = "macos", target_os = "windows"))]
mod discovery;

/// Every REST route but the front end's, which is configured last to catch the rest. Shared with
/// the test that checks which routes answer without signing in (`sign_in_required_routes`).
pub(crate) fn config_rest_routes(cfg: &mut web::ServiceConfig) {
    config_static_files(cfg);
    config_cold_chain(cfg);
    config_upload_fridge_tag(cfg);
    config_server_frontend_plugins(cfg);
    config_central(cfg);
    config_support(cfg);
    config_print(cfg);
    config_custom_translations(cfg);
    config_upload(cfg);
}

/// Starts the server
///
/// # Arguments
/// * `settings` - Server settings (manually defined for android and from .yaml file for other)
/// * `off_switch` - For android or windows service to turn off server
///
/// This method doesn't return until a message is sent to the off_switch
pub async fn start_server(
    settings: Settings,
    mut off_switch: tokio::sync::mpsc::Receiver<()>,
) -> std::io::Result<()> {
    let server_start_timestamp = Utc::now().naive_utc();
    let server_start_message = format!(
        "{} server starting on port {}",
        match is_develop() {
            true => "Development",
            false => "Production",
        },
        settings.server.port,
    );
    // Run info log here. The system log for server starting is after the migrations
    // because it can't upsert until the database is running. If there is an error in
    // migrations the system log won't run.
    info!("{server_start_message}");

    // RAISE OPEN FILE LIMIT
    // Before the database pool and HTTP listeners exist, so every socket and handle the
    // server opens runs under the raised limit. See util::open_file_limit.
    util::raise_open_file_limit();

    // ON STARTUP OVERRIDE IS CENTRAL SERVER
    if settings.server.override_is_central_server {
        CentralServerConfig::set_is_central_server_on_startup();
    }

    // CREATE BASE DIRECTORY IF IT DOESN'T EXIST
    let base_dir = &settings.server.base_dir;
    info!("Creating base directory if needed: {}", base_dir);
    std::fs::create_dir_all(base_dir)?;

    // INITIALISE DATABASE CONNECTION
    let mut connection_manager = get_storage_connection_manager(&settings.database);
    let connection = connection_manager.connection().unwrap();

    // INITIALISE CONTEXT
    info!("Initialising server context..");
    let (processors_trigger, processors) = Processors::init();
    let (subscription_trigger, subscription_worker) = SubscriptionWorker::init();

    // Wire transaction notifications to the subscription worker.
    // Fired after outermost transaction commits.
    let commit_trigger = subscription_trigger.clone();
    connection_manager.set_on_commit(std::sync::Arc::new(
        move |notification| match notification {
            repository::TransactionNotification::ChangelogInsert => {
                commit_trigger.send(SubscriptionTrigger::PushQueueChanged);
            }
        },
    ));
    let (file_sync_trigger, file_sync_driver) = FileSyncDriver::init(&settings);
    // Cloning as the trigger is also used to start file sync once the site is initialised
    let (sync_trigger, synchroniser_driver) = SynchroniserDriver::init(file_sync_trigger.clone());

    let (ledger_fix_trigger, ledger_fix_driver) = LedgerFixDriver::init();
    let (site_is_initialise_trigger, site_is_initialised_callback) =
        SiteIsInitialisedCallback::init();

    let batch_size = settings
        .sync
        .as_ref()
        .map(|s| s.batch_size.clone())
        .unwrap_or_default();
    let relax_hardware_id_token_checks = settings
        .sync
        .as_ref()
        .map(|s| s.relax_hardware_id_token_checks)
        .unwrap_or(false);
    if relax_hardware_id_token_checks {
        log::warn!(
            "relax_hardware_id_token_checks is set — v7 hardware-id/token guards are RELAXED"
        );
    }
    let service_provider = Data::new(ServiceProvider::new_with_triggers(
        connection_manager.clone(),
        processors_trigger,
        sync_trigger,
        ledger_fix_trigger,
        site_is_initialise_trigger,
        settings.mail.clone(),
        Some(settings.clone()),
        subscription_trigger,
        batch_size,
        relax_hardware_id_token_checks,
    ));
    let loaders = get_loaders(&connection_manager, service_provider.clone()).await;
    let cert_start = Instant::now();
    let certificates = Certificates::try_load(&settings.server).unwrap();
    info!(
        "Certificates loaded in {} ms",
        cert_start.elapsed().as_millis()
    );
    let session_store = Arc::new(RwLock::new(SessionStore::new()));
    let auth = auth_data(&settings.server, session_store, &certificates);
    info!("Initialising server context..done");

    let service_context = service_provider.basic_context().unwrap();

    // LOGGING
    let log_service = &service_provider.log_service;
    info!("Checking log settings..");
    let log_level = log_service.get_log_level(&service_context).ok().flatten();

    if settings.logging.is_some() {
        log_service.set_log_directory(
            &service_context,
            settings.logging.clone().unwrap().directory,
        );

        log_service.set_log_file_name(&service_context, settings.logging.clone().unwrap().filename);
    }

    if log_level.is_none() && settings.logging.is_some() {
        log_service.update_log_level(&service_context, settings.logging.clone().unwrap().level);
    }

    // SET HARDWARE UUID
    info!("Getting hardware uuid..");
    #[cfg(not(target_os = "android"))]
    let machine_uid = machine_uid::get().expect("Failed to query OS for hardware id");

    #[cfg(target_os = "android")]
    let machine_uid = settings
        .server
        .machine_uid
        .clone()
        .unwrap_or("".to_string());

    info!("Setting hardware uuid [{}]", machine_uid.clone());
    service_provider
        .app_data_service
        .set_hardware_id(machine_uid.clone())
        .unwrap();
    info!("Setting hardware uuid.. done");

    let validated_plugins = ValidatedPluginBucket::new(&settings.server.base_dir).unwrap();
    let validated_plugins = Data::new(Mutex::new(validated_plugins));

    let (subscription_task_handle, subscription_broadcast) =
        subscription_worker.spawn(service_provider.clone().into_inner());

    let graphql_schema = Data::new(GraphqlSchema::new(
        GraphSchemaData {
            connection_manager: Data::new(connection_manager.clone()),
            loader_registry: Data::new(LoaderRegistry { loaders }),
            service_provider: service_provider.clone(),
            settings: Data::new(settings.clone()),
            auth: auth.clone(),
            validated_plugins: validated_plugins.clone(),
            subscription_broadcast,
        },
        OperationalStatus::MigratingDatabase,
    ));

    // Bind trigger to change schema when site is initialised
    {
        let graphql_schema = graphql_schema.clone();
        let file_sync_trigger = file_sync_trigger.clone();
        site_is_initialised_callback.on_trigger(async move {
            info!("Changing graphql schema to operational mode");
            graphql_schema
                .clone()
                .set_operational_status(OperationalStatus::Operational)
                .await;
            // Wake the FileSyncDriver out of its waiting-for-initialisation state so file
            // sync starts without needing a server restart after initialisation.
            file_sync_trigger.start();
        });
    }

    info!("Creating graphql schema..done");

    // START DISCOVERY
    // Only run discovery on Mac or Windows
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    {
        use service::settings::DiscoveryMode;
        let discovery_enabled = match settings.server.discovery {
            DiscoveryMode::Disabled => false,
            DiscoveryMode::Enabled => true,
            DiscoveryMode::Auto => {
                if is_develop() {
                    log::warn!(
                        "DNS-SD discovery is automatically disabled in dev mode, add `discovery: Enabled` to local.yaml to turn it on"
                    );
                    false
                } else {
                    true
                }
            }
        };
        if discovery_enabled {
            info!("Starting server DNS-SD discovery",);
            discovery::start_discovery(certificates.protocol(), settings.server.port, machine_uid);
        } else {
            info!("Server DNS-SD discovery disabled",);
        }
    }

    info!("Starting discovery graphql server",);
    let closure_service_provider = service_provider.clone();
    // See attach_discovery_graphql_schema for more details
    tokio::spawn(
        HttpServer::new(move || {
            App::new()
                .wrap(Cors::permissive())
                .configure(attach_discovery_graphql_schema(
                    closure_service_provider.clone(),
                ))
        })
        .bind(settings.server.discovery_address())?
        .run(),
    );

    // START SERVER
    info!("Initialising http server..",);
    let processors_task = processors.spawn(service_provider.clone().into_inner());
    let ledger_fix_task = ledger_fix_driver.run(service_provider.clone().into_inner());
    let file_sync_task = file_sync_driver.run(service_provider.clone().into_inner());

    warn_on_invalid_cors_origins(&settings);
    let closure_settings = settings.clone();
    let closure_service_provider = service_provider.clone();
    let closure_schema = graphql_schema.clone();
    let is_https = certificates.is_https();
    let mut http_server = HttpServer::new(move || {
        wrap_main_server(App::new(), &closure_settings, is_develop(), is_https)
            // needed for static files service
            .app_data(Data::new(closure_settings.clone()))
            // Configure JSON payload limit (default is 2MB, setting to 10MB)
            .app_data(web::JsonConfig::default().limit(10 * 1024 * 1024))
            // needed for cold chain service
            .app_data(closure_service_provider.clone())
            .app_data(auth.clone())
            .app_data(validated_plugins.clone())
            .app_data(get_default_directory(&closure_settings))
            .configure(attach_graphql_schema(closure_schema.clone()))
            .configure(config_rest_routes)
            // Needs to be last to capture all unmatches routes
            .configure(config_serve_frontend)
    })
    .disable_signals();

    if let Some(workers) = settings.server.workers {
        http_server = http_server.workers(workers);
    }

    http_server = match certificates.config() {
        Some(config) => http_server
            .bind_rustls_0_23(settings.server.address(), config)
            .unwrap(),
        None => http_server.bind(settings.server.address()).unwrap(),
    };
    info!("Initialising http server..done",);

    let running_server = http_server.run();
    let server_handle = running_server.handle();

    // run server in another task so that we can handle restart/off events here
    tokio::spawn(running_server);

    if let Some(init_sql) = &settings.database.startup_sql() {
        connection_manager.execute(init_sql).unwrap();
    }

    info!("Run DB migrations...");
    // start database migrations
    let changelog_partition_settings = settings.changelog_partition.clone().unwrap_or_default();
    let changelog_dedup_settings = settings.changelog_dedup.clone().unwrap_or_default();
    let migration_config = MigrationConfig {
        changelog_partition: changelog_partition_settings.to_migration_config(),
        starting_database_version: None,
    };
    let (version, messages) = match migrate(&connection, None, migration_config) {
        Ok(result) => result,
        Err(e) => {
            log::error!("Failed to run DB migrations: {}", format_error(&e));
            std::process::exit(1);
        }
    };

    add_migration_results_to_system_log(&connection, messages).unwrap();
    info!("Run DB migrations...done");

    // No sync is running yet, so a sync log that never finished or failed was cut off by the
    // previous shutdown. Close it, or it reads as in flight until a new run replaces it, and a
    // paused site (maintenance mode included) starts none.
    match SyncLogV5V6RowRepository::new(&connection)
        .close_interrupted("Sync was interrupted: the server stopped before it finished")
    {
        Ok(0) => {}
        Ok(closed) => info!("Closed {closed} sync log(s) interrupted by the previous shutdown"),
        Err(error) => log::error!("Failed to close interrupted sync logs: {error:?}"),
    }

    // A restart in maintenance mode keeps everything paused (the flags are persisted and read at
    // use), but must not look like it finished OMS central's own integration (#840). After the
    // migrations, which add the key the check reads.
    match service_provider.basic_context() {
        Ok(ctx) => {
            if let Err(error) =
                service::sync::maintenance_mode::log_incomplete_integration_on_startup(
                    &ctx.connection,
                )
            {
                log::error!("Failed to check maintenance mode on startup: {error:?}");
            }
        }
        Err(error) => log::error!("Failed to check maintenance mode on startup: {error:?}"),
    }

    if let Err(e) = CentralServerConfig::restore_central_standalone(&connection) {
        log::error!(
            "Failed to restore standalone central state: {}",
            format_error(&e)
        );
    }

    if settings.server.override_is_central_server {
        let non_empty =
            |s: &Option<String>| s.as_deref().filter(|s| !s.is_empty()).map(str::to_owned);
        if let (Some(store_name), Some(admin_username), Some(admin_password)) = (
            non_empty(&settings.server.standalone_store_name),
            non_empty(&settings.server.standalone_admin_username),
            non_empty(&settings.server.standalone_admin_password),
        ) {
            match service_provider
                .sync_status_service
                .get_initialisation_status(&service_context)
            {
                Ok(InitialisationStatus::PreInitialisation) => {
                    match service_provider.standalone_central_service.initialise(
                        &service_provider,
                        InitialiseAsCentralServerInput {
                            store_name,
                            admin_username,
                            admin_password,
                            home_currency_code: settings
                                .server
                                .standalone_home_currency_code
                                .clone(),
                            // No user here, so the server's date.
                            today: Local::now().date_naive(),
                        },
                    ) {
                        Ok(()) => {
                            info!("Standalone central initialised from YAML configuration");
                        }
                        Err(e) => {
                            log::error!("Failed to auto-initialise standalone central: {:?}", e)
                        }
                    }
                }
                Ok(_) => {
                    // DB already initialised — YAML creds are ignored.
                }
                Err(e) => log::error!(
                    "Could not check initialisation status for standalone central bootstrap: {}",
                    format_error(&e)
                ),
            }
        }
    }

    // Builtin custom fields (`service/src/custom_field/builtin.rs`) are central
    // data, so only a central server seeds them. This is the **standalone**
    // central's only chance: it never runs the sync loop
    // (`SynchroniserDriver::run` parks it forever), so the seed call in the sync
    // cycle — which covers a synced central, the one that only learns it is
    // central after its first sync — never fires here. Runs after the YAML
    // bootstrap above so a just-initialised standalone central is seeded on the
    // same boot. Idempotent and change-aware, so repeating it costs nothing.
    if CentralServerConfig::is_standalone_central() {
        if let Err(e) = seed_builtin_custom_fields(&connection) {
            log::error!("Failed to seed builtin custom fields: {}", format_error(&e));
        }
        // Also fills in what older centrals lack.
        if let Err(e) = seed_standalone_central_records(
            &connection,
            settings.server.standalone_home_currency_code.as_deref(),
            Local::now().date_naive(),
        ) {
            log::error!(
                "Failed to seed standalone central records: {}",
                format_error(&e)
            );
        }
    }

    StandardReports::load_reports(&connection_manager.connection().unwrap(), false).unwrap();

    // Log the server starting message with the startup timestamp
    let status_log = StatusLog(&connection);
    status_log.no_console_with_timestamp(&server_start_message, server_start_timestamp);

    // PLUGIN CONTEXT
    info!("Creating plugin context and reloading plugins..");
    BoaJsContext::new(
        &service_provider,
        PluginExecuteGraphql(graphql_schema.clone()),
    )
    .bind();

    service_provider
        .plugin_service
        .reload_all_plugins(&service_context)
        .unwrap();
    info!("Creating plugin context and reloading plugins..done");

    graphql_schema
        .set_operational_status(OperationalStatus::Initialising)
        .await;
    info!("GraphQL now in initialisation mode");

    // CHECK SYNC STATUS
    info!("Checking sync status..");
    // A flags-only `sync:` block (no credentials) counts as "no sync settings" here.
    let yaml_sync_settings = settings.sync.clone().filter(|s| s.has_core_sync_settings());
    let database_sync_settings = service_provider
        .settings
        .sync_settings(&service_context)
        .unwrap();

    // Need to set sync settings in database if they are provided via yaml configurations
    let force_trigger_sync_on_startup = match (database_sync_settings, yaml_sync_settings) {
        // If we are changing sync setting via yaml configurations, need to check against central server
        // to confirm that site is still the same (request_and_set_site_auth checks site UUID)
        (Some(database_sync_settings), Some(yaml_sync_settings)) => {
            if database_sync_settings.core_site_details_changed(&yaml_sync_settings) {
                info!("Sync settings in configurations don't match database");
                info!("Checking sync credentials are for the same site..");
                service_provider
                    .site_auth_service
                    .request_and_set_site_auth(&service_provider, &yaml_sync_settings)
                    .await
                    .unwrap();
                info!("Checking sync credentials are for the same site..done");
            }
            service_provider
                .settings
                .update_sync_settings(&service_context, &yaml_sync_settings)
                .unwrap();
            // Settings are set in database -> try syncing on startup
            true
        }
        (None, Some(yaml_sync_settings)) => {
            info!("Sync settings in configurations and not in database");
            info!("Checking sync credentials..");
            // If fresh sync settings provided in yaml, check credentials against central server and save them in database
            service_provider
                .site_auth_service
                .request_and_set_site_auth(&service_provider, &yaml_sync_settings)
                .await
                .unwrap();
            info!("Checking sync credentials..done");
            service_provider
                .settings
                .update_sync_settings(&service_context, &yaml_sync_settings)
                .unwrap();
            // Settings are set in database -> try syncing on startup
            true
        }
        // Settings are set in database -> try syncing on startup
        (Some(_), None) => true,
        // Settings are not set in database -> don't try syncing on startup
        (None, None) => false,
    };

    let is_initialised = matches!(
        service_provider
            .sync_status_service
            .get_initialisation_status(&service_context),
        Ok(InitialisationStatus::Initialised(_))
    );

    if is_initialised {
        graphql_schema
            .set_operational_status(OperationalStatus::Operational)
            .await;
        info!("GraphQL now in operational mode")
    }

    let synchroniser_task = synchroniser_driver.run(
        service_provider.clone().into_inner(),
        force_trigger_sync_on_startup,
    );

    info!(
        "Server fully initialised and running on port: {}, version: {}",
        settings.server.port, version
    ); // Upsert standard reports

    // Scheduled tasks
    let schedule_plugin_task = schedule_plugin::spawn(service_provider.clone().into_inner());
    let changelog_partitions_task = changelog_partitions::spawn(
        service_provider.clone().into_inner(),
        changelog_partition_settings,
    );
    let changelog_dedup_task = changelog_dedup::spawn(
        service_provider.clone().into_inner(),
        changelog_dedup_settings,
    );
    let scheduled_task_handle = spawn_scheduled_task_runner(
        service_provider.clone().into_inner(),
        settings.mail.clone().map(|m| m.interval).unwrap_or(60),
    );

    tokio::select! {
        // TODO log error in ctrl_c and None in off_switch
        _ = tokio::signal::ctrl_c() => {
            status_log.log("Server received Ctrl-C, stopping server");
        },
        Some(_) = off_switch.recv() => {
            status_log.log("Server received request to stop with off switch");
        },
        _ = synchroniser_task => unreachable!("Synchroniser unexpectedly stopped"),
          _ = ledger_fix_task => unreachable!("Ledger fix unexpectedly stopped"),
        _ = file_sync_task => unreachable!("File sync unexpectedly stopped"),
        result = processors_task => unreachable!("Processor terminated ({:?})", result),
        result = schedule_plugin_task => unreachable!("Schedule plugin runner terminated ({:?})", result),
        result = changelog_partitions_task => unreachable!("Changelog partition top-up terminated ({:?})", result),
        result = changelog_dedup_task => unreachable!("Changelog dedup terminated ({:?})", result),
        scheduled_error = scheduled_task_handle => unreachable!("Scheduled task stopped unexpectedly: {:?}", scheduled_error),
        subscription_error = subscription_task_handle => unreachable!("Subscription task stopped unexpectedly: {:?}", subscription_error),
    };

    server_handle.stop(true).await;

    status_log.log("Server stopped successfully");

    Ok(())
}

struct StatusLog<'a>(&'a StorageConnection);
impl<'a> StatusLog<'a> {
    fn log(&self, message: &str) {
        system_log(self.0, SystemLogType::ServerStatus, message).unwrap();
    }
    fn no_console_with_timestamp(&self, message: &str, timestamp: NaiveDateTime) {
        system_log_entry(
            self.0,
            SystemLogType::ServerStatus,
            Some(timestamp),
            false,
            SystemLogMessage::Message(message),
        )
        .unwrap();
    }
}

fn auth_data(
    server_settings: &ServerSettings,
    session_store: Arc<RwLock<SessionStore>>,
    certificates: &Certificates,
) -> Data<AuthData> {
    Data::new(AuthData {
        session_store,
        // Suffix cookies with the server port so multiple instances on the same domain don't
        // overwrite each other's session cookies (#11094).
        cookie_suffix: server_settings.port.to_string(),
        no_ssl: !certificates.is_https(),
        debug_no_access_control: is_develop() && server_settings.debug_no_access_control,
    })
}
