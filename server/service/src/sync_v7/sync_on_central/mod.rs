use std::{
    collections::HashMap,
    sync::{Arc, RwLock},
};

use chrono::Utc;
use repository::{
    ChangelogCondition, ChangelogFilter, EqualFilter, KeyType, KeyValueStoreRepository,
    NameRowRepository, Pagination, PatientFilter, PatientRepository, PatientSort, PatientSortField,
    RepositoryError, SiteFilter, SiteRepository, SiteRow, SiteRowRepository, SourceSiteId,
    StorageConnection, SyncBufferRepository, SyncVersion, is_unnamed_patient_id,
    migrations::Version,
    syncv7::{SiteLockError, SyncError},
};
use thiserror::Error;
use util::format_error;

use crate::{
    apis::patient_v4::PatientV4,
    processors::ProcessorType,
    programs::patient::patient_updated::activate_patient_name_store_join,
    request_log,
    service_provider::{ServiceContext, ServiceProvider},
    static_files::{StaticFile, StaticFileService},
    sync::{
        ActiveStoresOnSite, CentralServerConfig, GetActiveStoresOnSiteError,
        api::{SyncApiSettings, SyncApiV5},
        settings::SYNC_V5_VERSION,
        sync_api_pause::{
            SYNC_API_PAUSED_MESSAGE, is_sync_api_paused, remote_knows_sync_api_paused,
        },
    },
    sync_v7::{
        api::{
            Common, download_file,
            get_token::{GetTokenInput, GetTokenOutput},
            patient_data_for_site, patient_search, pull, push,
            status::{self},
        },
        sync::{SyncBatchV7, sync_record_to_buffer_row},
        translations::SendContext,
        validate_translate_integrate::{SyncContext, validate_translate_integrate},
    },
    tender_document::is_tender_document_file,
};

/// Map a `spawn_blocking` join failure (panic or cancellation) into `SyncError`.
fn join_error(e: tokio::task::JoinError) -> SyncError {
    SyncError::Other(format!("blocking join error: {0}", format_error(&e)))
}

/// TODO: revisit token format
pub async fn get_token(
    service_provider: Arc<ServiceProvider>,
    input: GetTokenInput,
) -> Result<GetTokenOutput, SyncError> {
    if !CentralServerConfig::is_central_server() {
        return Err(SyncError::NotACentralServer);
    }

    let central_version = Version::from_package_json();
    if input.version > central_version {
        return Err(SyncError::SyncVersionMismatch {
            central: central_version,
            remote: input.version,
        });
    }

    let sp = service_provider.clone();
    let (site, input) = request_log::spawn_blocking(move || {
        let ctx = sp.basic_context()?;

        let site = get_site_by_name(&ctx.connection, &input.name)?
            .ok_or(SyncError::InvalidSiteNameOrPassword)?;

        // Reject before password check — a remote must not authenticate as the central site itself.
        let central_site_id = SourceSiteId::CurrentSiteId
            .get_id(&ctx.connection)?
            .ok_or(SyncError::SiteIdNotSet)?;
        if site.id == central_site_id {
            log::warn!(
                "Device with hardware_id: {} attempted to authenticate as the central site (name: {}, id: {}). Rejecting.",
                input.hardware_id,
                input.name,
                site.id
            );
            return Err(SyncError::InvalidSiteNameOrPassword);
        }

        let valid = bcrypt::verify(&input.password_sha256, &site.hashed_password)
            .map_err(SyncError::other)?;
        if !valid {
            return Err(SyncError::InvalidSiteNameOrPassword);
        }
        request_log::record_site(site.id);

        Ok((site, input))
    })
    .await
    .map_err(join_error)??;

    let site = ensure_site_is_v7(&service_provider, site, &input).await?;

    request_log::spawn_blocking(move || {
        let ctx = service_provider.basic_context()?;

        // name + password were verified above; relaxing here lets a site re-pair from a new machine.
        let relax_checks = ctx.relax_hardware_id_token_checks;

        ctx.connection
            .transaction_sync(|connection| {
                // Multi device is the per-site equivalent of the relax flag — both
                // bypass the single-device guards.
                let skip_guards = relax_checks || site.is_multi_device;

                if !skip_guards && site.token.is_some() {
                    return Err(SyncError::TokenAlreadyAllocated);
                }

                let hardware_id = match &site.hardware_id {
                    Some(existing) if !skip_guards && existing != &input.hardware_id => {
                        return Err(SyncError::HardwareIdMismatch);
                    }
                    _ => input.hardware_id.clone(),
                };

                // Multi device sites share a token: reuse the existing one, otherwise mint a new one.
                let token = match (site.is_multi_device, site.token.clone()) {
                    (true, Some(existing)) => existing,
                    _ => util::uuid::uuid(),
                };

                // Capture site metadata at token allocation (the start of a sync
                // session). app_name/app_version are reported by the remote and
                // identify it; last_connection is its most recent request. #11784
                SiteRowRepository::new(connection).upsert(&SiteRow {
                    hardware_id: Some(hardware_id),
                    token: Some(token.clone()),
                    app_name: Some(input.app_name.clone()),
                    app_version: Some(input.version.to_string()),
                    last_connection_datetime: Some(Utc::now().naive_utc()),
                    ..site.clone()
                })?;

                let central_site_id = SourceSiteId::CurrentSiteId
                    .get_id(connection)?
                    .ok_or(SyncError::SiteIdNotSet)?;

                Ok(GetTokenOutput {
                    token,
                    site_id: site.id,
                    central_site_id,
                })
            })
            .map_err(|e| e.to_inner_error())
    })
    .await
    .map_err(join_error)?
}

/// Gate that only lets a site through `get_token` once COMS itself shows it as
/// v7 — which happens exclusively via sync (the legacy server sets
/// `site.sync_version = "v7"`, that row syncs COGS->COMS and is integrated by
/// `SiteTranslation`). COMS never flips its own site row here.
///
/// - Already v7 on COMS: returns it unchanged. This is the only success path, and
///   it is reached only after the updated `site` row has synced *and integrated*
///   into COMS. Because COMS integrates a sync cycle's pulled records in order,
///   by that point the site's store records (pulled earlier) are integrated too —
///   so the site has complete data before it can pull over v7.
/// - Not yet v7 on COMS: still asks the legacy server to transition the site
///   (`v7_url_and_upgrade`). The legacy server refuses with `stores_not_migrated`
///   until every store's data has been moved to COMS — that error is propagated
///   unchanged so ROMS retries. On success the legacy server has flipped to v7,
///   but COMS must wait for that to arrive via sync, so we return
///   `WaitingForCentralV7Upgrade` rather than upgrading locally — after
///   triggering COMS's own sync, so the wait is seconds, not a sync interval.
///
/// - Sync API paused (including maintenance mode): refuses with the pause error
///   before any of the above. The site could not initialise anyway, since every
///   pull is refused while paused, so there is no point asking the legacy server
///   to transition it or triggering a COMS sync the pause would skip. An already
///   v7 site still gets its token, so an initialised remote can report the pause.
///
/// Acquires a connection per DB touch rather than holding one across the legacy
/// server roundtrip, so a pool slot isn't tied up during the network call.
async fn ensure_site_is_v7(
    service_provider: &ServiceProvider,
    site: SiteRow,
    input: &GetTokenInput,
) -> Result<SiteRow, SyncError> {
    if site.sync_version == SyncVersion::V7 {
        return Ok(site);
    }

    let ctx = service_provider.basic_context()?;
    if is_sync_api_paused(&ctx.connection)? {
        return Err(sync_api_paused_error(&input.version));
    }
    let api_v5 = build_v5_api_for_request(&ctx.connection, input)?;

    // Ask the legacy server to transition the site to v7. This is idempotent:
    // it returns `stores_not_migrated` until all the site's stores have been
    // moved to COMS, and on success flips the legacy `site.sync_version` to v7.
    api_v5.v7_url_and_upgrade().await.map_err(|error| {
        if error.is_connection() {
            SyncError::ConnectionError {
                url: api_v5.url.to_string(),
                e: format_error(&error),
            }
        } else {
            // Includes `stores_not_migrated` while a fleet is mid-migration —
            // ROMS surfaces it and retries on the next sync.
            SyncError::other(error)
        }
    })?;

    // The legacy server has accepted the upgrade, but COMS must not flip its own
    // site row: the v7 status has to arrive via sync (and integration) so that we
    // don't let ROMS initialise before this site's data is fully integrated on
    // COMS. ROMS retries; the early return above succeeds once the v7 `site` row
    // has synced + integrated.
    //
    // That arrival only happens on a COMS sync cycle, so kick one off now rather
    // than leaving ROMS to wait out COMS's sync interval
    // (open-msupply-frontend#504 — ROMS retries for ~a minute before showing the
    // error). The trigger's single-slot channel coalesces: concurrent get_token
    // calls while a sync is already queued are no-ops, and deliberately NOT
    // triggering on the `stores_not_migrated` path above — that needs stores
    // moved to COMS by an operator, which no sync cycle can do.
    service_provider.sync_trigger.trigger();
    Err(SyncError::WaitingForCentralV7Upgrade)
}

/// Build a SyncApiV5 using the requesting site's credentials, the
/// hardware_id from the request, and the sync URL configured locally on this
/// OMS-central server (the legacy server's URL).
fn build_v5_api_for_request(
    connection: &StorageConnection,
    input: &GetTokenInput,
) -> Result<SyncApiV5, SyncError> {
    let server_url = KeyValueStoreRepository::new(connection)
        .get_string(KeyType::SettingsSyncUrl)?
        .ok_or_else(|| SyncError::Other("Key Value Store missing legacy sync URL".to_string()))?;

    let settings = SyncApiSettings {
        server_url,
        username: input.name.clone(),
        password_sha256: input.password_sha256.clone(),
        site_uuid: input.hardware_id.clone(),
        app_version: input.version.to_string(),
        app_name: input.app_name.clone(),
        sync_version: SYNC_V5_VERSION.to_string(),
    };

    SyncApiV5::new(settings).map_err(|e| SyncError::Other(format_error(&e)))
}

fn get_site_by_name(
    connection: &StorageConnection,
    name: &str,
) -> Result<Option<SiteRow>, SyncError> {
    Ok(SiteRowRepository::new(connection).find_one_by_name_case_insensitive(name)?)
}

fn get_site_by_token(
    connection: &StorageConnection,
    token: &str,
) -> Result<Option<SiteRow>, SyncError> {
    let rows = SiteRepository::new(connection).query(
        Pagination::one(),
        Some(SiteFilter::new().token(EqualFilter::equal_to(token.to_string()))),
        None,
    )?;
    Ok(rows.into_iter().next())
}

fn validate(
    service_provider: &ServiceProvider,
    common: &Common,
) -> Result<(SiteRow, ServiceContext), SyncError> {
    if !CentralServerConfig::is_central_server() {
        return Err(SyncError::NotACentralServer);
    }

    let central_version = Version::from_package_json();
    if common.version > central_version {
        return Err(SyncError::SyncVersionMismatch {
            central: central_version,
            remote: common.version.clone(),
        });
    }

    let ctx = service_provider.basic_context().map_err(SyncError::other)?;

    let site =
        get_site_by_token(&ctx.connection, &common.token)?.ok_or(SyncError::TokenNotFound)?;
    // Before the checks below, so a refused request still names the site whose token it sent
    request_log::record_site(site.id);

    // The token above already identified the site; the hardware-id match is the
    // relaxable part — bypassed by the relax flag or a multi device site.
    let skip_hardware_id_check = ctx.relax_hardware_id_token_checks || site.is_multi_device;
    if !skip_hardware_id_check {
        match site.hardware_id.as_deref() {
            Some(id) if id == common.hardware_id => {}
            _ => return Err(SyncError::HardwareIdMismatch),
        }
    }

    // Defense in depth: any v7 endpoint must refuse a site that has not been
    // transitioned to v7. Normally `get_token` already flipped this on first
    // call, but a stale token from a downgraded site would otherwise sneak in.
    if site.sync_version != SyncVersion::V7 {
        return Err(SyncError::SiteIsNotV7);
    }

    if let Some(lock) = check_site_lock(site.id) {
        return Err(SyncError::SiteLockError(lock));
    }

    // Record that the remote made an authenticated request (throttled to once a
    // minute). Runs here so it covers every v7 endpoint. Best-effort: never fail
    // a sync request because metadata bookkeeping failed. #11784
    if let Err(e) = crate::site::sync_metadata::record_site_connection(
        &ctx.connection,
        &site,
        Some(common.app_name.clone()),
        Some(common.version.to_string()),
        Utc::now().naive_utc(),
    ) {
        log::warn!(
            "Failed to record last_connection for site {}: {:?}",
            site.id,
            e
        );
    }

    Ok((site, ctx))
}

/// `validate` for endpoints that move records or files, which central refuses while inbound
/// sync is paused. `get_token` and `site_status` skip this so remotes can report the state.
fn validate_unpaused(
    service_provider: &ServiceProvider,
    common: &Common,
) -> Result<(SiteRow, ServiceContext), SyncError> {
    let (site, ctx) = validate(service_provider, common)?;
    if is_sync_api_paused(&ctx.connection)? {
        return Err(sync_api_paused_error(&common.version));
    }
    Ok((site, ctx))
}

/// `SyncApiPaused`, or for a remote too old to read it the same news as a `ConnectionError`
/// (see `FIRST_VERSION_WITH_SYNC_API_PAUSED`)
fn sync_api_paused_error(remote_version: &Version) -> SyncError {
    if remote_knows_sync_api_paused(remote_version) {
        SyncError::SyncApiPaused
    } else {
        SyncError::ConnectionError {
            url: String::new(),
            e: SYNC_API_PAUSED_MESSAGE.to_string(),
        }
    }
}

/// Names the site whose token `common` carries in the request log, for a request that doesn't
/// otherwise authenticate a site (the central user login check). Refuses nothing.
pub fn record_v7_site_for_request_log(service_provider: &ServiceProvider, common: &Common) {
    let Ok(ctx) = service_provider.basic_context() else {
        return;
    };
    if let Ok(Some(site)) = get_site_by_token(&ctx.connection, &common.token) {
        request_log::record_site(site.id);
    }
}

/// Validate v7 bearer-token site auth for endpoints living outside this module's
/// route scope (e.g. the tus file upload in the server crate). Same checks as
/// every v7 endpoint; local to central's DB, no legacy server involved.
pub fn validate_v7_site_auth(
    service_provider: &ServiceProvider,
    common: &Common,
) -> Result<SiteRow, SyncError> {
    validate(service_provider, common).map(|(site, _)| site)
}

/// Serve file bytes to a remote site over the v7 (bearer-token) transport. The v6
/// equivalent is `sync::sync_on_central::download_file`; only auth differs — the
/// on-disk lookup is shared via `StaticFileService::open_sync_file`.
pub async fn download_file(
    service_provider: Arc<ServiceProvider>,
    common: Common,
    input: download_file::Input,
    base_dir: String,
) -> Result<(actix_files::NamedFile, StaticFile), SyncError> {
    request_log::spawn_blocking(move || {
        let (_site, ctx) = validate_unpaused(&service_provider, &common)?;

        log::info!(
            "Sending file to v7 remote site for table: {}, record: {}, file: {}",
            input.table_name,
            input.record_id,
            input.id
        );

        let file_id = input.id;
        // Tender documents never leave central
        if is_tender_document_file(&ctx.connection, &input.table_name, &file_id)? {
            return Err(SyncError::SyncFileNotFound(file_id));
        }

        let map_err = |e: anyhow::Error| SyncError::Other(format!("{e:#}"));
        let service = StaticFileService::new(&base_dir).map_err(map_err)?;
        service
            .open_sync_file(input.table_name, input.record_id, &file_id)
            .map_err(map_err)?
            .ok_or_else(|| SyncError::SyncFileNotFound(file_id.clone()))
    })
    .await
    .map_err(join_error)?
}

pub async fn site_status(
    service_provider: Arc<ServiceProvider>,
    common: Common,
) -> status::Response {
    request_log::spawn_blocking(move || {
        let (site, ctx) = validate(&service_provider, &common)?;
        let central_site_id = SourceSiteId::CurrentSiteId
            .get_id(&ctx.connection)?
            .ok_or(SyncError::SiteIdNotSet)?;
        Ok(status::Output {
            site_id: site.id,
            central_site_id,
            is_multi_device_site: site.is_multi_device,
            is_sync_api_paused: is_sync_api_paused(&ctx.connection)?,
        })
    })
    .await
    .map_err(join_error)?
}

/// Send Records to a remote open-mSupply Server
pub async fn pull(
    service_provider: Arc<ServiceProvider>,
    common: Common,
    input: pull::Input,
) -> pull::Response {
    request_log::spawn_blocking(move || {
        let (site, ctx) = validate_unpaused(&service_provider, &common)?;

        let base = if site.is_multi_device {
            ChangelogFilter::multi_device_all_data_for_site(site.id, input.is_initialising, None)
        } else {
            ChangelogFilter::all_data_for_site(site.id, input.is_initialising, None)
        };
        let filter = match input.filter {
            Some(extra) => ChangelogCondition::And(vec![base, extra]),
            None => base,
        };

        let batch = SyncBatchV7::generate(
            &SendContext {
                connection: &ctx.connection,
                receiver_version: Some(&common.version),
            },
            filter,
            input.cursor,
            Some(input.batch_size),
        )?;

        // Load test analyses these logs
        log::info!(
            "sync_v7 pull site_id={} records={} remaining={}",
            site.id,
            batch.records.len(),
            batch.remaining
        );

        // A pull batch with nothing remaining means the remote has fully caught
        // up: record last_sync (and first_sync on the initial sync). Best-effort.
        // #11784
        if batch.remaining == 0
            && let Err(e) = crate::site::sync_metadata::record_site_full_pull(
                &ctx.connection,
                site.id,
                input.is_initialising,
                Utc::now().naive_utc(),
            )
        {
            log::warn!("Failed to record last_sync for site {}: {:?}", site.id, e);
        }

        Ok(batch)
    })
    .await
    .map_err(join_error)?
}

pub async fn patient_search(
    service_provider: Arc<ServiceProvider>,
    common: Common,
    input: patient_search::Input,
) -> patient_search::Response {
    request_log::spawn_blocking(move || {
        let (_, ctx) = validate_unpaused(&service_provider, &common)?;

        let patient_search::Input {
            filter,
            limit,
            offset,
        } = input;
        // Whatever the remote sent, central's search never returns a store's
        // unnamed patient (spec/prescriptions rules › the unnamed patient):
        // an older remote doesn't know to ask.
        let filter = PatientFilter {
            exclude_unnamed: true,
            ..filter
        };

        let rows = match limit {
            // A page: name order, then date of birth (ties broken by id, so
            // pages don't overlap),
            // and no count — the remote asks for one more than it shows to
            // know whether there are more.
            // Central has every site's patients, so a broad search can match
            // millions, and sorting them is the slow part: the pages only
            // cover the first SEARCH_MATCH_CAP found (PatientRepository::query_capped).
            Some(limit) => PatientRepository::new(&ctx.connection).query_capped(
                Pagination {
                    limit,
                    offset: offset.unwrap_or(0),
                },
                Some(filter),
                Some(PatientSort {
                    key: PatientSortField::Name,
                    desc: None,
                }),
                None,
                PatientRepository::SEARCH_MATCH_CAP,
            )?,
            // A remote from before the page was added, which shows every match
            // it gets: at most SEARCH_MATCH_CAP of them, unsorted and
            // uncounted, as a broad search would otherwise read and send
            // millions.
            None => PatientRepository::new(&ctx.connection).query(
                Pagination {
                    limit: PatientRepository::SEARCH_MATCH_CAP,
                    offset: 0,
                },
                Some(filter),
                None,
                None,
            )?,
        };

        Ok(patients_v4(&ctx.connection, rows)?)
    })
    .await
    .map_err(join_error)?
}

/// The patients central's search returns. A next of kin linked to a name shows
/// as that name, as on the patient node.
fn patients_v4(
    connection: &StorageConnection,
    rows: Vec<repository::NameRow>,
) -> Result<Vec<PatientV4>, RepositoryError> {
    let ids: Vec<String> = rows
        .iter()
        .filter_map(|row| row.next_of_kin_id.clone())
        .collect();
    let next_of_kin_names: HashMap<String, String> = NameRowRepository::new(connection)
        .find_many_by_id(&ids)?
        .into_iter()
        .map(|row| (row.id, row.name))
        .collect();

    Ok(rows
        .into_iter()
        .map(|row| {
            let linked_name = row
                .next_of_kin_id
                .as_ref()
                .and_then(|id| next_of_kin_names.get(id).cloned());
            let mut patient = name_row_to_patient_v4(row);
            if linked_name.is_some() {
                patient.next_of_kin_name = linked_name;
            }
            patient
        })
        .collect())
}

fn name_row_to_patient_v4(name: repository::NameRow) -> PatientV4 {
    PatientV4 {
        id: name.id,
        name: name.name,
        phone: name.phone.unwrap_or_default(),
        email: name.email.unwrap_or_default(),
        code: name.code,
        last: name.last_name.unwrap_or_default(),
        first: name.first_name.unwrap_or_default(),
        date_of_birth: name.date_of_birth,
        gender: name.gender,
        code_2: name.national_health_number,
        is_deceased: name.is_deceased,
        address1: name.address1,
        next_of_kin_name: name.next_of_kin_name,
    }
}

/// Send patient records to a remote
pub async fn patient_data_for_site(
    service_provider: Arc<ServiceProvider>,
    common: Common,
    input: patient_data_for_site::Input,
) -> patient_data_for_site::Response {
    request_log::spawn_blocking(move || {
        let (site, ctx) = validate_unpaused(&service_provider, &common)?;

        let patient_data_for_site::Input {
            patient_id,
            store_id,
            name_store_join_id,
        } = input;

        // A store's unnamed patient is never linked to another store
        // (spec/prescriptions rules › the unnamed patient), whatever the
        // remote's version
        if is_unnamed_patient_id(&patient_id) {
            return Err(SyncError::Other(
                "The unnamed patient can't be linked to a store".to_string(),
            ));
        }

        let nsj_id = ctx
            .connection
            .transaction_sync(|con| {
                activate_patient_name_store_join(
                    con,
                    &store_id,
                    &patient_id,
                    Some(name_store_join_id),
                )
            })
            .map_err(|e| e.to_inner_error())?;

        let filter = ChangelogCondition::And(vec![
            ChangelogFilter::patient_data_for_site(site.id, None),
            ChangelogCondition::patient_id::matching(patient_id),
        ]);

        let batch = SyncBatchV7::generate(
            &SendContext {
                connection: &ctx.connection,
                receiver_version: Some(&common.version),
            },
            filter,
            0,
            None,
        )?;

        Ok(patient_data_for_site::Output {
            batch,
            name_store_join_id: nsj_id,
        })
    })
    .await
    .map_err(join_error)?
}

/// Receive Records from a remote open-mSupply Server
pub async fn push(
    service_provider: Arc<ServiceProvider>,
    common: Common,
    input: push::Input,
) -> push::Response {
    let sp = service_provider.clone();
    let (records_in_this_batch, remaining, site_id) = request_log::spawn_blocking(move || {
        let (site, ctx) = validate_unpaused(&sp, &common)?;
        let site_id = site.id;

        let SyncBatchV7 {
            site_id: from_site_id,
            records,
            remaining,
            ..
        } = input;

        if from_site_id != site_id {
            return Err(SyncError::SiteIdMismatch {
                expected: site_id,
                found: from_site_id,
            });
        }

        let records_in_this_batch = records.len() as i64;

        // The remote site's app_version arrives in the request header (Common::version).
        let app_version = Some(common.version.clone());

        let sync_buffer_rows = records
            .into_iter()
            .map(|record| sync_record_to_buffer_row(record, site_id, app_version.clone(), None))
            .collect::<Vec<_>>();

        ctx.connection
            .transaction_sync(|t_con| {
                SyncBufferRepository::new(t_con).insert_many(&sync_buffer_rows)
            })
            .map_err(|e| e.to_inner_error())?;

        Ok((records_in_this_batch, remaining, site_id))
    })
    .await
    .map_err(join_error)??;

    // Load test analyses these logs
    log::info!(
        "sync_v7 push site_id={site_id} records={records_in_this_batch} remaining={remaining}"
    );

    if remaining == 0 {
        spawn_integration(service_provider, site_id);
    }

    Ok(records_in_this_batch)
}

fn spawn_integration(service_provider: Arc<ServiceProvider>, site_id: i32) {
    // If integration is already running for this site, do nothing
    if check_site_lock(site_id).is_some() {
        return;
    }

    // Outlives the push that started it, so not part of that request's log line
    tokio::task::spawn_blocking(move || {
        set_site_lock(site_id, Some(SiteLockError::IntegrationInProgress));
        // Release the lock on every exit path, including a panic in integration —
        // otherwise the site stays wedged on IntegrationInProgress until restart.
        let _lock_guard = SiteLockGuard(site_id);

        match integrate_for_site(&service_provider, site_id) {
            Ok(_) => log::info!("Integration for site {} completed successfully", site_id),
            Err(e) => log::info!(
                "Integration for site {} failed: {}",
                site_id,
                format_error(&e),
            ),
        }
    });
}

/// Clears the integration lock for a site when dropped (panic-safe cleanup).
struct SiteLockGuard(i32);
impl Drop for SiteLockGuard {
    fn drop(&mut self) {
        set_site_lock(self.0, None);
    }
}

#[derive(Error, Debug)]
pub enum SpawnIntegrationError {
    #[error(transparent)]
    DatabaseError(#[from] RepositoryError),
    #[error(transparent)]
    GetActiveStoresOnSiteError(#[from] GetActiveStoresOnSiteError),
}

fn integrate_for_site(
    service_provider: &ServiceProvider,
    site_id: i32,
) -> Result<(), SpawnIntegrationError> {
    let ctx = service_provider.basic_context()?;

    let source_site_active_store_ids =
        ActiveStoresOnSite::store_ids_for_site(&ctx.connection, site_id)?;

    let is_multi_device = SiteRowRepository::new(&ctx.connection)
        .find_one_by_id(site_id)?
        .map(|site| site.is_multi_device)
        .unwrap_or(false);

    validate_translate_integrate(
        &ctx.connection,
        None,
        site_id,
        None,
        SyncContext::Central {
            source_site_active_store_ids,
            is_multi_device,
        },
        false,
    )?;

    // Proposals pushed by the site may confirm a barcode, without waiting for
    // central's own next sync to run its processors
    ctx.processors_trigger
        .trigger_processor(ProcessorType::BarcodeAutoConfirm);
    Ok(())
}

static SITE_LOCK: RwLock<Option<HashMap<i32, SiteLockError>>> = RwLock::new(None);
fn check_site_lock(site_id: i32) -> Option<SiteLockError> {
    let site_locks = SITE_LOCK.read().unwrap();
    site_locks
        .as_ref()
        .and_then(|locks| locks.get(&site_id).cloned())
}

fn set_site_lock(site_id: i32, error: Option<SiteLockError>) {
    let mut site_locks = SITE_LOCK.write().unwrap();
    if site_locks.is_none() {
        *site_locks = Some(HashMap::new());
    }
    let locks = site_locks.as_mut().unwrap();
    if let Some(err) = error {
        locks.insert(site_id, err);
    } else {
        locks.remove(&site_id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        sync::{synchroniser_driver::SyncTrigger, test_util_set_is_central_server},
        sync_v7::sync::SyncRecordV7,
        test_helpers::{ServiceTestContext, setup_all_and_service_provider},
    };
    use httpmock::MockServer;
    use repository::{
        ChangelogTableName, IntegrationResult, KeyType, KeyValueStoreRepository, LocationRow,
        LocationRowRepository, PermissionType, RowActionType, StoreRow, StoreRowRepository,
        SyncVersion, UserPermissionRow, UserPermissionRowRepository, UserStoreJoinRow,
        UserStoreJoinRowRepository,
        migrations::Version,
        mock::{MockDataInserts, mock_store_a, mock_store_b, mock_user_account_a},
        test_db::setup_all,
    };
    use serde_json::{json, to_value};

    const SITE_NAME: &str = "test_site";
    const PASSWORD_SHA256: &str = "hashed_password_value";
    const HARDWARE_ID: &str = "hw-id-test";
    const CENTRAL_SITE_ID: i32 = 42;

    fn test_site(connection: &StorageConnection, token: Option<String>) -> SiteRow {
        let site = SiteRow {
            id: 1,
            og_id: None,
            code: "test_code".to_string(),
            name: SITE_NAME.to_string(),
            hashed_password: bcrypt::hash(PASSWORD_SHA256, bcrypt::DEFAULT_COST).unwrap(),
            hardware_id: None,
            is_multi_device: false,
            token,
            sync_version: repository::SyncVersion::V7,
            ..Default::default()
        };
        SiteRowRepository::new(connection).upsert(&site).unwrap();
        KeyValueStoreRepository::new(connection)
            .set_i32(
                KeyType::SettingsSyncCentralServerSiteId,
                Some(CENTRAL_SITE_ID),
            )
            .unwrap();
        site
    }

    fn input() -> GetTokenInput {
        GetTokenInput {
            version: Version::from_package_json(),
            app_name: "Open mSupply Desktop".to_string(),
            name: SITE_NAME.to_string(),
            password_sha256: PASSWORD_SHA256.to_string(),
            hardware_id: HARDWARE_ID.to_string(),
        }
    }

    async fn setup(name: &str) -> (ServiceTestContext, Common) {
        setup_with(name, MockDataInserts::none()).await
    }

    async fn setup_with(name: &str, inserts: MockDataInserts) -> (ServiceTestContext, Common) {
        let context = setup_all_and_service_provider(name, inserts).await;
        CentralServerConfig::set_is_central_server_on_startup();
        KeyValueStoreRepository::new(&context.connection)
            .set_i32(KeyType::SettingsSyncSiteId, Some(CENTRAL_SITE_ID))
            .unwrap();
        test_site(&context.connection, None);
        let site_info = get_token(context.service_provider.clone(), input())
            .await
            .unwrap();
        let common = Common {
            token: site_info.token,
            hardware_id: HARDWARE_ID.to_string(),
            version: Version::from_package_json(),
            app_name: "Open mSupply Desktop".to_string(),
        };
        (context, common)
    }

    #[actix_rt::test]
    async fn get_token_allocates_token_and_sets_hardware_id() {
        let (_, connection, connection_manager, _) = setup_all(
            "get_token_allocates_token_and_sets_hardware_id",
            MockDataInserts::none(),
        )
        .await;
        test_util_set_is_central_server(true);
        KeyValueStoreRepository::new(&connection)
            .set_i32(KeyType::SettingsSyncSiteId, Some(CENTRAL_SITE_ID))
            .unwrap();
        test_site(&connection, None);
        let service_provider = Arc::new(ServiceProvider::new(connection_manager));
        let output = get_token(service_provider.clone(), input()).await.unwrap();

        assert!(!output.token.is_empty());
        assert_eq!(output.site_id, 1);
        assert_eq!(output.central_site_id, CENTRAL_SITE_ID);

        let stored = SiteRowRepository::new(&connection)
            .find_one_by_id(1)
            .unwrap()
            .unwrap();
        assert_eq!(stored.token.as_deref(), Some(output.token.as_str()));
        assert_eq!(stored.hardware_id.as_deref(), Some(HARDWARE_ID));

        // Using same valid credentials must not reallocate a new token or change hardware id.
        let err = get_token(service_provider, input()).await.unwrap_err();
        assert!(matches!(err, SyncError::TokenAlreadyAllocated));
        let site = SiteRowRepository::new(&connection)
            .find_one_by_id(1)
            .unwrap()
            .unwrap();
        assert_eq!(site.token.as_deref(), Some(output.token.as_str()));
        assert_eq!(site.hardware_id.as_deref(), Some(HARDWARE_ID));
    }

    #[actix_rt::test]
    async fn get_token_rejects_invalid_auth() {
        let (_, connection, connection_manager, _) =
            setup_all("get_token_rejects_invalid_auth", MockDataInserts::none()).await;
        test_util_set_is_central_server(true);
        KeyValueStoreRepository::new(&connection)
            .set_i32(KeyType::SettingsSyncSiteId, Some(CENTRAL_SITE_ID))
            .unwrap();
        let service_provider = Arc::new(ServiceProvider::new(connection_manager));

        // Site not found
        let mut unknown = input();
        unknown.name = "nonexistent".to_string();
        let err = super::get_token(service_provider.clone(), unknown)
            .await
            .unwrap_err();
        assert!(matches!(err, SyncError::InvalidSiteNameOrPassword));

        // Bad password
        test_site(&connection, None);
        let mut bad = input();
        bad.password_sha256 = "wrong".to_string();
        let err = super::get_token(service_provider.clone(), bad)
            .await
            .unwrap_err();
        assert!(matches!(err, SyncError::InvalidSiteNameOrPassword));

        // Token already set
        test_site(&connection, Some("existing_token".to_string()));
        let err = super::get_token(service_provider, input())
            .await
            .unwrap_err();
        assert!(matches!(err, SyncError::TokenAlreadyAllocated));
    }

    #[actix_rt::test]
    async fn get_token_site_lookup_is_case_insensitive() {
        let (_, connection, connection_manager, _) = setup_all(
            "get_token_site_lookup_is_case_insensitive",
            MockDataInserts::none(),
        )
        .await;
        test_util_set_is_central_server(true);
        KeyValueStoreRepository::new(&connection)
            .set_i32(KeyType::SettingsSyncSiteId, Some(CENTRAL_SITE_ID))
            .unwrap();
        test_site(&connection, None);
        let service_provider = Arc::new(ServiceProvider::new(connection_manager));

        let mut mixed_case = input();
        mixed_case.name = SITE_NAME.to_uppercase();
        let output = get_token(service_provider, mixed_case).await.unwrap();

        assert_eq!(output.site_id, 1);
        assert!(!output.token.is_empty());
    }

    /// #3385: central's request log names the site behind each sync request, refused ones
    /// included, once the site has shown its password or token
    #[actix_rt::test]
    async fn the_request_log_names_the_site_that_sent_the_request() {
        use crate::request_log::{self, RequestLogFields};

        let (_, connection, connection_manager, _) = setup_all(
            "the_request_log_names_the_site_that_sent_the_request",
            MockDataInserts::none(),
        )
        .await;
        test_util_set_is_central_server(true);
        KeyValueStoreRepository::new(&connection)
            .set_i32(KeyType::SettingsSyncSiteId, Some(CENTRAL_SITE_ID))
            .unwrap();
        test_site(&connection, None);
        let sp = Arc::new(ServiceProvider::new(connection_manager));

        async fn logged_site<F: std::future::Future>(f: F) -> Option<i32> {
            let fields = RequestLogFields::default();
            request_log::scope(fields.clone(), f).await;
            fields.caller().site_id
        }

        let mut wrong_password = input();
        wrong_password.password_sha256 = "wrong".to_string();
        assert_eq!(
            logged_site(get_token(sp.clone(), wrong_password)).await,
            None
        );

        let fields = RequestLogFields::default();
        let token = request_log::scope(fields.clone(), get_token(sp.clone(), input()))
            .await
            .unwrap()
            .token;
        assert_eq!(fields.caller().site_id, Some(1));

        let common = Common {
            token,
            hardware_id: HARDWARE_ID.to_string(),
            version: Version::from_package_json(),
            app_name: "Open mSupply Desktop".to_string(),
        };
        let pull_input = || pull::Input {
            cursor: 0,
            batch_size: 10,
            is_initialising: false,
            filter: None,
        };

        // Through the blocking thread every v7 endpoint checks the token on
        assert_eq!(
            logged_site(pull(sp.clone(), common.clone(), pull_input())).await,
            Some(1)
        );
        // Refused, but the token still says which site sent it
        let wrong_hardware = Common {
            hardware_id: "wrong_hw".to_string(),
            ..common.clone()
        };
        assert_eq!(
            logged_site(pull(sp.clone(), wrong_hardware, pull_input())).await,
            Some(1)
        );
        let wrong_token = Common {
            token: "wrong_token".to_string(),
            ..common.clone()
        };
        assert_eq!(
            logged_site(pull(sp.clone(), wrong_token.clone(), pull_input())).await,
            None
        );

        // The user login check, which only looks the token up
        assert_eq!(
            logged_site(async { record_v7_site_for_request_log(&sp, &common) }).await,
            Some(1)
        );
        assert_eq!(
            logged_site(async { record_v7_site_for_request_log(&sp, &wrong_token) }).await,
            None
        );
    }

    #[actix_rt::test]
    async fn authenticate_site_validates_token_and_hardware_id() {
        let (_, connection, connection_manager, _) = setup_all(
            "authenticate_site_validates_token_and_hardware_id",
            MockDataInserts::none(),
        )
        .await;
        test_util_set_is_central_server(true);
        KeyValueStoreRepository::new(&connection)
            .set_i32(KeyType::SettingsSyncSiteId, Some(CENTRAL_SITE_ID))
            .unwrap();
        test_site(&connection, None);
        let sp = Arc::new(ServiceProvider::new(connection_manager));

        let allocated = get_token(sp.clone(), input()).await.unwrap();

        let common = Common {
            token: allocated.token.clone(),
            hardware_id: HARDWARE_ID.to_string(),
            version: Version::from_package_json(),
            app_name: "Open mSupply Desktop".to_string(),
        };

        let (site, _) = validate(&sp, &common).unwrap();
        assert_eq!(site.id, 1);

        // Wrong token
        let err = validate(
            &sp,
            &Common {
                token: "wrong_token".to_string(),
                ..common.clone()
            },
        )
        .err()
        .unwrap();
        assert!(matches!(err, SyncError::TokenNotFound));

        // Wrong hardware id
        let err = validate(
            &sp,
            &Common {
                hardware_id: "wrong_hw".to_string(),
                ..common.clone()
            },
        )
        .err()
        .unwrap();
        assert!(matches!(err, SyncError::HardwareIdMismatch));

        // Newer app version than central
        let err = validate(
            &sp,
            &Common {
                version: Version::from_str("99.99.99"),
                ..common
            },
        )
        .err()
        .unwrap();
        assert!(matches!(err, SyncError::SyncVersionMismatch { .. }));
    }

    #[actix_rt::test]
    async fn get_token_with_relaxed_checks_skips_token_and_hardware_id_guards() {
        let (_, connection, connection_manager, _) =
            setup_all("get_token_relaxed_checks", MockDataInserts::none()).await;
        test_util_set_is_central_server(true);
        KeyValueStoreRepository::new(&connection)
            .set_i32(KeyType::SettingsSyncSiteId, Some(CENTRAL_SITE_ID))
            .unwrap();

        // Site already has a token AND a different hardware id — normally rejected.
        let site = test_site(&connection, Some("existing_token".to_string()));
        SiteRowRepository::new(&connection)
            .upsert(&SiteRow {
                hardware_id: Some("old-hw".to_string()),
                ..site
            })
            .unwrap();

        let mut sp = ServiceProvider::new(connection_manager);
        sp.relax_hardware_id_token_checks = true;
        let sp = Arc::new(sp);

        let output = get_token(sp, input()).await.unwrap();

        // A fresh token and the incoming hardware id overwrite the stored ones.
        assert!(!output.token.is_empty());
        assert_ne!(output.token, "existing_token");
        let stored = SiteRowRepository::new(&connection)
            .find_one_by_id(1)
            .unwrap()
            .unwrap();
        assert_eq!(stored.token.as_deref(), Some(output.token.as_str()));
        assert_eq!(stored.hardware_id.as_deref(), Some(HARDWARE_ID));
    }

    #[actix_rt::test]
    async fn validate_with_relaxed_checks_ignores_hardware_id_mismatch() {
        let (_, connection, connection_manager, _) =
            setup_all("validate_relaxed_checks", MockDataInserts::none()).await;
        test_util_set_is_central_server(true);
        KeyValueStoreRepository::new(&connection)
            .set_i32(KeyType::SettingsSyncSiteId, Some(CENTRAL_SITE_ID))
            .unwrap();
        test_site(&connection, None);

        // Allocate a token normally.
        let sp = Arc::new(ServiceProvider::new(connection_manager.clone()));
        let allocated = get_token(sp, input()).await.unwrap();

        let wrong_hw = Common {
            token: allocated.token.clone(),
            hardware_id: "wrong_hw".to_string(),
            version: Version::from_package_json(),
            app_name: "Open mSupply Desktop".to_string(),
        };

        // A mismatched hardware id is normally rejected.
        let sp = Arc::new(ServiceProvider::new(connection_manager.clone()));
        let err = validate(&sp, &wrong_hw).err().unwrap();
        assert!(matches!(err, SyncError::HardwareIdMismatch));

        // With the checks relaxed the mismatch is ignored.
        let mut sp = ServiceProvider::new(connection_manager);
        sp.relax_hardware_id_token_checks = true;
        let sp = Arc::new(sp);
        let (site, _) = validate(&sp, &wrong_hw).unwrap();
        assert_eq!(site.id, 1);

        // The token still identifies the site, so an unknown token is still rejected.
        let err = validate(
            &sp,
            &Common {
                token: "wrong_token".to_string(),
                ..wrong_hw
            },
        )
        .err()
        .unwrap();
        assert!(matches!(err, SyncError::TokenNotFound));
    }

    /// Inserts a non-v7 (V5_V6) site and points the local legacy sync URL at
    /// `legacy_url`, mirroring a COMS that hasn't yet received the v7 `site` row
    /// from COGS via sync. Returns the inserted site.
    fn non_v7_site(connection: &StorageConnection, legacy_url: &str) -> SiteRow {
        let site = SiteRow {
            id: 1,
            og_id: Some("og-1".to_string()),
            code: "test_code".to_string(),
            name: SITE_NAME.to_string(),
            hashed_password: bcrypt::hash(PASSWORD_SHA256, bcrypt::DEFAULT_COST).unwrap(),
            hardware_id: None,
            is_multi_device: false,
            token: None,
            sync_version: SyncVersion::V5V6,
            ..Default::default()
        };
        SiteRowRepository::new(connection).upsert(&site).unwrap();
        KeyValueStoreRepository::new(connection)
            .set_string(KeyType::SettingsSyncUrl, Some(legacy_url.to_string()))
            .unwrap();
        site
    }

    /// Upserts the `test_site` then flips it to multi device with the given token.
    fn multi_device_site(connection: &StorageConnection, token: Option<String>) -> SiteRow {
        let site = test_site(connection, None);
        let site = SiteRow {
            is_multi_device: true,
            token,
            ..site
        };
        SiteRowRepository::new(connection).upsert(&site).unwrap();
        site
    }

    #[actix_rt::test]
    async fn ensure_site_is_v7_returns_ok_when_already_v7_without_calling_legacy() {
        let ServiceTestContext {
            connection,
            service_provider,
            ..
        } = setup_all_and_service_provider("ensure_site_is_v7_already_v7", MockDataInserts::none())
            .await;
        test_util_set_is_central_server(true);

        // test_site inserts a v7 site. No legacy sync URL is set, so any attempt
        // to reach COGS would error — proving the v7 short-circuit doesn't call it.
        let site = test_site(&connection, None);

        let result = ensure_site_is_v7(&service_provider, site, &input())
            .await
            .unwrap();
        assert_eq!(result.sync_version, SyncVersion::V7);
    }

    #[actix_rt::test]
    async fn ensure_site_is_v7_waits_for_central_after_legacy_upgrade() {
        let mock_server = MockServer::start();
        mock_server.mock(|when, then| {
            when.method(httpmock::Method::GET)
                .path("/sync/v5/v7_url_and_upgrade");
            then.status(200)
                .body(r#"{ "v7Url": "http://oms-central:8000" }"#);
        });

        let ServiceTestContext {
            connection,
            connection_manager,
            ..
        } = setup_all_and_service_provider(
            "ensure_site_is_v7_waits_for_central",
            MockDataInserts::none(),
        )
        .await;
        test_util_set_is_central_server(true);

        // A service provider whose sync trigger the test can observe.
        let (sync_trigger, mut sync_receiver) = SyncTrigger::new_test();
        let mut service_provider = ServiceProvider::new(connection_manager);
        service_provider.sync_trigger = sync_trigger;

        let site = non_v7_site(&connection, &mock_server.base_url());

        // The legacy server accepted the upgrade, but COMS must wait for the v7
        // `site` row to arrive via sync rather than flipping it locally.
        let err = ensure_site_is_v7(&service_provider, site, &input())
            .await
            .unwrap_err();
        assert!(matches!(err, SyncError::WaitingForCentralV7Upgrade));

        // ...and it must have kicked off its own sync to fetch that row, so the
        // wait is seconds rather than a sync interval (open-msupply-frontend#504).
        assert!(sync_receiver.try_recv().is_ok());

        // The local site row must be untouched (still V5_V6).
        let stored = SiteRowRepository::new(&connection)
            .find_one_by_id(1)
            .unwrap()
            .unwrap();
        assert_eq!(stored.sync_version, SyncVersion::V5V6);
    }

    /// A paused sync API refuses a not-yet-v7 site before asking the legacy server
    /// to transition it: the site could not pull anyway, and the COMS sync it would
    /// trigger is paused too.
    #[actix_rt::test]
    async fn ensure_site_is_v7_refuses_while_sync_api_paused() {
        let mock_server = MockServer::start();
        let upgrade = mock_server.mock(|when, then| {
            when.method(httpmock::Method::GET)
                .path("/sync/v5/v7_url_and_upgrade");
            then.status(200)
                .body(r#"{ "v7Url": "http://oms-central:8000" }"#);
        });

        let ServiceTestContext {
            connection,
            connection_manager,
            ..
        } = setup_all_and_service_provider(
            "ensure_site_is_v7_refuses_while_sync_api_paused",
            MockDataInserts::none(),
        )
        .await;
        test_util_set_is_central_server(true);
        KeyValueStoreRepository::new(&connection)
            .set_bool(KeyType::SettingsSyncApiIsPaused, Some(true))
            .unwrap();

        let (sync_trigger, mut sync_receiver) = SyncTrigger::new_test();
        let mut service_provider = ServiceProvider::new(connection_manager);
        service_provider.sync_trigger = sync_trigger;

        let site = non_v7_site(&connection, &mock_server.base_url());

        let err = ensure_site_is_v7(&service_provider, site, &input())
            .await
            .unwrap_err();
        assert_eq!(err, sync_api_paused_error(&input().version));
        // Neither the legacy server nor a COMS sync was touched
        assert_eq!(upgrade.calls(), 0);
        assert!(sync_receiver.try_recv().is_err());

        // An already v7 site still gets through, so it can report the pause
        let v7_site = test_site(&connection, None);
        assert!(
            ensure_site_is_v7(&service_provider, v7_site, &input())
                .await
                .is_ok()
        );
    }

    #[actix_rt::test]
    async fn ensure_site_is_v7_propagates_stores_not_migrated() {
        let mock_server = MockServer::start();
        mock_server.mock(|when, then| {
            when.method(httpmock::Method::GET)
                .path("/sync/v5/v7_url_and_upgrade");
            then.status(503).body(
                r#"{ "error": { "code": "stores_not_migrated", "message": "not ready", "data": null } }"#,
            );
        });

        let ServiceTestContext {
            connection,
            connection_manager,
            ..
        } = setup_all_and_service_provider(
            "ensure_site_is_v7_stores_not_migrated",
            MockDataInserts::none(),
        )
        .await;
        test_util_set_is_central_server(true);

        let (sync_trigger, mut sync_receiver) = SyncTrigger::new_test();
        let mut service_provider = ServiceProvider::new(connection_manager);
        service_provider.sync_trigger = sync_trigger;

        let site = non_v7_site(&connection, &mock_server.base_url());

        // When the legacy server still reports stores as not migrated, the error
        // is propagated (NOT the waiting error) so ROMS retries on next sync.
        let err = ensure_site_is_v7(&service_provider, site, &input())
            .await
            .unwrap_err();
        assert!(!matches!(err, SyncError::WaitingForCentralV7Upgrade));

        // No sync is kicked off for this path: syncing cannot move stores to
        // COMS — that is an operator task on the legacy server.
        assert!(sync_receiver.try_recv().is_err());

        // The local site row must remain V5_V6.
        let stored = SiteRowRepository::new(&connection)
            .find_one_by_id(1)
            .unwrap()
            .unwrap();
        assert_eq!(stored.sync_version, SyncVersion::V5V6);
    }

    #[actix_rt::test]
    async fn get_token_multi_device_reuses_shared_token() {
        let (_, connection, connection_manager, _) = setup_all(
            "get_token_multi_device_reuses_shared_token",
            MockDataInserts::none(),
        )
        .await;
        test_util_set_is_central_server(true);
        KeyValueStoreRepository::new(&connection)
            .set_i32(KeyType::SettingsSyncSiteId, Some(CENTRAL_SITE_ID))
            .unwrap();

        // A shared token is already allocated; a multi device site reuses it
        // rather than rejecting with TokenAlreadyAllocated.
        multi_device_site(&connection, Some("shared-token".to_string()));
        let sp = Arc::new(ServiceProvider::new(connection_manager));

        let output = get_token(sp.clone(), input()).await.unwrap();
        assert_eq!(output.token, "shared-token");

        // A second device (different hardware id, same credentials) gets the same
        // token — no TokenAlreadyAllocated, no HardwareIdMismatch.
        let mut second_device = input();
        second_device.hardware_id = "hw-id-second".to_string();
        let output_2 = get_token(sp, second_device).await.unwrap();
        assert_eq!(output_2.token, "shared-token");
    }

    #[actix_rt::test]
    async fn validate_multi_device_skips_hardware_id_check() {
        let (_, connection, connection_manager, _) = setup_all(
            "validate_multi_device_skips_hardware_id_check",
            MockDataInserts::none(),
        )
        .await;
        test_util_set_is_central_server(true);
        KeyValueStoreRepository::new(&connection)
            .set_i32(KeyType::SettingsSyncSiteId, Some(CENTRAL_SITE_ID))
            .unwrap();

        multi_device_site(&connection, Some("shared-token".to_string()));
        let sp = Arc::new(ServiceProvider::new(connection_manager));

        // Any hardware id is accepted for a multi device site, as long as the
        // token identifies the site.
        let (site, _) = validate(
            &sp,
            &Common {
                token: "shared-token".to_string(),
                hardware_id: "any-device".to_string(),
                version: Version::from_package_json(),
                app_name: "Open mSupply Desktop".to_string(),
            },
        )
        .unwrap();
        assert_eq!(site.id, 1);

        // The token still identifies the site, so an unknown token is rejected.
        let err = validate(
            &sp,
            &Common {
                token: "wrong-token".to_string(),
                hardware_id: "any-device".to_string(),
                version: Version::from_package_json(),
                app_name: "Open mSupply Desktop".to_string(),
            },
        )
        .err()
        .unwrap();
        assert!(matches!(err, SyncError::TokenNotFound));
    }

    #[actix_rt::test]
    async fn pull_returns_empty_batch_when_no_changelog() {
        let (
            ServiceTestContext {
                service_provider,
                connection_manager,
                ..
            },
            common,
        ) = setup("sync_v7_pull_empty").await;

        // Clear the central-table rows the v3 populate fragment seeds during
        // migration so the "no changelog" precondition actually holds.
        connection_manager.execute("DELETE FROM changelog").unwrap();

        let batch = pull(
            service_provider,
            common,
            pull::Input {
                cursor: 0,
                batch_size: 100,
                is_initialising: true,
                filter: None,
            },
        )
        .await
        .unwrap();

        assert_eq!(batch.records.len(), 0);
    }

    #[actix_rt::test]
    async fn patient_search_returns_address_and_next_of_kin() {
        use repository::{NameRow, NameRowRepository, NameRowType, PatientFilter, StringFilter};

        let (
            ServiceTestContext {
                service_provider,
                connection,
                ..
            },
            common,
        ) = setup("sync_v7_patient_search_fields").await;

        let repo = NameRowRepository::new(&connection);
        repo.upsert_one(&NameRow {
            id: "kin".to_string(),
            name: "Koné, Awa".to_string(),
            code: "KIN-1".to_string(),
            r#type: NameRowType::Patient,
            ..Default::default()
        })
        .unwrap();
        repo.upsert_one(&NameRow {
            id: "linked".to_string(),
            name: "Traoré, Moussa".to_string(),
            code: "SEARCH-1".to_string(),
            phone: Some("555 0100".to_string()),
            address1: Some("12 Rue du Marché".to_string()),
            next_of_kin_id: Some("kin".to_string()),
            next_of_kin_name: Some("stale text".to_string()),
            r#type: NameRowType::Patient,
            ..Default::default()
        })
        .unwrap();
        repo.upsert_one(&NameRow {
            id: "text_only".to_string(),
            name: "Traoré, Fanta".to_string(),
            code: "SEARCH-2".to_string(),
            next_of_kin_name: Some("Ibrahim Traoré".to_string()),
            r#type: NameRowType::Patient,
            ..Default::default()
        })
        .unwrap();

        let search = |limit: Option<u32>| patient_search::Input {
            filter: PatientFilter::new().code(StringFilter::starts_with("search-")),
            limit,
            offset: None,
        };

        // A page (this version's remotes)
        let patients = patient_search(service_provider.clone(), common.clone(), search(Some(10)))
            .await
            .unwrap();
        let linked = patients.iter().find(|p| p.id == "linked").unwrap();
        assert_eq!(linked.phone, "555 0100");
        assert_eq!(linked.address1.as_deref(), Some("12 Rue du Marché"));
        assert_eq!(linked.next_of_kin_name.as_deref(), Some("Koné, Awa"));
        let text_only = patients.iter().find(|p| p.id == "text_only").unwrap();
        assert_eq!(
            text_only.next_of_kin_name.as_deref(),
            Some("Ibrahim Traoré")
        );

        // No page (an older remote): every match, with the same lookup
        let patients = patient_search(service_provider, common, search(None))
            .await
            .unwrap();
        assert_eq!(patients.len(), 2);
        let linked = patients.iter().find(|p| p.id == "linked").unwrap();
        assert_eq!(linked.next_of_kin_name.as_deref(), Some("Koné, Awa"));
    }

    #[actix_rt::test]
    async fn patient_search_pages_in_name_then_date_of_birth_order() {
        use chrono::NaiveDate;
        use repository::{NameRow, NameRowRepository, NameRowType, PatientFilter, StringFilter};

        let (
            ServiceTestContext {
                service_provider,
                connection,
                ..
            },
            common,
        ) = setup("sync_v7_patient_search_paging").await;

        let repo = NameRowRepository::new(&connection);
        let patient = |id: &str, name: &str, born: Option<(i32, u32, u32)>| NameRow {
            id: id.to_string(),
            name: name.to_string(),
            code: format!("PAGE-{id}"),
            date_of_birth: born.map(|(y, m, d)| NaiveDate::from_ymd_opt(y, m, d).unwrap()),
            r#type: NameRowType::Patient,
            ..Default::default()
        };
        for row in [
            patient("d1990", "Diallo, Awa", Some((1990, 1, 1))),
            patient("camara", "Camara, Ibou", None),
            patient("d1980", "diallo, awa", Some((1980, 1, 1))),
            patient("bah", "Bah, Sira", None),
        ] {
            repo.upsert_one(&row).unwrap();
        }

        let page = |offset: Option<u32>| patient_search::Input {
            filter: PatientFilter::new().code(StringFilter::starts_with("page-")),
            limit: Some(2),
            offset,
        };
        let ids = |patients: Vec<PatientV4>| -> Vec<String> {
            patients.into_iter().map(|p| p.id).collect()
        };

        let first = patient_search(service_provider.clone(), common.clone(), page(None))
            .await
            .unwrap();
        assert_eq!(ids(first), ["bah", "camara"]);
        // Namesakes, ignoring case, in date of birth order
        let second = patient_search(service_provider, common, page(Some(2)))
            .await
            .unwrap();
        assert_eq!(ids(second), ["d1980", "d1990"]);
    }

    // OMS-REG-DIS-12.208, .211: central's search leaves every store's unnamed
    // patient out whatever filter the remote sends, and central refuses to
    // link one, whatever the remote's version
    #[actix_rt::test]
    async fn central_never_finds_or_links_a_stores_unnamed_patient() {
        use repository::{
            EqualFilter, NameRow, NameRowRepository, NameRowType, NameStoreJoinFilter,
            NameStoreJoinRepository, PatientFilter, StringFilter, unnamed_patient_id,
        };

        let (
            ServiceTestContext {
                service_provider,
                connection,
                ..
            },
            common,
        ) = setup_with(
            "sync_v7_unnamed_patient",
            MockDataInserts::none().names().stores(),
        )
        .await;

        let unnamed = unnamed_patient_id(&mock_store_a().id);
        let repo = NameRowRepository::new(&connection);
        repo.upsert_one(&NameRow {
            id: unnamed.clone(),
            name: "Unnamed patient".to_string(),
            code: "UNNAMED".to_string(),
            r#type: NameRowType::Patient,
            ..Default::default()
        })
        .unwrap();
        repo.upsert_one(&NameRow {
            id: "registered".to_string(),
            name: "Unnamed, Ali".to_string(),
            code: "UNNAMED-2".to_string(),
            r#type: NameRowType::Patient,
            ..Default::default()
        })
        .unwrap();

        // The filter a site sends, which doesn't ask for it to be left out:
        // a page (this version's sites) and every match (an older site)
        for limit in [Some(10), None] {
            let found = patient_search(
                service_provider.clone(),
                common.clone(),
                patient_search::Input {
                    filter: PatientFilter::new().code(StringFilter::starts_with("unnamed")),
                    limit,
                    offset: None,
                },
            )
            .await
            .unwrap();
            let ids: Vec<String> = found.into_iter().map(|patient| patient.id).collect();
            assert_eq!(ids, ["registered"], "limit {limit:?}");
        }

        // Linking it to another store is refused, and no link is made
        let result = patient_data_for_site(
            service_provider,
            common,
            patient_data_for_site::Input {
                patient_id: unnamed.clone(),
                store_id: mock_store_b().id,
                name_store_join_id: "unnamed_join".to_string(),
            },
        )
        .await;
        match result {
            Err(SyncError::Other(message)) => assert!(message.contains("unnamed patient")),
            Err(error) => panic!("refused for the wrong reason: {error:?}"),
            Ok(_) => panic!("the unnamed patient was linked"),
        }
        assert!(
            NameStoreJoinRepository::new(&connection)
                .query_by_filter(
                    NameStoreJoinFilter::new().name_id(EqualFilter::equal_to(unnamed.clone()))
                )
                .unwrap()
                .is_empty()
        );
    }

    #[actix_rt::test]
    async fn push_accepts_empty_batch() {
        let (
            ServiceTestContext {
                service_provider, ..
            },
            common,
        ) = setup("sync_v7_push_empty").await;
        let authenticated_site_id = 1;

        let count = push(
            service_provider,
            common,
            SyncBatchV7 {
                site_id: authenticated_site_id,
                max_cursor: 0,
                last_cursor_in_batch: 0,
                remaining: 0,
                records: vec![],
            },
        )
        .await
        .unwrap();

        assert_eq!(count, 0);
    }

    /// #1639: a site's v7 push can't create, change or remove user permissions on central.
    /// The new rows are the shape from the issue: every record's outer `storeId` is the
    /// site's own store, while the row inside names another site's store.
    #[actix_rt::test]
    async fn push_cannot_change_user_permissions() {
        use ChangelogTableName::{Location, UserPermission, UserStoreJoin};
        use RowActionType::{Delete, Upsert};

        let (
            ServiceTestContext {
                service_provider,
                connection,
                ..
            },
            common,
        ) = setup_with(
            "sync_v7_push_cannot_change_user_permissions",
            MockDataInserts::none().names().stores().user_accounts(),
        )
        .await;
        let site_id = 1;
        let user_id = mock_user_account_a().id;
        // store_a is the pushing site's own store; store_b belongs to site 2.
        let own_store_id = mock_store_a().id;
        let other_store_id = mock_store_b().id;
        StoreRowRepository::new(&connection)
            .upsert_one(&StoreRow {
                site_id,
                ..mock_store_a()
            })
            .unwrap();

        // What central already holds, which the push tries to move and remove.
        let existing_join = UserStoreJoinRow {
            id: "existing_join".to_string(),
            user_id: user_id.clone(),
            store_id: own_store_id.clone(),
            is_default: true,
        };
        let existing_permission = UserPermissionRow {
            id: "existing_permission".to_string(),
            user_id: user_id.clone(),
            store_id: Some(own_store_id.clone()),
            permission: PermissionType::StoreAccess,
            context_id: None,
        };
        UserStoreJoinRowRepository::new(&connection)
            .upsert_one(&existing_join)
            .unwrap();
        UserPermissionRowRepository::new(&connection)
            .upsert_one(&existing_permission)
            .unwrap();

        let record = |table_name, record_id: &str, action, data| SyncRecordV7 {
            cursor: 0,
            record_id: record_id.to_string(),
            table_name,
            action,
            data,
            store_id: Some(own_store_id.clone()),
            transfer_store_id: None,
            patient_id: None,
        };
        let grant = |id: &str, permission| {
            let row = UserPermissionRow {
                id: id.to_string(),
                user_id: user_id.clone(),
                store_id: Some(other_store_id.clone()),
                permission,
                context_id: None,
            };
            record(UserPermission, id, Upsert, to_value(row).unwrap())
        };
        let location = LocationRow {
            id: "pushed_location".to_string(),
            name: "Shelf 1".to_string(),
            code: "S1".to_string(),
            store_id: own_store_id.clone(),
            ..Default::default()
        };

        let records = vec![
            // The batch from the issue.
            record(
                UserStoreJoin,
                "pushed_join",
                Upsert,
                to_value(UserStoreJoinRow {
                    id: "pushed_join".to_string(),
                    user_id: user_id.clone(),
                    store_id: other_store_id.clone(),
                    is_default: false,
                })
                .unwrap(),
            ),
            grant("pushed_store_access", PermissionType::StoreAccess),
            grant("pushed_server_admin", PermissionType::ServerAdmin),
            grant("pushed_report", PermissionType::Report),
            // Changing and removing rows central already has.
            record(
                UserStoreJoin,
                &existing_join.id,
                Upsert,
                to_value(UserStoreJoinRow {
                    store_id: other_store_id.clone(),
                    ..existing_join.clone()
                })
                .unwrap(),
            ),
            record(UserPermission, &existing_permission.id, Delete, json!({})),
            // An ordinary record for the site's own store, in the same batch.
            record(
                Location,
                &location.id,
                Upsert,
                to_value(location.clone()).unwrap(),
            ),
        ];
        let pushed = records.len() as i64;

        let count = push(
            service_provider.clone(),
            common,
            SyncBatchV7 {
                site_id,
                max_cursor: 0,
                last_cursor_in_batch: 0,
                // Not the last batch, so push doesn't start integration in the
                // background; the test runs it below instead.
                remaining: 1,
                records,
            },
        )
        .await
        .unwrap();
        assert_eq!(count, pushed);

        integrate_for_site(&service_provider, site_id).unwrap();

        // Nothing granted, moved or removed.
        let permission_repo = UserPermissionRowRepository::new(&connection);
        for id in [
            "pushed_store_access",
            "pushed_server_admin",
            "pushed_report",
        ] {
            assert_eq!(permission_repo.find_one_by_id(id).unwrap(), None, "{id}");
        }
        assert_eq!(
            permission_repo
                .find_one_by_id(&existing_permission.id)
                .unwrap(),
            Some(existing_permission)
        );
        assert_eq!(
            UserStoreJoinRowRepository::new(&connection)
                .find_many_by_user_id(&user_id)
                .unwrap(),
            vec![existing_join]
        );

        // The ordinary record still integrates.
        assert_eq!(
            LocationRowRepository::new(&connection)
                .find_one_by_id_any_store(&location.id)
                .unwrap(),
            Some(location)
        );

        let buffer_rows: Vec<_> = SyncBufferRepository::new(&connection)
            .get_all()
            .unwrap()
            .into_iter()
            .filter(|row| row.source_site_id == site_id)
            .collect();
        assert_eq!(buffer_rows.len() as i64, pushed);
        for row in buffer_rows {
            if row.table_name == Location.to_string() {
                assert_eq!(
                    row.integration_result,
                    Some(IntegrationResult::Success),
                    "{:?}",
                    row.integration_error
                );
            } else {
                assert_eq!(
                    row.integration_result,
                    Some(IntegrationResult::Ignored),
                    "{} {}",
                    row.table_name,
                    row.record_id
                );
                assert!(
                    row.integration_error
                        .unwrap()
                        .contains("only editable by the central site")
                );
            }
        }
    }

    #[actix_rt::test]
    async fn version_mismatch_is_returned() {
        let (
            ServiceTestContext {
                service_provider, ..
            },
            common,
        ) = setup("sync_v7_version_mismatch").await;

        let response = pull(
            service_provider,
            Common {
                version: Version::from_str("99.99.99"),
                ..common
            },
            pull::Input {
                cursor: 0,
                batch_size: 100,
                is_initialising: true,
                filter: None,
            },
        )
        .await;

        assert!(matches!(
            response,
            Err(SyncError::SyncVersionMismatch { .. })
        ));
    }

    #[test]
    fn older_remotes_are_told_of_the_pause_as_a_connection_error() {
        assert_eq!(
            sync_api_paused_error(&Version::from_str("3.03.00")),
            SyncError::SyncApiPaused
        );
        assert_eq!(
            sync_api_paused_error(&Version::from_str("3.02.00")),
            SyncError::ConnectionError {
                url: String::new(),
                e: SYNC_API_PAUSED_MESSAGE.to_string(),
            }
        );
    }

    #[actix_rt::test]
    async fn paused_central_refuses_data_but_reports_status() {
        let (
            ServiceTestContext {
                service_provider,
                connection,
                ..
            },
            common,
        ) = setup("sync_v7_inbound_paused").await;
        KeyValueStoreRepository::new(&connection)
            .set_bool(KeyType::SettingsSyncApiIsPaused, Some(true))
            .unwrap();
        // What a remote on this build is told (the package version only reaches 3.03 on the
        // release branch, and central refuses remotes newer than itself, so it is not pinned)
        let paused_error = sync_api_paused_error(&common.version);

        let pulled = pull(
            service_provider.clone(),
            common.clone(),
            pull::Input {
                cursor: 0,
                batch_size: 100,
                is_initialising: false,
                filter: None,
            },
        )
        .await;
        assert_eq!(pulled.err(), Some(paused_error.clone()));

        // A remote too old to read `SyncApiPaused` is told in a form it can show
        let old_remote_pulled = pull(
            service_provider.clone(),
            Common {
                version: Version::from_str("3.02.00"),
                ..common.clone()
            },
            pull::Input {
                cursor: 0,
                batch_size: 100,
                is_initialising: false,
                filter: None,
            },
        )
        .await;
        assert_eq!(
            old_remote_pulled.err(),
            Some(SyncError::ConnectionError {
                url: String::new(),
                e: SYNC_API_PAUSED_MESSAGE.to_string(),
            })
        );

        let pushed = push(
            service_provider.clone(),
            common.clone(),
            SyncBatchV7 {
                site_id: 1,
                max_cursor: 0,
                last_cursor_in_batch: 0,
                remaining: 0,
                records: vec![],
            },
        )
        .await;
        assert_eq!(pushed.err(), Some(paused_error));

        // Status stays available so the remote can tell the user why sync is not running
        let status = site_status(service_provider.clone(), common.clone())
            .await
            .unwrap();
        assert!(status.is_sync_api_paused);

        KeyValueStoreRepository::new(&connection)
            .set_bool(KeyType::SettingsSyncApiIsPaused, Some(false))
            .unwrap();
        let status = site_status(service_provider.clone(), common.clone())
            .await
            .unwrap();
        assert!(!status.is_sync_api_paused);
        let pulled = pull(
            service_provider,
            common,
            pull::Input {
                cursor: 0,
                batch_size: 100,
                is_initialising: false,
                filter: None,
            },
        )
        .await;
        assert!(pulled.is_ok());
    }
}
