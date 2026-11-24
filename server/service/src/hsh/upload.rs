//! Uploading a confirmed tender to Health Supply Hub (spec/procurement/hsh/rules.md, "Uploading a
//! tender"). The upload puts the tender on HSH as a draft: the tender request, then its lines,
//! then its documents for suppliers, then its invitations.
//!
//! It runs in three steps, so no database connection is held while HSH is called:
//! [`prepare_hsh_upload`] checks the tender can be uploaded and reads everything to send,
//! [`send_hsh_upload`] sends it, and [`record_hsh_upload`] marks the tender uploaded.
//! [`upload_tender_to_hsh`] runs the three.
//!
//! An upload that stops part way can be run again: what HSH says it already has is left as it
//! is, and only the rest is sent. The tender counts as uploaded only once every part is sent.

use std::collections::HashSet;

use chrono::{DateTime, NaiveDateTime, Utc};
use repository::{
    ActivityLogType, EqualFilter, ItemRowRepository, NameRowRepository, RepositoryError,
    StorageConnection, TenderAdvertisingRoute, TenderDocumentFilter, TenderDocumentPurpose,
    TenderDocumentRepository, TenderLineFilter, TenderLineRepository, TenderRow,
    TenderRowRepository, TenderStatus, TenderSupplierFilter, TenderSupplierRepository,
    TenderWorkflow, TransactionError,
};
use serde::Serialize;
use tokio::sync::Mutex;

use super::{
    HshClient, HshError,
    settings::{HshSettings, get_hsh_settings, is_central_server_connected_to_hsh},
    types::{
        HshFile, HshInsertTenderRequest, HshInsertTenderRequestLine, HshTenderRequest,
        HshUpdateTenderRequest, HshWorkflowType, HshWorkflowTypeInput,
    },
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
const ORGANISATION_ALREADY_INVITED: &str = "OrganisationAlreadyInvited";

/// One upload at a time on this server, so two presses of Upload can't send a tender's documents
/// twice
static UPLOADING: Mutex<()> = Mutex::const_new(());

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
    AlreadyUploaded,
    /// HSH closes a tender when its deadline passes
    ResponseDeadlinePassed,
    /// The invited suppliers not linked to an HSH organisation, by name
    SuppliersNotLinkedToHsh(Vec<String>),
    /// A document for suppliers has no file on this server
    DocumentFileMissing(String),
    /// HSH refused a part of the upload or couldn't be reached. What was sent stays on HSH, and
    /// uploading again carries on from it.
    Hsh(HshError),
    DatabaseError(RepositoryError),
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
    pub is_governance: bool,
    /// Each line, without the tender request id HSH gets it with
    pub lines: Vec<HshInsertTenderRequestLine>,
    pub documents: Vec<HshFile>,
    /// Each invited supplier's HSH organisation id
    pub invitations: Vec<String>,
}

/// What a completed upload sent, as its log entry holds it
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct HshUploadSent {
    pub lines: usize,
    pub invited_suppliers: usize,
    pub documents_for_suppliers: usize,
}

/// Uploads the tender, as the user in the store, and returns it marked uploaded. `base_dir` is
/// the server's, where document files are kept.
pub async fn upload_tender_to_hsh(
    service_provider: &ServiceProvider,
    store_id: &str,
    user_id: &str,
    tender_id: &str,
    base_dir: &str,
) -> Result<TenderRow, UploadTenderToHshError> {
    let _uploading = UPLOADING.lock().await;
    let plan = {
        let ctx = service_provider.context(store_id.to_string(), user_id.to_string())?;
        prepare_hsh_upload(&ctx, store_id, tender_id, base_dir, Utc::now().naive_utc())?
    };
    let client = HshClient::new(plan.settings.clone()).map_err(UploadTenderToHshError::Hsh)?;
    let sent = send_hsh_upload(&client, &plan)
        .await
        .map_err(UploadTenderToHshError::Hsh)?;
    let ctx = service_provider.context(store_id.to_string(), user_id.to_string())?;
    record_hsh_upload(&ctx, &plan, sent, Utc::now().naive_utc())
}

/// Checks the tender can be uploaded at `now`, and reads what to send
pub fn prepare_hsh_upload(
    ctx: &ServiceContext,
    store_id: &str,
    tender_id: &str,
    base_dir: &str,
    now: NaiveDateTime,
) -> Result<HshUploadPlan, UploadTenderToHshError> {
    use UploadTenderToHshError as Error;
    let connection = &ctx.connection;
    let tender = find_store_tender(connection, store_id, tender_id)?;
    if tender.advertising_route != TenderAdvertisingRoute::Hsh {
        return Err(Error::NotAdvertisedThroughHsh);
    }
    let settings = match get_hsh_settings(connection)? {
        Some(settings) if is_central_server_connected_to_hsh(connection)? => settings,
        _ => return Err(Error::NotConnectedToHsh),
    };
    if tender.hsh_uploaded_datetime.is_some() {
        return Err(Error::AlreadyUploaded);
    }
    if tender.status != TenderStatus::Confirmed {
        return Err(Error::TenderNotConfirmed);
    }
    // A confirmed tender always has a deadline
    let closing_datetime = tender
        .response_deadline_datetime
        .filter(|deadline| *deadline > now)
        .ok_or(Error::ResponseDeadlinePassed)?;
    let invitations = invitations(connection, &tender.id)?;

    Ok(HshUploadPlan {
        store_id: store_id.to_string(),
        tender_id: tender.id.clone(),
        settings,
        description: tender.description.clone().unwrap_or_default(),
        closing_datetime: closing_datetime.and_utc(),
        incoterm: tender
            .incoterm
            .map(|incoterm| incoterm.as_ref().to_string()),
        is_governance: tender.workflow == TenderWorkflow::Governance,
        lines: lines(connection, &tender.id)?,
        documents: documents(connection, &tender.id, base_dir)?,
        invitations,
    })
}

/// Each invited supplier's HSH organisation id, or the names of those not linked to one
fn invitations(
    connection: &StorageConnection,
    tender_id: &str,
) -> Result<Vec<String>, UploadTenderToHshError> {
    let suppliers = TenderSupplierRepository::new(connection).query_by_filter(
        TenderSupplierFilter::new().tender_id(EqualFilter::equal_to(tender_id.to_string())),
    )?;
    let names = NameRowRepository::new(connection);
    let mut organisation_ids = Vec::new();
    let mut not_linked = Vec::new();
    for supplier in suppliers {
        let name = names
            .find_one_by_id(&supplier.supplier_name_id)?
            .ok_or(RepositoryError::NotFound)?;
        match name.hsh_id.filter(|id| !id.trim().is_empty()) {
            Some(hsh_id) => organisation_ids.push(hsh_id),
            None => not_linked.push(name.name),
        }
    }
    if !not_linked.is_empty() {
        return Err(UploadTenderToHshError::SuppliersNotLinkedToHsh(not_linked));
    }
    // Two suppliers linked to one organisation are one invitation on HSH
    let mut seen = HashSet::new();
    organisation_ids.retain(|id| seen.insert(id.clone()));
    Ok(organisation_ids)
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
            bytes,
        });
    }
    Ok(uploads)
}

/// Sends the plan to HSH, skipping what HSH says it already has
pub async fn send_hsh_upload(
    client: &HshClient,
    plan: &HshUploadPlan,
) -> Result<HshUploadSent, HshError> {
    let organisation = client.organisation().await?;
    let tender_request = tender_request(client, &organisation.id, plan).await?;

    let wanted = if plan.is_governance {
        HshWorkflowType::Governance
    } else {
        HshWorkflowType::Standard
    };
    // HSH starts every tender request as Standard
    if tender_request.workflow_type != wanted && plan.is_governance {
        client
            .update_tender_request(&HshUpdateTenderRequest {
                id: tender_request.id.clone(),
                workflow_type: Some(HshWorkflowTypeInput::Governance),
                ..Default::default()
            })
            .await?;
    }

    for line in &plan.lines {
        match client.insert_tender_request_line(line).await {
            Ok(_) => {}
            Err(error) if error.details() == Some(TENDER_REQUEST_LINE_ALREADY_EXISTS) => {}
            Err(error) => return Err(error),
        }
    }

    // HSH gives each file its own id, so a file HSH already has is known by its name
    let mut on_hsh: Vec<String> = client
        .tender_request_uploads(&organisation.id, &tender_request.id)
        .await?
        .into_iter()
        .map(|upload| upload.file_name)
        .collect();
    for document in &plan.documents {
        if let Some(index) = on_hsh.iter().position(|name| *name == document.file_name) {
            on_hsh.swap_remove(index);
            continue;
        }
        client
            .upload_tender_request_file(&tender_request.id, document.clone())
            .await?;
    }

    for organisation_id in &plan.invitations {
        match client
            .invite_supplier(&tender_request.id, organisation_id)
            .await
        {
            Ok(_) => {}
            Err(error) if error.details() == Some(ORGANISATION_ALREADY_INVITED) => {}
            Err(error) => return Err(error),
        }
    }

    Ok(HshUploadSent {
        lines: plan.lines.len(),
        invited_suppliers: plan.invitations.len(),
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

/// Marks the tender uploaded at `now` by the context's user, and logs what was sent. A tender
/// another upload has just marked is returned as it is.
pub fn record_hsh_upload(
    ctx: &ServiceContext,
    plan: &HshUploadPlan,
    sent: HshUploadSent,
    now: NaiveDateTime,
) -> Result<TenderRow, UploadTenderToHshError> {
    ctx.connection
        .transaction_sync(|connection| {
            let tender = find_store_tender_for_update(connection, &plan.store_id, &plan.tender_id)?;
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
