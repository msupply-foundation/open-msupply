//! Downloading the quotes suppliers submitted on Health Supply Hub into the tender
//! (spec/procurement/hsh/rules.md, "Downloading quotes" and "Statuses HSH moves a tender
//! through").
//!
//! It runs in steps, so no database connection is held while HSH is called:
//! [`prepare_hsh_download`] checks the tender can be downloaded, the HSH reads fetch the
//! submitted quotes, their lines, the manufacturers and the attachments not held yet, and
//! [`apply_hsh_download`] keeps what can be loaded, in one transaction. The database steps and
//! the attachments' file writes run off the async workers.
//!
//! A download loads only what the tender doesn't have yet: a quote line or file already
//! downloaded is skipped, so a quote a user has changed keeps the change. Each quote is matched
//! to a supplier by its HSH organisation id. An organisation linked to no live supplier, to more
//! than one, or to one not visible in the tender's store, has nothing loaded and is listed, as is
//! each line in a currency open mSupply doesn't have, with figures it can't use or for a line the
//! tender doesn't have, and each attachment HSH didn't give. Open mSupply creates no suppliers in
//! v1.

use std::collections::{BTreeMap, HashMap, HashSet};

use chrono::{DateTime, FixedOffset, NaiveDate, Utc};
use repository::{
    ActivityLogType, CurrencyRow, EqualFilter, NameFilter, NameRepository, NameRow,
    RepositoryError, StorageConnection, SyncFileDirection, SyncFileReferenceRow,
    SyncFileReferenceRowRepository, SyncFileStatus, TenderDeliveryMethod, TenderDocumentFilter,
    TenderDocumentPurpose, TenderDocumentRepository, TenderDocumentRow,
    TenderDocumentRowRepository, TenderLineFilter, TenderLineRepository,
    TenderQuoteEvaluationOutcome, TenderQuoteFilter, TenderQuoteRepository, TenderQuoteRow,
    TenderQuoteRowRepository, TenderRow, TenderRowRepository, TenderStatus, TenderSupplierAddedBy,
    TenderSupplierRow, TenderSupplierRowRepository, TransactionError,
};
use serde::Serialize;
use tokio::sync::Mutex;
use util::uuid::uuid;

use super::{
    HshClient, HshError,
    check::{CheckTenderOnHshError, apply_hsh_check},
    settings::{HshSettings, get_hsh_settings, is_central_server_connected_to_hsh},
    suppliers::suppliers_by_hsh_id,
    types::{
        HshOrganisationRef, HshQuote, HshQuoteLine, HshQuoteStatus, HshQuoteSummary,
        HshTenderRequest, HshTenderRequestStatus,
    },
};
use crate::{
    activity_log::activity_log_entry,
    service_provider::{ServiceContext, ServiceProvider},
    static_files::{StaticFileCategory, StaticFileService},
    tender::{
        common::{TenderLookupError, find_store_tender, find_store_tender_for_update},
        mark_as_sent::date_sent_keeps_rules,
    },
    tender_document::TENDER_DOCUMENT_TABLE_NAME,
    tender_exchange_rate::add_tender_exchange_rate_for_currency,
    tender_quote::load::{
        currencies_by_code, date_responded_keeps_rules, move_to_responses_received,
    },
};

/// One download at a time on this server, so two presses of Download can't add a supplier, a
/// quote line or a file twice
static DOWNLOADING: Mutex<()> = Mutex::const_new(());

#[derive(Debug, PartialEq)]
pub enum DownloadHshQuotesError {
    TenderDoesNotExist,
    NotThisStoreTender,
    /// Only an uploaded tender is on HSH
    NotUploaded,
    /// The central server isn't connected to HSH
    NotConnectedToHsh,
    TenderIsFinalised,
    /// The tender is in Planning, so it isn't on HSH to download from
    TenderInPlanning,
    /// HSH has no tender request for the tender
    NotFoundOnHsh,
    /// HSH hasn't closed the tender request, so its quotes can't be read yet. `closing_datetime`
    /// is when HSH closes it, for a tender still open there.
    NotClosedOnHsh {
        status: HshTenderRequestStatus,
        closing_datetime: DateTime<Utc>,
    },
    /// A Governance tender whose quotes a governance user hasn't released on HSH
    QuotesNotReleased,
    /// HSH couldn't be reached, or refused a read. Nothing was loaded.
    Hsh(HshError),
    /// The server's folder for attachments couldn't be used. Nothing was loaded.
    FileNotStored(String),
    DatabaseError(RepositoryError),
}

/// Something a download couldn't load, or loaded without a detail, and why
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "reason", rename_all = "kebab-case")]
pub enum HshNotLoaded {
    /// No live supplier is linked to the HSH organisation. It is linked, or set up and linked,
    /// in legacy mSupply, and its quotes load on the next download once the link has synced.
    #[serde(rename_all = "kebab-case")]
    UnlinkedOrganisation { hsh_name: String, hsh_code: String },
    /// More than one live supplier is linked to the HSH organisation: they are duplicates, to
    /// merge in legacy mSupply. Nothing is loaded against either until then.
    #[serde(rename_all = "kebab-case")]
    SeveralSuppliersLinked {
        hsh_name: String,
        hsh_code: String,
        suppliers: Vec<String>,
    },
    /// The supplier linked to the HSH organisation isn't visible in the tender's store
    #[serde(rename_all = "kebab-case")]
    SupplierNotVisible {
        hsh_name: String,
        hsh_code: String,
        supplier: String,
    },
    /// Quote lines in a currency open mSupply doesn't have. The supplier's other lines load.
    #[serde(rename_all = "kebab-case")]
    CurrencyMissing {
        currency: String,
        supplier: String,
        quote_count: usize,
    },
    /// Quote lines naming a manufacturer HSH doesn't list as one. They load with no
    /// manufacturer.
    #[serde(rename_all = "kebab-case")]
    ManufacturerNotListed {
        supplier: String,
        quote_count: usize,
    },
    /// Quote lines whose number of packs or pack size isn't more than 0, or whose price is less
    /// than 0, or any of them not a number. Every other way of creating a quote refuses them. A
    /// price of 0 loads: HSH allows it for donated stock.
    #[serde(rename_all = "kebab-case")]
    FiguresNotUsable {
        supplier: String,
        quote_count: usize,
    },
    /// Quote lines answering a tender line the tender doesn't have
    #[serde(rename_all = "kebab-case")]
    TenderLineNotFound {
        supplier: String,
        quote_count: usize,
    },
    /// An attachment HSH didn't give, or that couldn't be kept on this server. The supplier's
    /// quotes load, and a later download tries the attachment again.
    #[serde(rename_all = "kebab-case")]
    AttachmentNotLoaded { supplier: String, file_name: String },
}

/// What a download loaded, and what it couldn't
#[derive(Debug, Clone, PartialEq)]
pub struct HshQuotesDownload {
    /// The tender after the download
    pub tender: TenderRow,
    /// How many suppliers have a submitted quote on HSH
    pub submitted_supplier_count: usize,
    /// How many suppliers had quotes loaded by this download
    pub supplier_count: usize,
    pub quote_count: usize,
    pub document_count: usize,
    /// The suppliers this download added to the tender, by name
    pub added_suppliers: Vec<String>,
    pub not_loaded: Vec<HshNotLoaded>,
}

/// The "quotes downloaded from HSH" log entry
#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
struct DownloadedLog<'a> {
    supplier_count: usize,
    quote_count: usize,
    document_count: usize,
    #[serde(skip_serializing_if = "<[_]>::is_empty")]
    not_loaded: &'a [HshNotLoaded],
}

/// A supplier added by a download, logged with Source's "supplier added" event
#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
struct SupplierAddedLog<'a> {
    supplier: &'a str,
    added_by: &'a str,
}

/// What a download needs from the tender before HSH is called
#[derive(Debug, Clone)]
pub struct HshDownloadPlan {
    pub tender: TenderRow,
    pub settings: HshSettings,
    /// The HSH files the tender already holds, so they aren't fetched again
    pub held_file_ids: HashSet<String>,
}

/// What HSH said: the tender request and every submitted quote with its lines and attachments
#[derive(Debug, Clone, Default)]
pub struct HshSubmittedQuotes {
    pub quotes: Vec<HshQuote>,
    pub lines: Vec<HshQuoteLine>,
    pub summaries: Vec<HshQuoteSummary>,
    /// The organisations HSH lists as manufacturers, by id
    pub manufacturers: HashMap<String, String>,
    /// The attachments not held yet, each with its file
    pub attachments: Vec<HshAttachment>,
    /// The attachments not held yet that HSH didn't give, or that couldn't be kept on this
    /// server
    pub failed_attachments: Vec<HshFailedAttachment>,
}

/// An attachment a download couldn't fetch from HSH or keep on this server
#[derive(Debug, Clone, PartialEq)]
pub struct HshFailedAttachment {
    pub quote_id: String,
    pub file_name: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct HshAttachment {
    pub hsh_file_id: String,
    pub quote_id: String,
    pub file_name: String,
    pub mime_type: Option<String>,
    pub bytes: Vec<u8>,
}

/// Downloads the submitted quotes from HSH into the tender, as the user in the store.
/// `base_dir` is the server's, where attachments are kept; `time_zone` is the user's, which a
/// supplier's dates are counted in.
pub async fn download_hsh_quotes(
    service_provider: &ServiceProvider,
    store_id: &str,
    user_id: &str,
    tender_id: &str,
    base_dir: &str,
    time_zone: FixedOffset,
) -> Result<HshQuotesDownload, DownloadHshQuotesError> {
    let _downloading = DOWNLOADING.lock().await;
    let context = || service_provider.context(store_id.to_string(), user_id.to_string());
    let (store, tender) = (store_id.to_string(), tender_id.to_string());
    let plan = {
        let (ctx, store, tender) = (context()?, store.clone(), tender.clone());
        blocking(move || prepare_hsh_download(&ctx.connection, &store, &tender)).await?
    };
    let client = HshClient::new(plan.settings.clone()).map_err(DownloadHshQuotesError::Hsh)?;
    let organisation = client
        .organisation()
        .await
        .map_err(DownloadHshQuotesError::Hsh)?;
    let tender_request = client
        .tender_request(&organisation.id, tender_id)
        .await
        .map_err(DownloadHshQuotesError::Hsh)?
        .ok_or(DownloadHshQuotesError::NotFoundOnHsh)?;
    let summaries = client
        .quote_summaries(tender_id)
        .await
        .map_err(DownloadHshQuotesError::Hsh)?;

    // A tender HSH has published, not yet checked, becomes Advertised first, so no status is
    // skipped; the check also fills each invited supplier's date sent
    {
        let (ctx, store, tender) = (context()?, store.clone(), tender.clone());
        let (tender_request, summaries) = (tender_request.clone(), summaries.clone());
        blocking(move || {
            apply_hsh_check(
                &ctx,
                &store,
                &tender,
                &tender_request,
                &summaries,
                &time_zone,
            )?;
            Ok(())
        })
        .await?;
    }
    check_downloadable(&tender_request)?;

    let submitted = read_submitted_quotes(&client, &organisation.id, &tender_request, summaries)
        .await
        .map_err(DownloadHshQuotesError::Hsh)?;
    let loadable_organisations = {
        let (ctx, store, quotes) = (context()?, store.clone(), submitted.quotes.clone());
        blocking(move || Ok(loadable_organisations(&ctx.connection, &store, &quotes)?)).await?
    };
    let (attachments, mut failed_attachments) = read_attachments(
        &client,
        &organisation.id,
        tender_id,
        &submitted.quotes,
        &loadable_organisations,
        &plan.held_file_ids,
    )
    .await
    .map_err(DownloadHshQuotesError::Hsh)?;
    let (attachments, stored, not_stored) = {
        let base_dir = base_dir.to_string();
        blocking(move || {
            let (stored, not_stored) = store_attachments(&base_dir, &attachments)?;
            Ok((attachments, stored, not_stored))
        })
        .await?
    };
    failed_attachments.extend(not_stored);
    let submitted = HshSubmittedQuotes {
        attachments,
        failed_attachments,
        ..submitted
    };

    let ctx = context()?;
    blocking(move || {
        let result = apply_hsh_download(&ctx, &store, &tender, &submitted, &stored, &time_zone);
        if result.is_err() {
            // Rolled back, so no document refers to them
            remove_stored_files(&stored);
        }
        result
    })
    .await
}

/// Runs `work` on the blocking thread pool: the database steps and the attachments' file writes
/// hold a thread until they finish, which mustn't be one of the server's async workers
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, DownloadHshQuotesError> + Send + 'static,
) -> Result<T, DownloadHshQuotesError> {
    tokio::task::spawn_blocking(work).await.map_err(|error| {
        DownloadHshQuotesError::DatabaseError(RepositoryError::as_db_error(
            "Downloading quotes from Health Supply Hub",
            error.to_string(),
        ))
    })?
}

/// Checks the tender can be downloaded, and reads what the download needs from it
pub fn prepare_hsh_download(
    connection: &StorageConnection,
    store_id: &str,
    tender_id: &str,
) -> Result<HshDownloadPlan, DownloadHshQuotesError> {
    let tender = find_store_tender(connection, store_id, tender_id)?;
    check_tender_status(&tender)?;
    let settings = match get_hsh_settings(connection)? {
        Some(settings) if is_central_server_connected_to_hsh(connection)? => settings,
        _ => return Err(DownloadHshQuotesError::NotConnectedToHsh),
    };
    let held_file_ids = TenderDocumentRepository::new(connection)
        .query_by_filter(
            TenderDocumentFilter::new().tender_id(EqualFilter::equal_to(tender.id.clone())),
        )?
        .into_iter()
        .filter_map(|document| document.hsh_file_id)
        .collect();
    Ok(HshDownloadPlan {
        tender,
        settings,
        held_file_ids,
    })
}

/// Uploaded, and Confirmed through Negotiation and Award. A tender still Confirmed may be
/// published on HSH already: the download's check moves it to Advertised.
fn check_tender_status(tender: &TenderRow) -> Result<(), DownloadHshQuotesError> {
    if tender.hsh_uploaded_datetime.is_none() {
        return Err(DownloadHshQuotesError::NotUploaded);
    }
    match tender.status {
        TenderStatus::Planning => Err(DownloadHshQuotesError::TenderInPlanning),
        TenderStatus::Finalised => Err(DownloadHshQuotesError::TenderIsFinalised),
        TenderStatus::Confirmed
        | TenderStatus::Advertised
        | TenderStatus::ResponsesReceived
        | TenderStatus::Evaluation
        | TenderStatus::NegotiationAndAward => Ok(()),
    }
}

/// HSH gives a tender request's quotes only once it has closed it, and a Governance tender's
/// only once a governance user has released them
pub fn check_downloadable(tender_request: &HshTenderRequest) -> Result<(), DownloadHshQuotesError> {
    if tender_request.status != HshTenderRequestStatus::Closed {
        return Err(DownloadHshQuotesError::NotClosedOnHsh {
            status: tender_request.status,
            closing_datetime: tender_request.closing_datetime,
        });
    }
    if !tender_request.quotes_downloadable {
        return Err(DownloadHshQuotesError::QuotesNotReleased);
    }
    Ok(())
}

/// The submitted quotes, their lines, and the manufacturers HSH lists. Draft and withdrawn
/// quotes are left out: HSH gives no lines for them.
async fn read_submitted_quotes(
    client: &HshClient,
    organisation_id: &str,
    tender_request: &HshTenderRequest,
    summaries: Vec<HshQuoteSummary>,
) -> Result<HshSubmittedQuotes, HshError> {
    let quotes: Vec<HshQuote> = client
        .all_quotes(organisation_id, &tender_request.id)
        .await?
        .into_iter()
        .filter(|quote| quote.status == HshQuoteStatus::Confirmed)
        .collect();
    if quotes.is_empty() {
        return Ok(HshSubmittedQuotes {
            summaries,
            ..Default::default()
        });
    }
    let quote_ids: Vec<String> = quotes.iter().map(|quote| quote.id.clone()).collect();
    let lines = client.all_quote_lines(organisation_id, &quote_ids).await?;
    let manufacturers = client
        .tender_request_organisations(&tender_request.id)
        .await?
        .manufacturers
        .nodes
        .into_iter()
        .filter(|organisation| organisation.is_manufacturer)
        .map(|organisation| (organisation.id, organisation.name))
        .collect();
    Ok(HshSubmittedQuotes {
        quotes,
        lines,
        summaries,
        manufacturers,
        ..Default::default()
    })
}

/// The organisations whose quotes can load: each linked to exactly one live supplier, visible in
/// the store as a supplier
fn loadable_organisations(
    connection: &StorageConnection,
    store_id: &str,
    quotes: &[HshQuote],
) -> Result<HashSet<String>, RepositoryError> {
    let organisation_ids: Vec<String> = quotes
        .iter()
        .map(|quote| quote.organisation_id.clone())
        .collect();
    let mut loadable = HashSet::new();
    for (organisation_id, suppliers) in suppliers_by_hsh_id(connection, &organisation_ids)? {
        if let [supplier] = suppliers.as_slice() {
            if is_supplier_of_store(connection, store_id, &supplier.id)? {
                loadable.insert(organisation_id);
            }
        }
    }
    Ok(loadable)
}

/// A name visible in the store and marked as its supplier, as inviting one by hand needs
fn is_supplier_of_store(
    connection: &StorageConnection,
    store_id: &str,
    name_id: &str,
) -> Result<bool, RepositoryError> {
    Ok(NameRepository::new(connection)
        .query_one(
            store_id,
            NameFilter::new()
                .id(EqualFilter::equal_to(name_id.to_string()))
                .is_visible(true)
                .match_is_supplier(true),
        )?
        .is_some())
}

/// The attachments to the loadable suppliers' quotes that the tender doesn't hold yet, each with
/// its file, and those HSH didn't give. One file HSH won't give, such as one deleted there, is
/// listed rather than stopping the download, so it can't hold back every supplier's quotes.
async fn read_attachments(
    client: &HshClient,
    organisation_id: &str,
    tender_id: &str,
    quotes: &[HshQuote],
    loadable_organisations: &HashSet<String>,
    held_file_ids: &HashSet<String>,
) -> Result<(Vec<HshAttachment>, Vec<HshFailedAttachment>), HshError> {
    let loadable_quotes: HashSet<&str> = quotes
        .iter()
        .filter(|quote| loadable_organisations.contains(&quote.organisation_id))
        .map(|quote| quote.id.as_str())
        .collect();
    if loadable_quotes.is_empty() {
        return Ok((Vec::new(), Vec::new()));
    }
    let mut attachments = Vec::new();
    let mut failed = Vec::new();
    for upload in client.quote_uploads(organisation_id, tender_id).await? {
        if !loadable_quotes.contains(upload.quote_id.as_str()) || held_file_ids.contains(&upload.id)
        {
            continue;
        }
        match client.quote_file(&upload.quote_id, &upload.id).await {
            Ok(bytes) => attachments.push(HshAttachment {
                hsh_file_id: upload.id,
                quote_id: upload.quote_id,
                file_name: upload.file_name,
                mime_type: upload.content_type.filter(|mime| !mime.is_empty()),
                bytes,
            }),
            Err(error) => {
                log::warn!(
                    "Health Supply Hub didn't give the attachment {} to quote {}: {error}",
                    upload.id,
                    upload.quote_id
                );
                failed.push(HshFailedAttachment {
                    quote_id: upload.quote_id,
                    file_name: upload.file_name,
                });
            }
        }
    }
    Ok((attachments, failed))
}

/// An attachment kept on this server, under the document it will be the first version of
#[derive(Debug, Clone, PartialEq)]
pub struct StoredHshAttachment {
    pub hsh_file_id: String,
    pub document_id: String,
    pub file_id: String,
    pub total_bytes: i32,
    /// Where the file is, to remove it if the download is rolled back
    pub path: String,
}

/// Keeps each attachment's file on this server, and lists those it couldn't keep, such as one
/// whose name is empty once cleaned up
fn store_attachments(
    base_dir: &str,
    attachments: &[HshAttachment],
) -> Result<(Vec<StoredHshAttachment>, Vec<HshFailedAttachment>), DownloadHshQuotesError> {
    if attachments.is_empty() {
        return Ok((Vec::new(), Vec::new()));
    }
    let files = StaticFileService::new(base_dir)
        .map_err(|error| DownloadHshQuotesError::FileNotStored(error.to_string()))?;
    let mut stored = Vec::new();
    let mut failed = Vec::new();
    for attachment in attachments {
        let document_id = uuid();
        let file = files.store_file(
            &attachment.file_name,
            StaticFileCategory::SyncFile(
                TENDER_DOCUMENT_TABLE_NAME.to_string(),
                document_id.clone(),
            ),
            &attachment.bytes,
        );
        match file {
            Ok(file) => stored.push(StoredHshAttachment {
                hsh_file_id: attachment.hsh_file_id.clone(),
                document_id,
                file_id: file.id,
                total_bytes: i32::try_from(attachment.bytes.len()).unwrap_or(i32::MAX),
                path: file.path,
            }),
            Err(error) => {
                log::warn!(
                    "The attachment {} from Health Supply Hub couldn't be kept: {error}",
                    attachment.hsh_file_id
                );
                failed.push(HshFailedAttachment {
                    quote_id: attachment.quote_id.clone(),
                    file_name: attachment.file_name.clone(),
                });
            }
        }
    }
    Ok((stored, failed))
}

/// Removes the files of a download that was rolled back. One that can't be removed is only
/// logged: nothing refers to it.
fn remove_stored_files(stored: &[StoredHshAttachment]) {
    for file in stored {
        if let Err(error) = std::fs::remove_file(&file.path) {
            log::warn!(
                "Couldn't remove {} after a download failed: {error}",
                file.path
            );
        }
    }
}

/// Keeps every submitted quote line the tender doesn't have yet that can be loaded, with each
/// supplier's dates and attachments, in one transaction. The first download that loads a quote
/// moves an Advertised tender to Responses Received.
pub fn apply_hsh_download(
    ctx: &ServiceContext,
    store_id: &str,
    tender_id: &str,
    submitted: &HshSubmittedQuotes,
    stored: &[StoredHshAttachment],
    time_zone: &FixedOffset,
) -> Result<HshQuotesDownload, DownloadHshQuotesError> {
    ctx.connection
        .transaction_sync(|connection| {
            let tender = find_store_tender_for_update(connection, store_id, tender_id)?;
            check_tender_status(&tender)?;
            let mut applied = Applied::default();

            let tender_line_ids: HashSet<String> = TenderLineRepository::new(connection)
                .query_by_filter(
                    TenderLineFilter::new().tender_id(EqualFilter::equal_to(tender.id.clone())),
                )?
                .into_iter()
                .map(|line| line.id)
                .collect();
            let held_lines: HashSet<String> = TenderQuoteRepository::new(connection)
                .query_by_filter(
                    TenderQuoteFilter::new().tender_id(EqualFilter::equal_to(tender.id.clone())),
                )?
                .into_iter()
                .filter_map(|quote| quote.hsh_quote_line_id)
                .collect();
            let held_files: HashSet<String> = TenderDocumentRepository::new(connection)
                .query_by_filter(
                    TenderDocumentFilter::new().tender_id(EqualFilter::equal_to(tender.id.clone())),
                )?
                .into_iter()
                .filter_map(|document| document.hsh_file_id)
                .collect();
            let currencies = currencies_by_code(connection)?;

            // Each supplier's submitted quotes, in its HSH name's order, so the outcome reads the
            // same on every download
            let mut by_organisation: BTreeMap<(String, String), Vec<&HshQuote>> = BTreeMap::new();
            for quote in &submitted.quotes {
                let organisation = organisation_of(quote);
                by_organisation
                    .entry((organisation.name.clone(), quote.organisation_id.clone()))
                    .or_default()
                    .push(quote);
            }
            applied.submitted_supplier_count = by_organisation.len();
            let organisation_ids: Vec<String> = by_organisation
                .keys()
                .map(|(_, organisation_id)| organisation_id.clone())
                .collect();
            let linked = suppliers_by_hsh_id(connection, &organisation_ids)?;
            let invited: HashMap<String, TenderSupplierRow> =
                TenderSupplierRowRepository::new(connection)
                    .find_many_by_tender_id(&tender.id)?
                    .into_iter()
                    .map(|supplier| (supplier.supplier_name_id.clone(), supplier))
                    .collect();

            for ((_, organisation_id), quotes) in &by_organisation {
                let organisation = organisation_of(quotes[0]);
                let supplier = match linked.get(organisation_id).map(Vec::as_slice) {
                    None | Some([]) => {
                        applied.not_loaded.push(HshNotLoaded::UnlinkedOrganisation {
                            hsh_name: organisation.name.clone(),
                            hsh_code: organisation.code.clone(),
                        });
                        continue;
                    }
                    Some([supplier]) => supplier,
                    Some(suppliers) => {
                        applied
                            .not_loaded
                            .push(HshNotLoaded::SeveralSuppliersLinked {
                                hsh_name: organisation.name.clone(),
                                hsh_code: organisation.code.clone(),
                                suppliers: suppliers.iter().map(|name| name.name.clone()).collect(),
                            });
                        continue;
                    }
                };
                if !is_supplier_of_store(connection, store_id, &supplier.id)? {
                    applied.not_loaded.push(HshNotLoaded::SupplierNotVisible {
                        hsh_name: organisation.name.clone(),
                        hsh_code: organisation.code.clone(),
                        supplier: supplier.name.clone(),
                    });
                    continue;
                }
                let lines = SupplierLines {
                    quotes,
                    lines: &submitted.lines,
                    tender_line_ids: &tender_line_ids,
                    held_lines: &held_lines,
                    currencies: &currencies,
                    manufacturers: &submitted.manufacturers,
                };
                apply_supplier(
                    ctx,
                    connection,
                    &tender,
                    supplier,
                    invited.get(&supplier.id),
                    &lines,
                    submitted,
                    stored,
                    &held_files,
                    time_zone,
                    &mut applied,
                )?;
            }

            if applied.quote_count > 0 {
                if tender.status == TenderStatus::Advertised {
                    move_to_responses_received(ctx, connection, &tender, Utc::now().naive_utc())?;
                }
                // After the status move, which a currency's rate must not overwrite
                for currency_id in &applied.currency_ids {
                    add_tender_exchange_rate_for_currency(connection, &tender.id, currency_id)?;
                }
            }

            // Logged whenever the download did something or couldn't: a quote or a supplier
            // added, or something it couldn't load, so the reasons stay on record. Only a
            // download that found nothing at all goes unlogged (rules § activity log).
            if applied.quote_count > 0
                || !applied.added_suppliers.is_empty()
                || !applied.not_loaded.is_empty()
            {
                activity_log_entry(
                    ctx,
                    ActivityLogType::TenderQuotesDownloadedFromHsh,
                    Some(tender.id.clone()),
                    None,
                    Some(
                        serde_json::to_string(&DownloadedLog {
                            supplier_count: applied.supplier_count,
                            quote_count: applied.quote_count,
                            document_count: applied.document_count,
                            not_loaded: &applied.not_loaded,
                        })
                        .unwrap_or_default(),
                    ),
                )?;
            }

            let tender = TenderRowRepository::new(connection)
                .find_one_by_id(&tender.id)?
                .ok_or(RepositoryError::NotFound)?;
            Ok(HshQuotesDownload {
                tender,
                submitted_supplier_count: applied.submitted_supplier_count,
                supplier_count: applied.supplier_count,
                quote_count: applied.quote_count,
                document_count: applied.document_count,
                added_suppliers: applied.added_suppliers,
                not_loaded: applied.not_loaded,
            })
        })
        .map_err(|error: TransactionError<DownloadHshQuotesError>| error.to_inner_error())
}

#[derive(Default)]
struct Applied {
    submitted_supplier_count: usize,
    supplier_count: usize,
    quote_count: usize,
    document_count: usize,
    added_suppliers: Vec<String>,
    not_loaded: Vec<HshNotLoaded>,
    currency_ids: HashSet<String>,
}

/// What a supplier's lines are read against
struct SupplierLines<'a> {
    quotes: &'a [&'a HshQuote],
    lines: &'a [HshQuoteLine],
    tender_line_ids: &'a HashSet<String>,
    held_lines: &'a HashSet<String>,
    currencies: &'a HashMap<String, CurrencyRow>,
    manufacturers: &'a HashMap<String, String>,
}

/// Loads one linked, visible supplier's new quote lines and attachments, adding it to the
/// tender if it isn't invited, and fills its dates from HSH
#[allow(clippy::too_many_arguments)]
fn apply_supplier(
    ctx: &ServiceContext,
    connection: &StorageConnection,
    tender: &TenderRow,
    supplier: &NameRow,
    invited: Option<&TenderSupplierRow>,
    lines: &SupplierLines,
    submitted: &HshSubmittedQuotes,
    stored: &[StoredHshAttachment],
    held_files: &HashSet<String>,
    time_zone: &FixedOffset,
    applied: &mut Applied,
) -> Result<(), DownloadHshQuotesError> {
    let supplier_rows = TenderSupplierRowRepository::new(connection);
    let tender_supplier = match invited {
        Some(invited) => invited.clone(),
        None => {
            // Invited on HSH, or came through an invitation link
            let row = TenderSupplierRow {
                id: uuid(),
                tender_id: tender.id.clone(),
                supplier_name_id: supplier.id.clone(),
                added_by: TenderSupplierAddedBy::Hsh,
                ..Default::default()
            };
            supplier_rows.upsert_one(&row)?;
            activity_log_entry(
                ctx,
                ActivityLogType::TenderSupplierAdded,
                Some(tender.id.clone()),
                None,
                Some(
                    serde_json::to_string(&SupplierAddedLog {
                        supplier: &supplier.name,
                        added_by: TenderSupplierAddedBy::Hsh.as_ref(),
                    })
                    .unwrap_or_default(),
                ),
            )?;
            applied.added_suppliers.push(supplier.name.clone());
            supplier_rows
                .find_one_by_id(&row.id)?
                .ok_or(RepositoryError::NotFound)?
        }
    };

    let quote_ids: HashSet<&str> = lines.quotes.iter().map(|quote| quote.id.as_str()).collect();
    let mut not_on_tender = 0;
    let mut missing_currencies: BTreeMap<String, usize> = BTreeMap::new();
    let mut not_usable = 0;
    let mut unlisted_manufacturers = 0;
    let mut loaded = 0;
    let quote_rows = TenderQuoteRowRepository::new(connection);
    for line in lines
        .lines
        .iter()
        .filter(|line| quote_ids.contains(line.quote_id.as_str()))
    {
        if lines.held_lines.contains(&line.id) {
            continue;
        }
        if !lines.tender_line_ids.contains(&line.tender_request_line_id) {
            not_on_tender += 1;
            continue;
        }
        let code = line.currency.trim().to_uppercase();
        let Some(currency) = lines.currencies.get(&code) else {
            *missing_currencies.entry(code).or_default() += 1;
            continue;
        };
        if !figures_are_usable(line) {
            not_usable += 1;
            continue;
        }
        let manufacturer = lines.manufacturers.get(&line.manufacturer_id);
        if manufacturer.is_none() {
            unlisted_manufacturers += 1;
        }
        quote_rows.upsert_one(&quote_from_hsh(
            &tender_supplier.id,
            line,
            &currency.id,
            manufacturer.cloned().unwrap_or_default(),
        ))?;
        applied.currency_ids.insert(currency.id.clone());
        loaded += 1;
    }
    if not_on_tender > 0 {
        applied.not_loaded.push(HshNotLoaded::TenderLineNotFound {
            supplier: supplier.name.clone(),
            quote_count: not_on_tender,
        });
    }
    for (currency, quote_count) in missing_currencies {
        applied.not_loaded.push(HshNotLoaded::CurrencyMissing {
            currency,
            supplier: supplier.name.clone(),
            quote_count,
        });
    }
    if not_usable > 0 {
        applied.not_loaded.push(HshNotLoaded::FiguresNotUsable {
            supplier: supplier.name.clone(),
            quote_count: not_usable,
        });
    }
    if unlisted_manufacturers > 0 {
        applied
            .not_loaded
            .push(HshNotLoaded::ManufacturerNotListed {
                supplier: supplier.name.clone(),
                quote_count: unlisted_manufacturers,
            });
    }
    if loaded > 0 {
        applied.supplier_count += 1;
        applied.quote_count += loaded;
    }

    // The supplier's attachments, each as a document from the supplier marked as from HSH
    let attachments = submitted
        .attachments
        .iter()
        .filter(|attachment| quote_ids.contains(attachment.quote_id.as_str()))
        .filter(|attachment| !held_files.contains(&attachment.hsh_file_id));
    for attachment in attachments {
        let Some(file) = stored
            .iter()
            .find(|file| file.hsh_file_id == attachment.hsh_file_id)
        else {
            continue;
        };
        TenderDocumentRowRepository::new(connection).upsert_one(&TenderDocumentRow {
            id: file.document_id.clone(),
            tender_id: tender.id.clone(),
            tender_supplier_id: Some(tender_supplier.id.clone()),
            tender_quote_id: None,
            tender_contract_id: None,
            purpose: TenderDocumentPurpose::FromSupplier,
            hsh_file_id: Some(attachment.hsh_file_id.clone()),
        })?;
        SyncFileReferenceRowRepository::new(connection).upsert_one(&SyncFileReferenceRow {
            id: file.file_id.clone(),
            table_name: TENDER_DOCUMENT_TABLE_NAME.to_string(),
            record_id: file.document_id.clone(),
            file_name: attachment.file_name.clone(),
            mime_type: attachment.mime_type.clone(),
            total_bytes: file.total_bytes,
            uploaded_bytes: 0,
            created_datetime: Utc::now().naive_utc(),
            deleted_datetime: None,
            status: SyncFileStatus::New,
            direction: SyncFileDirection::Upload,
            user_id: Some(ctx.user_id.clone()),
            ..Default::default()
        })?;
        applied.document_count += 1;
    }
    for failed in submitted
        .failed_attachments
        .iter()
        .filter(|failed| quote_ids.contains(failed.quote_id.as_str()))
    {
        applied.not_loaded.push(HshNotLoaded::AttachmentNotLoaded {
            supplier: supplier.name.clone(),
            file_name: failed.file_name.clone(),
        });
    }

    supplier_rows.upsert_one(&response_details(
        tender_supplier,
        lines.quotes,
        &submitted.summaries,
        supplier,
        time_zone,
    ))?;
    Ok(())
}

/// The supplier's response details from HSH: the date sent, when HSH emailed its invitation, if
/// it has none; the date responded, when it last changed its submitted quote; and HSH's notes on
/// its quote as its comment, when it has none. A date that would break the response details'
/// rules is left as it is.
fn response_details(
    supplier: TenderSupplierRow,
    quotes: &[&HshQuote],
    summaries: &[HshQuoteSummary],
    name: &NameRow,
    time_zone: &FixedOffset,
) -> TenderSupplierRow {
    let day =
        |datetime: DateTime<Utc>| -> NaiveDate { datetime.with_timezone(time_zone).date_naive() };
    let mut row = supplier;
    if row.date_sent.is_none() {
        let sent = summaries
            .iter()
            .filter(|summary| Some(&summary.organisation_id) == name.hsh_id.as_ref())
            .filter_map(|summary| summary.email_sent_at.or(summary.invited_datetime))
            .min()
            .map(day);
        if let Some(sent) = sent.filter(|sent| date_sent_keeps_rules(&row, *sent)) {
            row.date_sent = Some(sent);
        }
    }
    if let Some(responded) = quotes.iter().map(|quote| quote.modified_datetime).max() {
        let responded = day(responded);
        if date_responded_keeps_rules(&row, responded) {
            row.date_responded = Some(responded);
        }
    }
    if row
        .supplier_comment
        .as_deref()
        .is_none_or(|comment| comment.trim().is_empty())
    {
        row.supplier_comment = quotes
            .iter()
            .filter_map(|quote| quote.supplier_notes.as_deref())
            .map(str::trim)
            .find(|notes| !notes.is_empty())
            .map(str::to_string)
            .or(row.supplier_comment);
    }
    row
}

/// Whether a quote line's figures can make a quote, as template load and changing a quote
/// require: packs and pack size more than 0, a price of 0 or more, each a finite number. Unlike a
/// template, a price of 0 loads: HSH allows it for donated stock.
fn figures_are_usable(line: &HshQuoteLine) -> bool {
    line.number_of_packs > 0
        && line.pack_size.is_finite()
        && line.pack_size > 0.0
        && line.price_per_pack.is_finite()
        && line.price_per_pack >= 0.0
}

/// One HSH quote line as a quote on the tender line it answers
fn quote_from_hsh(
    tender_supplier_id: &str,
    line: &HshQuoteLine,
    currency_id: &str,
    manufacturer: String,
) -> TenderQuoteRow {
    let lead_time = line.delivery_lead_time.trim();
    let method = line.method_of_delivery.trim();
    let delivery_method = delivery_method(method);
    // HSH holds both as free text: its words are kept where they don't read exactly
    let mut comment = Vec::new();
    if !lead_time.is_empty() && !reads_as_weeks(lead_time) {
        comment.push(lead_time.to_string());
    }
    if delivery_method.is_none() && !method.is_empty() {
        comment.push(method.to_string());
    }
    TenderQuoteRow {
        id: uuid(),
        tender_supplier_id: tender_supplier_id.to_string(),
        tender_line_id: line.tender_request_line_id.clone(),
        evaluation_outcome: TenderQuoteEvaluationOutcome::NotEvaluated,
        supplier_reference: line
            .supplier_item_id
            .as_deref()
            .map(str::trim)
            .filter(|reference| !reference.is_empty())
            .map(str::to_string),
        offered_number_of_packs: line.number_of_packs as f64,
        offered_pack_size: line.pack_size,
        price_per_pack: line.price_per_pack,
        currency_id: currency_id.to_string(),
        shelf_life: line.expiry_period.trim().to_string(),
        manufacturer,
        manufacturer_lead_time_weeks: 0,
        delivery_time_weeks: weeks(lead_time),
        delivery_method,
        lead_time_comment: (!comment.is_empty()).then(|| comment.join("; ")),
        supplier_comment: Some(line.supplier_notes.trim().to_string())
            .filter(|notes| !notes.is_empty()),
        hsh_quote_line_id: Some(line.id.clone()),
        ..Default::default()
    }
}

/// Whole weeks from HSH's free-text lead time: its first number, in figures or spelled out up
/// to twelve, read in the unit after it. Days, months and years are rounded up to whole weeks,
/// and a number with no unit is weeks. Anything with no number is 0. HSH's words are kept in the
/// lead-time comment unless they are just a number of weeks, so the evaluator sees what the
/// supplier wrote.
fn weeks(lead_time: &str) -> i32 {
    let words = lead_time_words(lead_time);
    let Some((index, number)) = words
        .iter()
        .enumerate()
        .find_map(|(index, word)| number_in(word).map(|number| (index, number)))
    else {
        return 0;
    };
    let days_per_unit = words[index + 1..]
        .iter()
        .find_map(|word| days_in_unit(word))
        .unwrap_or(7);
    // Free text: a typo can be a huge number, which mustn't overflow
    let weeks = (number.saturating_mul(days_per_unit)).saturating_add(6) / 7;
    i32::try_from(weeks).unwrap_or(i32::MAX)
}

/// The words of a lead time, figures apart from letters, so "6weeks" is "6" and "weeks"
fn lead_time_words(lead_time: &str) -> Vec<String> {
    let mut words: Vec<String> = Vec::new();
    let mut previous: Option<bool> = None;
    for character in lead_time.to_lowercase().chars() {
        if !character.is_alphanumeric() {
            previous = None;
            continue;
        }
        let is_digit = character.is_ascii_digit();
        match words.last_mut() {
            Some(word) if previous == Some(is_digit) => word.push(character),
            _ => words.push(character.to_string()),
        }
        previous = Some(is_digit);
    }
    words
}

fn number_in(word: &str) -> Option<i64> {
    if word.chars().all(|character| character.is_ascii_digit()) {
        // More digits than an i64 holds is a typo: read it as the largest
        return Some(word.parse().unwrap_or(i64::MAX));
    }
    const SPELLED: [&str; 12] = [
        "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven",
        "twelve",
    ];
    SPELLED
        .iter()
        .position(|spelled| *spelled == word)
        .map(|index| index as i64 + 1)
}

/// How many days a unit of time is, with a month as 52 weeks over 12
fn days_in_unit(word: &str) -> Option<i64> {
    match word {
        "d" | "day" | "days" => Some(1),
        "w" | "wk" | "wks" | "week" | "weeks" => Some(7),
        "m" | "mo" | "mos" | "month" | "months" => Some(52 * 7 / 12),
        "y" | "yr" | "yrs" | "year" | "years" => Some(52 * 7),
        _ => None,
    }
}

/// Whether HSH's lead time is exactly a number of weeks ("6", "6 weeks"), so whole weeks say
/// all of it
fn reads_as_weeks(lead_time: &str) -> bool {
    let text = lead_time.trim().to_lowercase();
    let unit = text.trim_start_matches(|c: char| c.is_ascii_digit()).trim();
    unit.len() < text.len() && matches!(unit, "" | "week" | "weeks" | "wk" | "wks")
}

/// Sea, air or road, when HSH's free-text method of delivery names exactly one of them. Whole
/// words only, so "overseas" isn't sea and "abroad" isn't road.
fn delivery_method(method: &str) -> Option<TenderDeliveryMethod> {
    let text = method.to_lowercase();
    let words: Vec<&str> = text
        .split(|c: char| !c.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .collect();
    let named: Vec<TenderDeliveryMethod> = [
        ("sea", TenderDeliveryMethod::Sea),
        ("seafreight", TenderDeliveryMethod::Sea),
        ("ocean", TenderDeliveryMethod::Sea),
        ("ship", TenderDeliveryMethod::Sea),
        ("air", TenderDeliveryMethod::Air),
        ("airfreight", TenderDeliveryMethod::Air),
        ("road", TenderDeliveryMethod::Road),
        ("truck", TenderDeliveryMethod::Road),
    ]
    .into_iter()
    .filter(|(word, _)| words.contains(word))
    .map(|(_, method)| method)
    .collect();
    match named.as_slice() {
        [first, rest @ ..] if rest.iter().all(|method| method == first) => Some(*first),
        _ => None,
    }
}

fn organisation_of(quote: &HshQuote) -> HshOrganisationRef {
    quote
        .organisation
        .clone()
        .unwrap_or_else(|| HshOrganisationRef {
            id: quote.organisation_id.clone(),
            code: String::new(),
            name: quote.organisation_id.clone(),
        })
}

impl From<RepositoryError> for DownloadHshQuotesError {
    fn from(error: RepositoryError) -> Self {
        DownloadHshQuotesError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for DownloadHshQuotesError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            TenderLookupError::DoesNotExist => DownloadHshQuotesError::TenderDoesNotExist,
            TenderLookupError::NotThisStore => DownloadHshQuotesError::NotThisStoreTender,
            TenderLookupError::DatabaseError(error) => DownloadHshQuotesError::DatabaseError(error),
        }
    }
}

impl From<CheckTenderOnHshError> for DownloadHshQuotesError {
    fn from(error: CheckTenderOnHshError) -> Self {
        match error {
            CheckTenderOnHshError::TenderDoesNotExist => DownloadHshQuotesError::TenderDoesNotExist,
            CheckTenderOnHshError::NotThisStoreTender => DownloadHshQuotesError::NotThisStoreTender,
            CheckTenderOnHshError::NotUploaded => DownloadHshQuotesError::NotUploaded,
            CheckTenderOnHshError::DatabaseError(error) => {
                DownloadHshQuotesError::DatabaseError(error)
            }
        }
    }
}

#[cfg(test)]
mod test {
    use repository::TenderDeliveryMethod;

    use super::{delivery_method, reads_as_weeks, weeks};

    #[test]
    fn hsh_lead_time_reads_as_whole_weeks() {
        assert_eq!(weeks("4"), 4);
        assert_eq!(weeks("6 weeks"), 6);
        assert_eq!(weeks("6weeks"), 6);
        assert_eq!(weeks("4-6 weeks"), 4);
        assert_eq!(weeks("10 days"), 2);
        assert_eq!(weeks("14 Days"), 2);
        // Months and years are rounded up to whole weeks, a month as 52 weeks over 12
        assert_eq!(weeks("3 months"), 13);
        assert_eq!(weeks("1 month"), 5);
        assert_eq!(weeks("1 year"), 52);
        assert_eq!(weeks("2 yrs"), 104);
        // Spelled-out numbers read too
        assert_eq!(weeks("Six weeks"), 6);
        assert_eq!(weeks("three months"), 13);
        assert_eq!(weeks("on request"), 0);
        assert_eq!(weeks(""), 0);
        // A typo with a huge number doesn't overflow
        assert_eq!(weeks("2147483647 days"), i32::MAX / 7 + 1);
        assert_eq!(weeks("99999999999999999999999 years"), i32::MAX);
        assert!(reads_as_weeks("6 weeks"));
        assert!(reads_as_weeks("4"));
        assert!(!reads_as_weeks("10 days"));
        assert!(!reads_as_weeks("4-6 weeks"));
        assert!(!reads_as_weeks("weeks"));
    }

    #[test]
    fn hsh_delivery_method_reads_one_named_method() {
        assert_eq!(
            delivery_method("Sea freight"),
            Some(TenderDeliveryMethod::Sea)
        );
        assert_eq!(delivery_method("AIR"), Some(TenderDeliveryMethod::Air));
        assert_eq!(
            delivery_method("Road / truck"),
            Some(TenderDeliveryMethod::Road)
        );
        assert_eq!(delivery_method("Sea or air"), None);
        assert_eq!(delivery_method("Courier"), None);
        // Whole words only: "overseas" isn't sea, "abroad" and "railroad" aren't road
        assert_eq!(delivery_method("Overseas courier"), None);
        assert_eq!(delivery_method("Shipped from abroad"), None);
        assert_eq!(delivery_method("Rail / railroad"), None);
        assert_eq!(
            delivery_method("Airfreight"),
            Some(TenderDeliveryMethod::Air)
        );
        assert_eq!(delivery_method(""), None);
    }
}
