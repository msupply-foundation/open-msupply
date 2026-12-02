//! Uploading a confirmed tender to Health Supply Hub (spec/procurement/hsh/rules.md, "Uploading a
//! tender"). The upload puts the tender on HSH as a draft: the tender request, then its lines,
//! then its documents for suppliers. It invites no one and publishes nothing: the user invites
//! suppliers, checks the tender over and publishes it on HSH, with HSH's own Publish Tender
//! button. The next check after that moves the tender to Advertised (`check::apply_hsh_check`).
//!
//! It runs in steps, so no database connection is held while HSH is called:
//! [`prepare_hsh_upload`] checks the tender can be uploaded and reads everything to send,
//! [`start_hsh_upload`] marks the upload started before anything is sent, [`send_hsh_upload`]
//! sends it, and [`record_hsh_upload`] marks the tender uploaded. [`upload_tender_to_hsh`] runs
//! them.
//!
//! Once the upload has started, part of the tender may be on HSH, which can't be corrected there,
//! so the tender is held as it is: it can't go back to Planning or change its route, and its
//! suppliers can't be removed or their dates changed (rules § what HSH locks). Both marks are
//! written only while the tender is still Confirmed on the HSH route, checked in the same
//! transaction, so a tender changed while an upload was sending isn't marked.
//!
//! An upload that stops part way can be run again: what HSH says it already has is left as it
//! is, and only the rest is sent. Nothing HSH has can be out of date, because nothing on the
//! tender can change once the upload has started. Nor is the deadline checked again, so a tender
//! whose deadline passes while its upload is stopped isn't stuck. The tender counts as uploaded
//! only once every part is sent, and from then on uploading again is refused.

use chrono::{DateTime, NaiveDateTime, Utc};
use repository::{
    ActivityLogType, EqualFilter, ItemRowRepository, RepositoryError, StorageConnection,
    TenderAdvertisingRoute, TenderDocumentFilter, TenderDocumentPurpose, TenderDocumentRepository,
    TenderLineFilter, TenderLineRepository, TenderRow, TenderRowRepository, TenderStatus,
    TransactionError,
};
use serde::Serialize;
use std::{
    collections::HashMap,
    sync::{Arc, LazyLock, Mutex as SyncMutex},
};
use tokio::sync::{Mutex, OwnedMutexGuard};

use super::{
    HshClient, HshError,
    settings::{HshSettings, get_hsh_settings, is_central_server_connected_to_hsh},
    types::{HshFile, HshInsertTenderRequest, HshInsertTenderRequestLine, HshTenderRequest},
};
use crate::{
    activity_log::activity_log_entry,
    service_provider::{ServiceContext, ServiceProvider},
    static_files::{StaticFileCategory, StaticFileService},
    tender::common::{TenderLookupError, find_store_tender, find_store_tender_for_update},
    tender_document::{TENDER_DOCUMENT_TABLE_NAME, tender_document_versions},
};

/// HSH's codes for a part it already has, so a repeated upload carries on past it
const TENDER_REQUEST_ALREADY_EXISTS: &str = "TenderRequestAlreadyExists";
const TENDER_REQUEST_LINE_ALREADY_EXISTS: &str = "TenderRequestLineAlreadyExists";

/// A lock per tender: one upload of a tender at a time, so two presses of Upload can't send its
/// documents twice. Uploads of other tenders don't wait.
static UPLOADING: LazyLock<SyncMutex<HashMap<String, Arc<Mutex<()>>>>> =
    LazyLock::new(Default::default);

/// Waits for, and holds, the tender's upload lock. Locks no one holds are dropped as it goes.
async fn lock_tender_upload(tender_id: &str) -> OwnedMutexGuard<()> {
    let lock = {
        let mut locks = UPLOADING
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        locks.retain(|_, lock| Arc::strong_count(lock) > 1);
        locks.entry(tender_id.to_string()).or_default().clone()
    };
    lock.lock_owned().await
}

#[derive(Debug, PartialEq)]
pub enum UploadTenderToHshError {
    TenderDoesNotExist,
    NotThisStoreTender,
    /// The tender's advertising route is Other
    NotAdvertisedThroughHsh,
    /// The central server isn't connected to HSH
    NotConnectedToHsh,
    /// Only a confirmed tender can be uploaded: in Planning it hasn't been approved, and from
    /// Advertised it is already on HSH
    TenderNotConfirmed,
    /// Every part of the tender is on HSH already, whether or not it has been published there
    AlreadyUploaded,
    /// HSH closes a tender when its deadline passes
    ResponseDeadlinePassed,
    /// A document for suppliers has no file on this server
    DocumentFileMissing(String),
    /// HSH refused one step of sending the tender, or couldn't be reached for it. The steps
    /// before it are on HSH, and uploading again carries on from it.
    SendFailed {
        step: HshUploadStep,
        /// The file name of the document for suppliers HSH refused, or couldn't be reached for,
        /// when it stopped sending one
        document: Option<String>,
        error: HshError,
    },
    /// HSH refused the upload or couldn't be reached before any part of the tender was sent,
    /// such as while signing in
    Hsh(HshError),
    DatabaseError(RepositoryError),
}

/// The steps of sending a tender to HSH, in the order they run: each starts only once the one
/// before it is on HSH
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HshUploadStep {
    /// Creating the tender request, or finding the one an earlier upload created
    TenderRequest,
    Lines,
    DocumentsForSuppliers,
}

/// Everything an upload sends, read from the tender when the upload starts
#[derive(Debug, Clone, PartialEq)]
pub struct HshUploadPlan {
    pub store_id: String,
    pub tender_id: String,
    pub settings: HshSettings,
    pub description: String,
    pub closing_datetime: DateTime<Utc>,
    pub incoterm: Option<String>,
    /// Each line, without the tender request id HSH gets it with
    pub lines: Vec<HshInsertTenderRequestLine>,
    pub documents: Vec<HshFile>,
}

/// What a completed upload sent, as its log entry holds it
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct HshUploadSent {
    pub lines: usize,
    pub documents_for_suppliers: usize,
}

/// Uploads the tender to HSH, as the user in the store, and returns it uploaded and still
/// Confirmed: it is a draft on HSH until the user publishes it there. `base_dir` is the
/// server's, where document files are kept.
pub async fn upload_tender_to_hsh(
    service_provider: &ServiceProvider,
    store_id: &str,
    user_id: &str,
    tender_id: &str,
    base_dir: &str,
) -> Result<TenderRow, UploadTenderToHshError> {
    let _uploading = lock_tender_upload(tender_id).await;
    // Database reads and every document's file, read off the async workers
    let plan = {
        let connection_manager = service_provider.connection_manager.clone();
        let (store_id, tender_id, base_dir) = (
            store_id.to_string(),
            tender_id.to_string(),
            base_dir.to_string(),
        );
        tokio::task::spawn_blocking(move || {
            let connection = connection_manager.connection()?;
            prepare_upload_plan(
                &connection,
                &store_id,
                &tender_id,
                &base_dir,
                Utc::now().naive_utc(),
            )
        })
        .await
        .map_err(|error| {
            UploadTenderToHshError::DatabaseError(RepositoryError::as_db_error(
                "Reading the tender to upload",
                error.to_string(),
            ))
        })??
    };
    let client = HshClient::new(plan.settings.clone()).map_err(UploadTenderToHshError::Hsh)?;
    // Only reads, so a failure here leaves nothing on HSH and the tender free to change
    let organisation = client
        .organisation()
        .await
        .map_err(UploadTenderToHshError::Hsh)?;
    {
        let ctx = service_provider.context(store_id.to_string(), user_id.to_string())?;
        start_hsh_upload(&ctx, &plan, Utc::now().naive_utc())?;
    }
    let sent = send_hsh_upload(&client, &organisation.id, &plan).await?;
    let ctx = service_provider.context(store_id.to_string(), user_id.to_string())?;
    record_hsh_upload(&ctx, &plan, sent, Utc::now().naive_utc())
}

/// Checks the tender can be uploaded at `now`, and reads what to send. The deadline is checked
/// only before the upload starts.
pub fn prepare_hsh_upload(
    ctx: &ServiceContext,
    store_id: &str,
    tender_id: &str,
    base_dir: &str,
    now: NaiveDateTime,
) -> Result<HshUploadPlan, UploadTenderToHshError> {
    prepare_upload_plan(&ctx.connection, store_id, tender_id, base_dir, now)
}

fn prepare_upload_plan(
    connection: &StorageConnection,
    store_id: &str,
    tender_id: &str,
    base_dir: &str,
    now: NaiveDateTime,
) -> Result<HshUploadPlan, UploadTenderToHshError> {
    use UploadTenderToHshError as Error;
    let tender = find_store_tender(connection, store_id, tender_id)?;
    if tender.advertising_route != Some(TenderAdvertisingRoute::Hsh) {
        return Err(Error::NotAdvertisedThroughHsh);
    }
    let settings = match get_hsh_settings(connection)? {
        Some(settings) if is_central_server_connected_to_hsh(connection)? => settings,
        _ => return Err(Error::NotConnectedToHsh),
    };
    // Uploaded means every part is on HSH. A draft there is published on HSH, not by uploading
    // again
    if tender.hsh_uploaded_datetime.is_some() {
        return Err(Error::AlreadyUploaded);
    }
    if tender.status != TenderStatus::Confirmed {
        return Err(Error::TenderNotConfirmed);
    }
    // Once the upload has started its deadline isn't checked again: part of the tender may be on
    // HSH, and the tender can't go back to Planning or change, so carrying on is the only way on
    let closing_datetime = match tender.response_deadline_datetime {
        Some(deadline) if tender.hsh_upload_started() => deadline,
        // A confirmed tender always has a deadline
        deadline => deadline
            .filter(|deadline| *deadline > now)
            .ok_or(Error::ResponseDeadlinePassed)?,
    };
    Ok(HshUploadPlan {
        store_id: store_id.to_string(),
        tender_id: tender.id.clone(),
        settings,
        description: tender.description.clone().unwrap_or_default(),
        closing_datetime: closing_datetime.and_utc(),
        incoterm: tender
            .incoterm
            .map(|incoterm| incoterm.as_ref().to_string()),
        lines: lines(connection, &tender.id)?,
        documents: documents(connection, &tender.id, base_dir)?,
    })
}

/// Each tender line with the item details frozen at confirmation. A line asked for as a total
/// with no pack size is sent as that many packs of one.
fn lines(
    connection: &StorageConnection,
    tender_id: &str,
) -> Result<Vec<HshInsertTenderRequestLine>, UploadTenderToHshError> {
    let lines = TenderLineRepository::new(connection).query_by_filter(
        TenderLineFilter::new().tender_id(EqualFilter::equal_to(tender_id.to_string())),
    )?;
    let items = ItemRowRepository::new(connection);
    lines
        .into_iter()
        .map(|line| {
            let item = items
                .find_one_by_id(&line.item_id)?
                .ok_or(RepositoryError::NotFound)?;
            let pack_size = line.pack_size.unwrap_or(1.0);
            let total = line
                .total_quantity
                .unwrap_or_else(|| line.number_of_packs.unwrap_or(0) as f64 * pack_size);
            let number_of_packs = line
                .number_of_packs
                .map(f64::from)
                .unwrap_or(total / pack_size);
            Ok(HshInsertTenderRequestLine {
                id: line.id,
                tender_request_id: tender_id.to_string(),
                item_id: item.id,
                item_name: line.item_name.unwrap_or(item.name),
                item_code: item.code,
                universal_code: item.universal_code,
                units: line.unit_name.unwrap_or_default(),
                unit_quantity: total,
                number_of_packs,
                preferred_pack_size: pack_size,
                conditions: line.supply_conditions.unwrap_or_default(),
                comments: line.internal_comment.unwrap_or_default(),
                msupply_line_number: line.line_number as i32,
                product_specifications: line.product_specifications,
            })
        })
        .collect()
}

/// The latest version of each document for suppliers, read from disk
fn documents(
    connection: &StorageConnection,
    tender_id: &str,
    base_dir: &str,
) -> Result<Vec<HshFile>, UploadTenderToHshError> {
    let documents = TenderDocumentRepository::new(connection).query_by_filter(
        TenderDocumentFilter::new()
            .tender_id(EqualFilter::equal_to(tender_id.to_string()))
            .purpose(EqualFilter::equal_to(TenderDocumentPurpose::ForSuppliers)),
    )?;
    let files = StaticFileService::new(base_dir)
        .map_err(|error| RepositoryError::as_db_error("Static files", error.to_string()))?;
    let mut uploads = Vec::new();
    for document in documents {
        // Versions are oldest first, so the latest is the last
        let Some(version) = tender_document_versions(connection, vec![document.id.clone()])?
            .into_iter()
            .next_back()
        else {
            continue;
        };
        let missing = || UploadTenderToHshError::DocumentFileMissing(version.file_name.clone());
        let file = files
            .find_file(
                &version.id,
                StaticFileCategory::SyncFile(
                    TENDER_DOCUMENT_TABLE_NAME.to_string(),
                    document.id.clone(),
                ),
            )
            .map_err(|_| missing())?
            .ok_or_else(missing)?;
        let bytes = std::fs::read(&file.path).map_err(|_| missing())?;
        uploads.push(HshFile {
            description: version.file_name.clone(),
            file_name: version.file_name.clone(),
            mime_type: version.mime_type.clone(),
            bytes: bytes.into(),
        });
    }
    Ok(uploads)
}

/// Sends the plan to HSH, skipping what HSH says it already has. HSH keeps the tender request as
/// a draft, and starts it as Standard: the workflow is chosen on HSH, in the window its Publish
/// Tender button opens. A failure says which step it stopped at, and which document if it
/// stopped sending one.
pub async fn send_hsh_upload(
    client: &HshClient,
    organisation_id: &str,
    plan: &HshUploadPlan,
) -> Result<HshUploadSent, UploadTenderToHshError> {
    let stopped_at = |step: HshUploadStep| {
        move |error: HshError| UploadTenderToHshError::SendFailed {
            step,
            document: None,
            error,
        }
    };
    let tender_request = tender_request(client, organisation_id, plan)
        .await
        .map_err(stopped_at(HshUploadStep::TenderRequest))?;

    for line in &plan.lines {
        match client.insert_tender_request_line(line).await {
            Ok(_) => {}
            Err(error) if error.details() == Some(TENDER_REQUEST_LINE_ALREADY_EXISTS) => {}
            Err(error) => return Err(stopped_at(HshUploadStep::Lines)(error)),
        }
    }

    // HSH gives each file its own id, so a file HSH already has is known by its name
    let mut on_hsh: Vec<String> = client
        .tender_request_uploads(organisation_id, &tender_request.id)
        .await
        .map_err(stopped_at(HshUploadStep::DocumentsForSuppliers))?
        .into_iter()
        .map(|upload| upload.file_name)
        .collect();
    for document in &plan.documents {
        if let Some(index) = on_hsh.iter().position(|name| *name == document.file_name) {
            on_hsh.swap_remove(index);
            continue;
        }
        client
            .upload_tender_request_file(&tender_request.id, document)
            .await
            .map_err(|error| UploadTenderToHshError::SendFailed {
                step: HshUploadStep::DocumentsForSuppliers,
                document: Some(document.file_name.clone()),
                error,
            })?;
    }

    Ok(HshUploadSent {
        lines: plan.lines.len(),
        documents_for_suppliers: plan.documents.len(),
    })
}

/// Creates the tender request, or finds the one an earlier upload created
async fn tender_request(
    client: &HshClient,
    organisation_id: &str,
    plan: &HshUploadPlan,
) -> Result<HshTenderRequest, HshError> {
    let input = HshInsertTenderRequest {
        id: plan.tender_id.clone(),
        organisation_id: organisation_id.to_string(),
        description: plan.description.clone(),
        closing_datetime: plan.closing_datetime,
        incoterm: plan.incoterm.clone(),
    };
    match client.insert_tender_request(&input).await {
        Ok(tender_request) => Ok(tender_request),
        Err(error) if error.details() == Some(TENDER_REQUEST_ALREADY_EXISTS) => client
            .tender_request(organisation_id, &plan.tender_id)
            .await?
            .ok_or(error),
        Err(error) => Err(error),
    }
}

/// The tender can still be uploaded: it is Confirmed, on the HSH route. Returning it to Planning
/// or changing its route is refused once the upload has started, so this fails only for a
/// tender changed before the start mark was written.
fn still_uploadable(tender: &TenderRow) -> Result<(), UploadTenderToHshError> {
    if tender.status != TenderStatus::Confirmed {
        return Err(UploadTenderToHshError::TenderNotConfirmed);
    }
    if tender.advertising_route != Some(TenderAdvertisingRoute::Hsh) {
        return Err(UploadTenderToHshError::NotAdvertisedThroughHsh);
    }
    Ok(())
}

/// Marks the upload started at `now`, before the first part is sent to HSH, checking in the same
/// transaction that the tender is still Confirmed on the HSH route. An upload that started
/// before keeps its first mark.
pub fn start_hsh_upload(
    ctx: &ServiceContext,
    plan: &HshUploadPlan,
    now: NaiveDateTime,
) -> Result<TenderRow, UploadTenderToHshError> {
    ctx.connection
        .transaction_sync(|connection| {
            let tender = find_store_tender_for_update(connection, &plan.store_id, &plan.tender_id)?;
            still_uploadable(&tender)?;
            if tender.hsh_upload_started_datetime.is_some() {
                return Ok(tender);
            }
            let started = TenderRow {
                hsh_upload_started_datetime: Some(now),
                ..tender
            };
            TenderRowRepository::new(connection).upsert_one(&started)?;
            Ok(started)
        })
        .map_err(|error: TransactionError<UploadTenderToHshError>| error.to_inner_error())
}

/// Marks the tender uploaded at `now` by the context's user, and logs what was sent. A tender
/// another upload has just marked is returned as it is. A tender no longer Confirmed on the HSH
/// route isn't marked.
pub fn record_hsh_upload(
    ctx: &ServiceContext,
    plan: &HshUploadPlan,
    sent: HshUploadSent,
    now: NaiveDateTime,
) -> Result<TenderRow, UploadTenderToHshError> {
    ctx.connection
        .transaction_sync(|connection| {
            let tender = find_store_tender_for_update(connection, &plan.store_id, &plan.tender_id)?;
            still_uploadable(&tender)?;
            if tender.hsh_uploaded_datetime.is_some() {
                return Ok(tender);
            }
            let uploaded = TenderRow {
                hsh_uploaded_datetime: Some(now),
                hsh_uploaded_by: Some(ctx.user_id.clone()),
                ..tender
            };
            let repository = TenderRowRepository::new(connection);
            repository.upsert_one(&uploaded)?;
            activity_log_entry(
                ctx,
                ActivityLogType::TenderUploadedToHsh,
                Some(uploaded.id.clone()),
                None,
                serde_json::to_string(&sent).ok(),
            )?;
            repository
                .find_one_by_id(&uploaded.id)?
                .ok_or(UploadTenderToHshError::DatabaseError(
                    RepositoryError::NotFound,
                ))
        })
        .map_err(|error: TransactionError<UploadTenderToHshError>| error.to_inner_error())
}

impl From<RepositoryError> for UploadTenderToHshError {
    fn from(error: RepositoryError) -> Self {
        UploadTenderToHshError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for UploadTenderToHshError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            TenderLookupError::DoesNotExist => UploadTenderToHshError::TenderDoesNotExist,
            TenderLookupError::NotThisStore => UploadTenderToHshError::NotThisStoreTender,
            TenderLookupError::DatabaseError(error) => UploadTenderToHshError::DatabaseError(error),
        }
    }
}
