use crate::{
    service_provider::{ServiceContext, ServiceProvider},
    sync::{
        CentralServerConfig, maintenance_mode::integration_uses_transaction,
        repair_source_site_id::repair_source_site_id, sync_buffer::get_sync_buffer_for_table,
        sync_status::logger::SyncStep,
    },
    sync_v7::catch_up::catch_up_requests,
};
use log::warn;
use repository::{
    KeyType, KeyValueStoreRepository, RepositoryError, StorageConnection, SyncAction,
    SyncBufferRepository, SyncRequestRepository, SyncVersion,
};

use std::sync::Arc;
use std::time::Instant;
use thiserror::Error;
use util::format_error;

use super::{
    api::{SyncApiError, SyncApiSettings, SyncApiV5},
    api_v6::SyncApiV6CreatingError,
    central_data_synchroniser::{CentralDataSynchroniser, CentralPullError},
    central_data_synchroniser_v6::{
        CentralPullErrorV6, RemotePushErrorV6, SynchroniserV6, WaitForSyncOperationErrorV6,
    },
    remote_data_synchroniser::{
        PostInitialisationError, RemoteDataSynchroniser, RemotePullError, RemotePushError,
        WaitForSyncOperationError,
    },
    settings::{SYNC_V5_VERSION, SYNC_V6_VERSION, SyncSettings},
    sync_on_central::adjust_v6_cursor,
    sync_status::logger::{SyncLogger, SyncLoggerError, SyncStepProgress},
    translation_and_integration::{TranslationAndIntegration, TranslationAndIntegrationResults},
    translations::{SyncTranslators, all_translators, pull_integration_order},
};

/// Pending sync buffer rows fetched per query during integration (v5/v6 and v7), so memory stays
/// bounded however much is pending.
pub(crate) const INTEGRATION_BATCH_SIZE: i64 = 10_000;
/// Without the outer integration transaction (v5/v6 and v7), how many buffer rows commit together. Small enough
/// to release SQLite's write lock regularly, large enough that commits are not the bottleneck on
/// Postgres (one WAL flush per chunk rather than per record).
pub(crate) const INTEGRATION_COMMIT_SIZE: usize = 500;
const INTEGRATION_POLL_PERIOD_SECONDS: u64 = 1;
const INTEGRATION_TIMEOUT_SECONDS: u64 = 30;

pub struct SynchroniserV5V6 {
    settings: SyncSettings,
    service_provider: Arc<ServiceProvider>,
    central: CentralDataSynchroniser,
    pub(crate) sync_v5_settings: SyncApiSettings,
    remote: RemoteDataSynchroniser,
    sync_v6_version: u32,
}

#[derive(Error)]
pub(crate) enum SyncError {
    #[error(transparent)]
    SyncApiError(#[from] SyncApiError),
    #[error("V6 Not configured")]
    V6NotConfigured,
    #[error("Failed to create Sync v6 Url")]
    SyncApiV6CreatingError(#[from] SyncApiV6CreatingError),
    #[error("Database error while syncing")]
    DatabaseError(#[from] RepositoryError),
    #[error(transparent)]
    SyncLoggerError(#[from] SyncLoggerError),
    #[error("Failed to upgrade site to v7 via legacy server")]
    V7UpgradeFailed(#[source] SyncApiError),
    #[error("Error while requesting initialisation from central server")]
    PostInitialisationError(#[from] PostInitialisationError),
    #[error("Error while pushing remote records")]
    RemotePushError(#[from] RemotePushError),
    #[error("Error while awaiting remote record integration")]
    WaitForIntegrationError(#[from] WaitForSyncOperationError),
    #[error("Error while awaiting v6 remote record integration")]
    WaitForIntegrationErrorV6(#[from] WaitForSyncOperationErrorV6),
    #[error("Error while pulling central records")]
    CentralPullError(#[from] CentralPullError),
    #[error("Error while pulling central v6 records")]
    CentralPullErrorV6(#[from] CentralPullErrorV6),
    #[error("Error while pushing remote v6 records")]
    RemotePushErrorV6(#[from] RemotePushErrorV6),
    #[error("Error while pulling remote records")]
    RemotePullError(#[from] RemotePullError),
    #[error("Error while integrating records")]
    IntegrationError(#[source] RepositoryError),
    #[error("Other error: {0}")]
    Other(String),
}

// For unwrap and expect debug implementation is used
impl std::fmt::Debug for SyncError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", format_error(self))
    }
}

/// There are three types of data that is synced between the central server and the remote server:
///
/// 1) `central data`: Central data is managed by the central server and is readonly for the remote
///     server. The remote server pulls the central data on a regular basis.
/// 2) `remote data`: Remote data is managed by the remote server and is edited exclusively by the
///     remote server. The remote server pushes (backs up) the remote data regularly to the central
///     server. When a remote server instance is initialized the first time, existing remote data is
///     fetched from the central server in an "initial pull", e.g. when a remote server has been
///     re-installed and needs to fetch existing data.
/// 3) `messages`: messages are dispatched by the central server between different sites (different
///     remote servers) that are connected to the same central server. For example, a requisition
///     request from site A to site B is dispatched from site A to site B.
///     Messages are transmitted as remote data, i.e. they are pulled from the central server in the
///     same way as remote data.
///     Messages have the same data format as regular remote data and are only interpreted as messages
///     by the receiving remote server, e.g. if data doesn't belong to the local remote server it must
///     by a message.
///
/// Sync process:
/// 1) Central data is regularly pulled from the central server.
/// 2) If it is an initial remote server startup: pull existing remote data belonging to a remote
/// server from the central server.
/// After the initial pull the remote "data queue" turns into a "message queue" and messages are
/// pulled from the central server through this queue.
/// 3) Remote data is regularly pushed to the central server.
///
impl SynchroniserV5V6 {
    pub(crate) fn new(
        settings: SyncSettings,
        service_provider: Arc<ServiceProvider>,
    ) -> anyhow::Result<Self> {
        Self::new_with_version(settings, service_provider, SYNC_V5_VERSION, SYNC_V6_VERSION)
    }

    pub(crate) fn new_with_version(
        settings: SyncSettings,
        service_provider: Arc<ServiceProvider>,
        sync_version: u32,
        sync_v6_version: u32,
    ) -> anyhow::Result<Self> {
        let sync_v5_settings = SyncApiV5::new_settings(&settings, &service_provider, sync_version)?;
        let sync_api_v5 = SyncApiV5::new(sync_v5_settings.clone())?;
        Ok(SynchroniserV5V6 {
            remote: RemoteDataSynchroniser {
                sync_api_v5: sync_api_v5.clone(),
            },
            settings,
            service_provider,
            central: CentralDataSynchroniser { sync_api_v5 },
            sync_v5_settings,
            sync_v6_version,
        })
    }

    pub(crate) async fn sync(&self) -> Result<(), SyncError> {
        let ctx = self.service_provider.basic_context()?;
        let mut logger = SyncLogger::start(&ctx.connection)?
            .with_subscription_trigger(self.service_provider.subscription_trigger.clone());

        let sync_result = self.sync_inner(&mut logger, &ctx).await;

        if let Err(error) = &sync_result {
            logger.error(error)?;
        };

        sync_result?;
        logger.done()?;
        Ok(())
    }

    /// Sync must not be called concurrently (e.g. sync cursors are fetched/updated without DB tx)
    async fn sync_inner<'a>(
        &self,
        logger: &mut SyncLogger<'a>,
        ctx: &'a ServiceContext,
    ) -> Result<(), SyncError> {
        let batch_size = &self.settings.batch_size;
        let sync_status_service = &self.service_provider.sync_status_service;

        if self.service_provider.settings.is_sync_disabled(ctx)? {
            // TODO logger ?
            warn!("Sync is disabled, skipping");
            return Ok(());
        }

        // Get site info for initialisation status and for central server config
        let site_info = self.remote.sync_api_v5.get_site_info().await?;
        CentralServerConfig::set_central_server_config(&site_info);

        // Now that we know whether this site is central, ensure the code-defined
        // mSupply mapping properties exist. Central-server only — remotes receive
        // them over v7 and must never seed their own (see the properties dev
        // doc). Change-aware, so steady-state syncs add no changelog churn; a new
        // mapping property added in a later version is picked up on the next sync.
        if CentralServerConfig::is_central_server() && !CentralServerConfig::is_standalone_central()
        {
            crate::sync::central_mapping_custom_fields::seed_central_mapping_custom_fields(
                &ctx.connection,
            )?;
        }

        // Builtin custom fields are OMS-authored rather than mapped from OG, so
        // unlike the mapping properties above they are meaningful on a central
        // with no legacy central behind it — gated on being central, not on
        // being a *synced* central. (A standalone central never gets here at
        // all: its sync driver parks, so it seeds from the server's startup
        // path instead.) Change-aware, so steady-state syncs add no changelog
        // churn, and a builtin added in a later version is picked up on the
        // next sync.
        if CentralServerConfig::is_central_server() {
            crate::custom_field::builtin::seed_builtin_custom_fields(&ctx.connection)?;
        }

        let central_sync_server_id = site_info.msupply_central_site_id;
        // Set central server site id in key value store, so it can be used by other code which hasn't called the get_site_info api
        KeyValueStoreRepository::new(&ctx.connection).set_i32(
            KeyType::SettingsSyncCentralServerSiteId,
            Some(site_info.msupply_central_site_id),
        )?;

        // Must run after the central site id is known and before the push and integration
        // below, which both read what it corrects - see `repair_source_site_id`.
        repair_source_site_id(&ctx.connection, central_sync_server_id)?;

        // First check sync status

        // Remote data was initialised
        let is_initialised = sync_status_service.is_initialised(ctx)?;

        // Initialisation request was sent and successfully processed
        let is_sync_queue_initialised = sync_status_service.is_sync_queue_initialised(ctx)?;

        // REQUEST INITIALISATION
        logger.start_step(SyncStep::PrepareInitial)?;
        if !is_sync_queue_initialised {
            self.remote.request_initialisation(&site_info).await?;
        }
        logger.done_step(SyncStep::PrepareInitial)?;

        // First push before pulling, this avoids records being pulled from central server
        // and overwriting existing records waiting to be pulled

        // We'll push records to open-mSupply first, then push to Legacy mSupply.
        // V6 push/pull only happens on remote sites; central OMS handles its own
        // mirror via the v5/v6 server endpoints, not the v6 client.
        let v6_sync = if CentralServerConfig::is_central_server() {
            None
        } else {
            match CentralServerConfig::get() {
                CentralServerConfig::NotConfigured => return Err(SyncError::V6NotConfigured),
                CentralServerConfig::IsCentralServer
                | CentralServerConfig::ForcedCentralServer
                | CentralServerConfig::StandaloneCentral => None,
                CentralServerConfig::CentralServerUrl(url) => Some(SynchroniserV6::new(
                    &url,
                    &self.sync_v5_settings,
                    self.sync_v6_version,
                )?),
            }
        };

        // PUSH V6
        logger.start_step(SyncStep::PushCentralV6)?;
        if let (true, Some(v6_sync)) = (is_initialised, &v6_sync) {
            v6_sync
                .push(&ctx.connection, batch_size.remote_push, logger)
                .await?;

            v6_sync
                .wait_for_sync_operation(
                    INTEGRATION_POLL_PERIOD_SECONDS,
                    INTEGRATION_TIMEOUT_SECONDS,
                )
                .await?;
        }
        logger.done_step(SyncStep::PushCentralV6)?;

        // PUSH
        // Only push if initialised (site data was initialised on central and successfully pulled)
        logger.start_step(SyncStep::Push)?;
        if is_initialised {
            self.remote
                .push(&ctx.connection, batch_size.remote_push, logger)
                .await?;
            self.remote
                .wait_for_sync_operation(
                    INTEGRATION_POLL_PERIOD_SECONDS,
                    INTEGRATION_TIMEOUT_SECONDS,
                )
                .await?;
        }
        logger.done_step(SyncStep::Push)?;

        // PULL CENTRAL
        logger.start_step(SyncStep::PullCentral)?;
        self.central
            .pull(&ctx.connection, batch_size.central_pull, logger)
            .await?;
        logger.done_step(SyncStep::PullCentral)?;

        // PULL REMOTE
        logger.start_step(SyncStep::PullRemote)?;
        self.remote
            .pull(&ctx.connection, batch_size.remote_pull, logger)
            .await?;

        logger.done_step(SyncStep::PullRemote)?;

        // PULL V6
        if let Some(v6_sync) = &v6_sync {
            logger.start_step(SyncStep::PullCentralV6)?;

            v6_sync
                .pull(
                    &ctx.connection,
                    batch_size.central_pull,
                    is_initialised,
                    logger,
                )
                .await?;

            logger.done_step(SyncStep::PullCentralV6)?;
        }

        // INTEGRATE RECORDS
        logger.start_step(SyncStep::Integrate)?;

        // Without the outer transaction only in maintenance mode (#840) or while initialising
        // (#845). See `integration_uses_transaction`.
        let use_transaction = integration_uses_transaction(&ctx.connection, is_initialised)?;
        let (upserts, deletes, merges) = integrate_and_translate_sync_outer(
            &self.service_provider,
            logger,
            central_sync_server_id,
            use_transaction,
        )
        .await?;

        upserts.log("Upsert");
        deletes.log("Delete");
        merges.log("Merge");

        logger.done_step(SyncStep::Integrate)?;

        if !is_initialised {
            self.remote.advance_push_cursor(&ctx.connection)?;
            if let Some(v6_sync) = &v6_sync {
                v6_sync.advance_push_cursor(&ctx.connection)?;
            }
        }

        // After a successful v5+v6 sync on a remote, ask the legacy server
        // for the v7 URL. On success, persist KV + carry cursors over and
        // kick off a v7 get_token in the background. On failure, surface the
        // error so the sync log records it and the frontend can show it.
        if !CentralServerConfig::is_central_server()
            && let Err(error) = self.try_upgrade_to_v7(ctx).await
        {
            // The v5+v6 part of the cycle finished and its records are integrated; only
            // the move to v7 was refused. Legacy central refuses it until every store on
            // the site has moved to open mSupply central, and the site keeps syncing over
            // v5/v6 until then, so the processors those records need still run:
            // transfers, reloading plugins, numbering, support uploads. Not on a site
            // that hasn't finished initialising, though: its next cycle moves the push
            // cursors past anything they write (`advance_push_cursor` above), so those
            // rows would never be pushed. There they wait, with the one-off
            // initialisation triggers below, for a cycle that completes.
            if is_initialised {
                ctx.processors_trigger.trigger_all();
            }
            return Err(error);
        }

        // Deliberately *after* try_upgrade_to_v7, and as late in the cycle as possible. On
        // first initialisation this fires site_is_initialised_trigger, whose consumers (the
        // graphql schema swap and FileSyncTrigger::start — see server/src/lib.rs) read the
        // initialisation state that SyncLogger::done writes once we return. Firing before the
        // v7 upgrade handed them a site that still looked uninitialised across a whole HTTP
        // round trip — which parked the FileSyncDriver forever (issue #12232) — and, if the
        // upgrade failed, spent the one-shot callback on a sync that never completed. Nothing
        // between here and SyncLogger::done awaits, so `done` is guaranteed to land first.
        // FileSyncDriver no longer relies on that (see FILE_SYNC_NOT_INITIALISED_DELAY), but
        // the trigger's other consumers do. V7 orders these the same way, see
        // sync_v7::sync::sync_inner.
        run_post_sync_triggers(ctx, &self.service_provider, is_initialised);

        Ok(())
    }

    async fn try_upgrade_to_v7(&self, ctx: &ServiceContext) -> Result<(), SyncError> {
        let response = match self.remote.sync_api_v5.v7_url_and_upgrade().await {
            Ok(r) => r,
            // Treat any v7_url_and_upgrade error (e.g. 503 stores_not_migrated
            // while a fleet is mid-migration) as a sync failure. The next sync
            // cycle will retry; meanwhile the frontend can show the error.
            Err(error) => return Err(SyncError::V7UpgradeFailed(error)),
        };

        switch_to_v7(&ctx.connection, response.v7_url)?;

        // The v7 token is acquired lazily at the start of the next sync cycle
        // (see `SynchroniserV7::sync`), so any get_token failure surfaces
        // through the v7 sync log instead of being lost here.
        log::info!("v7 upgrade complete; switching to v7 on next sync cycle");
        Ok(())
    }
}

/// Switch this site from sync v6 to v7, from the next sync cycle on.
pub(crate) fn switch_to_v7(
    connection: &StorageConnection,
    v7_url: String,
) -> Result<(), RepositoryError> {
    use crate::cursor_controller::CursorController;
    use repository::SyncVersion;

    // Carry v6 cursors over to v7. See `adjust_v6_cursor` for why we subtract 1.
    let v6_push = CursorController::new(KeyType::SyncPushCursorV6).get(connection)?;
    let v7_push = adjust_v6_cursor(v6_push) as u64;
    let v6_pull = CursorController::new(KeyType::SyncPullCursorV6).get(connection)?;
    let v7_pull = adjust_v6_cursor(v6_pull) as u64;

    // Queued first and in one transaction with the switch, so a failure leaves the
    // database on v6 to retry the whole move next cycle, rather than on v7 without the
    // catch-up or with it queued twice. The key_value_store cache is written before
    // the database and isn't rolled back, so after a failure here the running process
    // may still read v7 until it restarts.
    connection
        .transaction_sync(|connection| {
            // v7-only rows behind the carried-over cursors never went over v6 either way;
            // pull and push them once on v7, and push the R&R deletes v6 can't send (see
            // `catch_up`).
            let kv = KeyValueStoreRepository::new(connection);
            let now = chrono::Utc::now().naive_utc();
            let sync_request_repo = SyncRequestRepository::new(connection);
            for request in catch_up_requests(kv.get_current_site_id()?, now) {
                sync_request_repo.upsert_one(&request)?;
            }

            kv.set_string(KeyType::SettingsSyncUrl, Some(v7_url))?;
            SyncVersion::set(connection, SyncVersion::V7)?;

            log::info!("V6->V7 cursor copy: push {} -> {}", v6_push, v7_push);
            CursorController::new(KeyType::SyncPushCursorV7).update(connection, v7_push)?;
            log::info!("V6->V7 cursor copy: pull {} -> {}", v6_pull, v7_pull);
            CursorController::new(KeyType::SyncPullCursorV7).update(connection, v7_pull)
        })
        .map_err(|error| error.to_inner_error())
}

pub(crate) fn run_post_sync_triggers(
    ctx: &ServiceContext,
    service_provider: &ServiceProvider,
    was_initialised: bool,
) {
    if !was_initialised {
        service_provider.site_is_initialised_trigger.trigger();
        // Trigger ledger fix after initialisation
        service_provider.ledger_fix_trigger.trigger();
    }

    ctx.processors_trigger.trigger_all();
}

/// Async wrapper around the synchronous `integrate_and_translate_sync_buffer`.
///
/// Integration does substantial blocking DB work. Running it directly on a tokio worker
/// thread starves other tasks scheduled on the same thread — notably the GraphQL
/// subscription tasks (`sync_info`, `initialisation_status`) that need to fire updates
/// to clients while a sync is in progress. We hand the work to `spawn_blocking` so the
/// runtime can keep driving those tasks on its worker threads.
///
/// The logger is passed across the blocking boundary via `SyncLoggerHandle` because it
/// borrows the `StorageConnection`, which only exists inside the blocking closure.
async fn integrate_and_translate_sync_outer(
    service_provider: &ServiceProvider,
    logger: &mut SyncLogger<'_>,
    source_site_id: i32,
    use_transaction: bool,
) -> Result<
    (
        TranslationAndIntegrationResults,
        TranslationAndIntegrationResults,
        TranslationAndIntegrationResults,
    ),
    SyncError,
> {
    let ctx = service_provider.basic_context()?;

    let logger_handle = logger.into_handle();

    let (returned_logger_handle, result) =
        // Spawn the blocking task on a separate thread to avoid starving the async runtime and blocking other tasks while integrating
        tokio::task::spawn_blocking(move || -> Result<_, SyncError> {
            let mut logger = logger_handle.with_connection(&ctx.connection);

            let result = integrate_and_translate_sync_buffer(
                &ctx.connection,
                Some(&mut logger),
                source_site_id,
                use_transaction,
            )
            .map_err(SyncError::IntegrationError)?;

            Ok((logger.into_handle(), result))
        })
        .await
        .map_err(|e| SyncError::Other(format!("integrate join error: {e:?}")))??;

    logger.restore(returned_logger_handle);

    Ok(result)
}

/// Translation And Integration of sync buffer, pub since used in CLI
pub fn integrate_and_translate_sync_buffer(
    connection: &StorageConnection,
    mut logger: Option<&mut SyncLogger<'_>>,
    source_site_id: i32,
    use_transaction: bool,
) -> Result<
    (
        TranslationAndIntegrationResults,
        TranslationAndIntegrationResults,
        TranslationAndIntegrationResults,
    ),
    RepositoryError,
> {
    // Integration is done inside a transaction, to make sure all records are available at the same time
    // and maintain logical data integrity, with a sub transaction for every upsert and every delete
    // (needed to 'skip' errors in postgres, see IntegrationRecords.integrate).
    //
    // Without `use_transaction` (see `integration_uses_transaction`: maintenance mode, or
    // initialising) there is no outer transaction, and each
    // INTEGRATION_COMMIT_SIZE chunk commits in its own transaction instead (see `process_action`).

    // Closure, to be run in a transaction or without a transaction
    let mut integrate_and_translate = |connection: &StorageConnection| -> Result<
        (
            TranslationAndIntegrationResults,
            TranslationAndIntegrationResults,
            TranslationAndIntegrationResults,
        ),
        RepositoryError,
    > {
        let translators = all_translators();
        let table_order = pull_integration_order(&translators);

        // Seed integration progress total with the global pending count so the logger
        // reports a real total across all (action, table) batches, not just the first 10k slice.
        let total_pending = SyncBufferRepository::new(connection).count_pending(
            source_site_id,
            SyncVersion::V5V6,
            None,
            Some(&table_order),
        )? as u64;
        if let Some(logger) = logger.as_mut() {
            logger
                .progress(SyncStepProgress::Integrate, total_pending)
                .map_err(SyncLoggerError::to_repository_error)?;
        }

        let mut integrator = SyncBufferIntegrator::new(
            connection,
            &table_order,
            &translators,
            source_site_id,
            total_pending,
        );

        let upserts = integrator.process_action(SyncAction::Upsert, logger.as_deref_mut())?;
        let deletes = integrator.process_action(SyncAction::Delete, logger.as_deref_mut())?;
        let merges = integrator.process_action(SyncAction::Merge, logger.as_deref_mut())?;

        Ok((upserts, deletes, merges))
    };

    let result = if use_transaction {
        connection
            .transaction_sync(integrate_and_translate)
            .map_err::<RepositoryError, _>(|e| e.to_inner_error())?
    } else {
        integrate_and_translate(connection)?
    };

    Ok(result)
}

/// Drives integration of every pending sync buffer row for each `SyncAction`
/// (Upsert/Delete/Merge), one `INTEGRATION_BATCH_SIZE`-sized chunk per table at a time.
///
/// `done_so_far`, `total_errored`, and `last_progress_time` accumulate across every
/// `process_action` call, so the progress log reports cumulative totals and a rec/s window that
/// spans both integration and the next batch's fetch, rather than resetting between actions.
struct SyncBufferIntegrator<'a> {
    connection: &'a StorageConnection,
    table_order: &'a [&'a str],
    translators: &'a SyncTranslators,
    source_site_id: i32,
    total_pending: u64,
    done_so_far: u64,
    total_errored: u32,
    last_progress_time: Instant,
}

impl<'a> SyncBufferIntegrator<'a> {
    fn new(
        connection: &'a StorageConnection,
        table_order: &'a [&'a str],
        translators: &'a SyncTranslators,
        source_site_id: i32,
        total_pending: u64,
    ) -> Self {
        Self {
            connection,
            table_order,
            translators,
            source_site_id,
            total_pending,
            done_so_far: 0,
            total_errored: 0,
            // Reset *after* each log, so the next batch's rec/s window covers both the fetch of
            // the next 10k records and their integration.
            last_progress_time: Instant::now(),
        }
    }

    /// Process every pending row for a single `SyncAction`, one `INTEGRATION_BATCH_SIZE`-sized
    /// chunk per table at a time, accumulating progress into `self`.
    fn process_action(
        &mut self,
        action: SyncAction,
        mut logger: Option<&mut SyncLogger>,
    ) -> Result<TranslationAndIntegrationResults, RepositoryError> {
        let mut integrator = TranslationAndIntegration::new(self.connection);
        let table_order = self.table_order.iter().copied();
        // Get ordered table names, for upsert we sort in referential constraint order
        // and for delete in reverse of referential constraint order
        let tables: Vec<&str> = match action {
            SyncAction::Upsert => table_order.collect(),
            SyncAction::Delete => table_order.rev().collect(),
            SyncAction::Merge => table_order.collect(),
        };
        for table in tables {
            loop {
                let fetch_started = Instant::now();
                let records = get_sync_buffer_for_table(
                    self.connection,
                    action.clone(),
                    table,
                    self.source_site_id,
                    INTEGRATION_BATCH_SIZE,
                )?;
                let fetch_time = fetch_started.elapsed();
                if records.is_empty() {
                    break;
                }
                let batch_size = records.len() as u64;
                let integrate_started = Instant::now();
                // One transaction per `INTEGRATION_COMMIT_SIZE` chunk of the fetched batch.
                // Inside the outer integration transaction this reuses it and changes nothing.
                // Without it (maintenance mode, or initialising) each chunk commits on its own,
                // instead of a WAL flush for every record and every buffer mark, which on
                // Postgres made integration commit-bound. A failing write does not abort the
                // chunk: its record is marked errored and the chunk carries on. On Postgres each
                // write (a row and its changelog row) is a savepoint inside it; SQLite only undoes
                // the failing statement. Either way the record's earlier writes are not undone
                // (#847). A crash loses at most the chunk in progress, and its buffer marks roll
                // back with it, so those rows are pending again.
                let mut batch_errors = 0;
                for chunk in records.chunks(INTEGRATION_COMMIT_SIZE) {
                    batch_errors += self
                        .connection
                        .transaction_sync(|_| {
                            integrator.translate_and_integrate_sync_records(chunk, self.translators)
                        })
                        .map_err(|error| error.to_inner_error())?;
                }
                let integrate_time = integrate_started.elapsed();
                self.done_so_far += batch_size;
                self.total_errored += batch_errors;

                let elapsed = self.last_progress_time.elapsed();
                let rec_per_sec = if elapsed.as_secs_f64() > 0.0 {
                    batch_size as f64 / elapsed.as_secs_f64()
                } else {
                    0.0
                };
                // Fetch vs integrate split for this batch, to tell a slow buffer query from slow
                // translation and upserts. The rec/s window also covers the progress write.
                log::info!(
                    "Integration progress - table: {table}, integrated: {}, total: {}, errored: {} ({:.1} rec/s; fetch {:.2}s, integrate {:.2}s)",
                    self.done_so_far,
                    self.total_pending,
                    self.total_errored,
                    rec_per_sec,
                    fetch_time.as_secs_f64(),
                    integrate_time.as_secs_f64(),
                );
                self.last_progress_time = Instant::now();

                if let Some(logger) = logger.as_deref_mut() {
                    logger
                        .progress(
                            SyncStepProgress::Integrate,
                            self.total_pending.saturating_sub(self.done_so_far),
                        )
                        .map_err(SyncLoggerError::to_repository_error)?;
                }
            }
        }
        Ok(integrator.result)
    }
}

#[cfg(test)]
mod tests {
    use repository::mock::MockDataInserts;

    use crate::test_helpers::{ServiceTestContext, setup_all_and_service_provider};

    use super::*;

    /// Without the outer transaction each batch commits on its own (maintenance mode #840, or
    /// initialising #845).
    /// Both shapes must integrate the same rows and mark a failing one as an error, rather than
    /// the failure aborting its batch.
    #[actix_rt::test]
    async fn integration_with_and_without_the_outer_transaction_agree() {
        use crate::sync::test::test_data::unit;
        use repository::{IntegrationResult, SyncBufferRowInsert, UnitRowRepository};

        for use_transaction in [true, false] {
            let ServiceTestContext { connection, .. } = setup_all_and_service_provider(
                &format!("integration_with_and_without_outer_transaction_{use_transaction}"),
                MockDataInserts::none(),
            )
            .await;

            let good = unit::test_pull_upsert_records();
            let mut rows: Vec<SyncBufferRowInsert> = good
                .iter()
                .map(|record| SyncBufferRowInsert::from(record.sync_buffer_row.clone()))
                .collect();
            // Missing every required field, so translation fails for this row alone.
            rows.push(SyncBufferRowInsert {
                record_id: "broken_unit".to_string(),
                data: repository::SyncRecordData(serde_json::json!({ "ID": "broken_unit" })),
                ..rows[0].clone()
            });
            SyncBufferRepository::new(&connection)
                .insert_many(&rows)
                .unwrap();

            integrate_and_translate_sync_buffer(&connection, None, 0, use_transaction).unwrap();

            for record in &good {
                assert!(
                    UnitRowRepository::new(&connection)
                        .find_one_by_id(&record.sync_buffer_row.record_id)
                        .unwrap()
                        .is_some(),
                    "use_transaction={use_transaction}: {} not integrated",
                    record.sync_buffer_row.record_id
                );
            }
            let buffer = SyncBufferRepository::new(&connection).get_all().unwrap();
            assert!(buffer.iter().all(|row| row.is_integrated));
            let broken = buffer
                .iter()
                .find(|row| row.record_id == "broken_unit")
                .unwrap();
            assert_eq!(broken.integration_result, Some(IntegrationResult::Error));
        }
    }

    /// An invoice deleted in legacy mSupply arrives with its line deletes in the same sync.
    /// The lines have to be deleted before the invoice, or the invoice delete fails on the
    /// lines' foreign key and the invoice stays, with no lines (#3067).
    #[actix_rt::test]
    async fn legacy_delete_of_an_invoice_and_its_lines_in_one_sync() {
        use repository::{
            InvoiceLineRow, InvoiceLineRowRepository, InvoiceRow, InvoiceRowRepository,
            SyncBufferRowInsert, SyncRecordData,
            mock::{mock_item_a, mock_name_a, mock_store_a},
        };

        let ServiceTestContext { connection, .. } = setup_all_and_service_provider(
            "legacy_delete_of_an_invoice_and_its_lines_in_one_sync",
            MockDataInserts::all(),
        )
        .await;

        let invoice = InvoiceRow {
            id: "deleted_in_legacy".to_string(),
            name_id: mock_name_a().id,
            store_id: mock_store_a().id,
            ..Default::default()
        };
        InvoiceRowRepository::new(&connection)
            .upsert_one(&invoice)
            .unwrap();
        let line_ids = ["deleted_in_legacy_line_1", "deleted_in_legacy_line_2"];
        for line_id in line_ids {
            InvoiceLineRowRepository::new(&connection)
                .upsert_one(&InvoiceLineRow {
                    id: line_id.to_string(),
                    invoice_id: invoice.id.clone(),
                    item_id: mock_item_a().id,
                    ..Default::default()
                })
                .unwrap();
        }

        // Legacy mSupply makes the user delete the lines first, so they come first in the sync
        let delete = |table_name: &str, record_id: &str| SyncBufferRowInsert {
            table_name: table_name.to_string(),
            record_id: record_id.to_string(),
            action: SyncAction::Delete,
            data: SyncRecordData(serde_json::json!({})),
            ..Default::default()
        };
        SyncBufferRepository::new(&connection)
            .insert_many(&[
                delete("trans_line", line_ids[0]),
                delete("trans_line", line_ids[1]),
                delete("transact", &invoice.id),
            ])
            .unwrap();

        integrate_and_translate_sync_buffer(&connection, None, 0, true).unwrap();

        let errors: Vec<String> = SyncBufferRepository::new(&connection)
            .get_all()
            .unwrap()
            .into_iter()
            .filter_map(|row| row.integration_error)
            .collect();
        assert_eq!(errors, Vec::<String>::new());
        for line_id in line_ids {
            assert_eq!(
                InvoiceLineRowRepository::new(&connection).find_one_by_id(line_id),
                Ok(None)
            );
        }
        assert_eq!(
            InvoiceRowRepository::new(&connection).find_one_by_id(&invoice.id),
            Ok(None)
        );
    }

    /// A requisition deleted in legacy mSupply arrives with its line deletes in the same sync.
    /// The lines have to be deleted before the requisition, or the requisition delete fails on
    /// the lines' foreign key and the requisition stays.
    #[actix_rt::test]
    async fn legacy_delete_of_a_requisition_and_its_lines_in_one_sync() {
        use repository::{
            mock::{mock_item_a, mock_name_a, mock_store_a},
            RequisitionLineRow, RequisitionLineRowRepository, RequisitionRow,
            RequisitionRowRepository, SyncBufferRowInsert, SyncRecordData,
        };

        let ServiceTestContext { connection, .. } = setup_all_and_service_provider(
            "legacy_delete_of_a_requisition_and_its_lines_in_one_sync",
            MockDataInserts::all(),
        )
        .await;

        let requisition = RequisitionRow {
            id: "deleted_in_legacy".to_string(),
            name_id: mock_name_a().id,
            store_id: mock_store_a().id,
            ..Default::default()
        };
        RequisitionRowRepository::new(&connection)
            .upsert_one(&requisition)
            .unwrap();
        let line_ids = ["deleted_in_legacy_line_1", "deleted_in_legacy_line_2"];
        for line_id in line_ids {
            RequisitionLineRowRepository::new(&connection)
                .upsert_one(&RequisitionLineRow {
                    id: line_id.to_string(),
                    requisition_id: requisition.id.clone(),
                    item_id: mock_item_a().id,
                    ..Default::default()
                })
                .unwrap();
        }

        // Legacy mSupply makes the user delete the lines first, so they come first in the sync
        let delete = |table_name: &str, record_id: &str| SyncBufferRowInsert {
            table_name: table_name.to_string(),
            record_id: record_id.to_string(),
            action: SyncAction::Delete,
            data: SyncRecordData(serde_json::json!({})),
            ..Default::default()
        };
        SyncBufferRepository::new(&connection)
            .insert_many(&[
                delete("requisition_line", line_ids[0]),
                delete("requisition_line", line_ids[1]),
                delete("requisition", &requisition.id),
            ])
            .unwrap();

        integrate_and_translate_sync_buffer(&connection, None, 0, true).unwrap();

        let errors: Vec<String> = SyncBufferRepository::new(&connection)
            .get_all()
            .unwrap()
            .into_iter()
            .filter_map(|row| row.integration_error)
            .collect();
        assert_eq!(errors, Vec::<String>::new());
        for line_id in line_ids {
            assert_eq!(
                RequisitionLineRowRepository::new(&connection).find_one_by_id(line_id),
                Ok(None)
            );
        }
        assert_eq!(
            RequisitionRowRepository::new(&connection).find_one_by_id(&requisition.id),
            Ok(None)
        );
    }

    /// A crash part way through integration. With the outer transaction it loses everything.
    /// Without it (how an initialising site integrates, #845) the chunks before the crash stay
    /// committed, and the next run integrates only the rest instead of starting over.
    #[actix_rt::test]
    async fn integration_without_the_outer_transaction_resumes_after_a_crash() {
        use repository::{SyncBufferRowInsert, UnitRowRepository};

        // Fails marking this row integrated, which aborts the run like a crash would.
        const CRASH_RECORD_ID: &str = "crash_here";
        let (create_crash_trigger, drop_crash_trigger) = if cfg!(feature = "postgres") {
            (
                format!(
                    r#"
                    CREATE FUNCTION simulated_crash() RETURNS trigger AS $$
                    BEGIN RAISE EXCEPTION 'simulated crash'; END $$ LANGUAGE plpgsql;
                    CREATE TRIGGER simulated_crash BEFORE UPDATE ON sync_buffer FOR EACH ROW
                    WHEN (NEW.record_id = '{CRASH_RECORD_ID}' AND NEW.is_integrated)
                    EXECUTE FUNCTION simulated_crash();
                    "#
                ),
                "DROP TRIGGER simulated_crash ON sync_buffer;",
            )
        } else {
            (
                format!(
                    r#"
                    CREATE TRIGGER simulated_crash BEFORE UPDATE ON sync_buffer
                    WHEN NEW.record_id = '{CRASH_RECORD_ID}' AND NEW.is_integrated
                    BEGIN SELECT RAISE(ABORT, 'simulated crash'); END;
                    "#
                ),
                "DROP TRIGGER simulated_crash;",
            )
        };

        for use_transaction in [true, false] {
            let ServiceTestContext { connection, .. } = setup_all_and_service_provider(
                &format!("integration_resumes_after_a_crash_{use_transaction}"),
                MockDataInserts::none(),
            )
            .await;

            // Two full chunks, then one more row. The crash is in the second chunk.
            let template = SyncBufferRowInsert::from(
                crate::sync::test::test_data::unit::test_pull_upsert_records()[0]
                    .sync_buffer_row
                    .clone(),
            );
            let crash_index = INTEGRATION_COMMIT_SIZE + 10;
            let rows: Vec<SyncBufferRowInsert> = (0..INTEGRATION_COMMIT_SIZE * 2 + 1)
                .map(|index| {
                    let id = if index == crash_index {
                        CRASH_RECORD_ID.to_string()
                    } else {
                        format!("unit_{index:04}")
                    };
                    SyncBufferRowInsert {
                        record_id: id.clone(),
                        data: repository::SyncRecordData(serde_json::json!({
                            "ID": id,
                            "units": format!("Unit {index}"),
                            "comment": "",
                            "order_number": index,
                        })),
                        ..template.clone()
                    }
                })
                .collect();
            SyncBufferRepository::new(&connection)
                .insert_many(&rows)
                .unwrap();
            connection.batch_execute(&create_crash_trigger).unwrap();

            // The trigger's error, not some earlier failure, so the rollback below is really tested.
            let error = integrate_and_translate_sync_buffer(&connection, None, 0, use_transaction)
                .unwrap_err();
            assert!(
                format!("{error:?}").contains("simulated crash"),
                "{error:?}"
            );

            let buffer = SyncBufferRepository::new(&connection).get_all().unwrap();
            let integrated: Vec<_> = buffer.iter().filter(|row| row.is_integrated).collect();
            let unit_count = UnitRowRepository::new(&connection)
                .find_many_by_id(
                    &rows
                        .iter()
                        .map(|row| row.record_id.clone())
                        .collect::<Vec<_>>(),
                )
                .unwrap()
                .len();
            if use_transaction {
                assert!(integrated.is_empty(), "the crash rolls back every chunk");
                assert_eq!(unit_count, 0);
                continue;
            }
            // Exactly the first chunk committed, with its rows and their buffer marks.
            assert_eq!(
                integrated
                    .iter()
                    .map(|row| row.record_id.as_str())
                    .collect::<Vec<_>>(),
                rows[..INTEGRATION_COMMIT_SIZE]
                    .iter()
                    .map(|row| row.record_id.as_str())
                    .collect::<Vec<_>>()
            );
            assert_eq!(unit_count, INTEGRATION_COMMIT_SIZE);

            // Restart: only the pending rows are integrated, the first chunk isn't touched again.
            connection.batch_execute(drop_crash_trigger).unwrap();
            integrate_and_translate_sync_buffer(&connection, None, 0, use_transaction).unwrap();

            let resumed = SyncBufferRepository::new(&connection).get_all().unwrap();
            assert!(resumed.iter().all(|row| row.is_integrated));
            for before in integrated {
                let after = resumed
                    .iter()
                    .find(|row| row.cursor == before.cursor)
                    .unwrap();
                assert_eq!(after.integration_datetime, before.integration_datetime);
            }
            assert!(
                UnitRowRepository::new(&connection)
                    .find_one_by_id(CRASH_RECORD_ID)
                    .unwrap()
                    .is_some()
            );
        }
    }

    #[actix_rt::test]
    async fn test_disabled_sync() {
        let ServiceTestContext {
            service_provider, ..
        } = setup_all_and_service_provider("test_disabled_sync", MockDataInserts::none()).await;

        // 0.0.0.0:0 should hopefully be always unreachable and valid url

        let ctx = service_provider.basic_context().unwrap();
        let service = &service_provider.settings;
        let s = SynchroniserV5V6::new(
            SyncSettings {
                url: "http://0.0.0.0:0".to_string(),
                ..Default::default()
            },
            service_provider.clone(),
        )
        .unwrap();

        // First check that synch fails (due to wrong url)
        assert!(s.sync().await.is_err());

        // Check that disabling return Ok(())
        service.disable_sync(&ctx).unwrap();
        assert!(s.sync().await.is_ok());
    }
}
