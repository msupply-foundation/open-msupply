//! A tender on Health Supply Hub (spec/procurement/hsh/rules.md, "Uploading a tender",
//! "Checking HSH" and "Downloading quotes"): uploading a confirmed tender, checking where an
//! uploaded one has got to, and downloading the quotes suppliers submitted there.

use async_graphql::*;
use chrono::{DateTime, Utc};
use graphql_core::{
    ContextExt,
    simple_generic_errors::{RecordBelongsToAnotherStore, RecordNotFound},
    standard_graphql_error::{StandardGraphqlError, validate_auth},
};
use service::{
    auth::{Resource, ResourceAccessRequest},
    hsh::{
        CheckTenderOnHshError as ServiceCheckError, DownloadHshQuotesError as ServiceDownloadError,
        HshError, HshNotLoaded, HshTenderState, HshUploadStep as ServiceUploadStep,
        UploadTenderToHshError as ServiceUploadError, check_tender_on_hsh, download_hsh_quotes,
        types::{HshOrganisationRef, HshTenderRequestStatus},
        upload_tender_to_hsh,
    },
};

use crate::{errors::TenderIsFinalised, queries::parse_time_zone, types::TenderNode};

fn user_id(ctx: &Context<'_>, store_id: &str, resource: Resource) -> Result<String> {
    Ok(validate_auth(
        ctx,
        &ResourceAccessRequest {
            resource,
            store_id: Some(store_id.to_string()),
            require_central_standalone: false,
        },
    )?
    .user_id)
}

// ── Uploading ───────────────────────────────────────────────────────────────

#[derive(InputObject)]
pub struct UploadTenderToHshInput {
    pub id: String,
}

pub struct TenderNotAdvertisedThroughHsh;
#[Object]
impl TenderNotAdvertisedThroughHsh {
    pub async fn description(&self) -> &str {
        "The tender isn't advertised through Health Supply Hub"
    }
}

pub struct HshNotConnected;
#[Object]
impl HshNotConnected {
    pub async fn description(&self) -> &str {
        "The central server isn't connected to Health Supply Hub"
    }
}

pub struct UploadTenderNotConfirmed;
#[Object]
impl UploadTenderNotConfirmed {
    pub async fn description(&self) -> &str {
        "Only a confirmed tender can be uploaded to Health Supply Hub"
    }
}

pub struct TenderAlreadyUploadedToHsh;
#[Object]
impl TenderAlreadyUploadedToHsh {
    pub async fn description(&self) -> &str {
        "The tender is already on Health Supply Hub"
    }
}

pub struct TenderResponseDeadlinePassed;
#[Object]
impl TenderResponseDeadlinePassed {
    pub async fn description(&self) -> &str {
        "The response deadline has passed, and Health Supply Hub closes a tender at its deadline"
    }
}

/// A document for suppliers whose file isn't on this server
pub struct TenderDocumentFileMissing(pub String);
#[Object]
impl TenderDocumentFileMissing {
    pub async fn description(&self) -> &str {
        "A document for suppliers has no file on the server"
    }

    pub async fn file_name(&self) -> &str {
        &self.0
    }
}

/// Why a request to Health Supply Hub failed, for the front end to say in the user's language.
/// HSH's own words go with it, in `hshDescription`.
#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug)]
pub enum HshFailureKind {
    /// Nothing answered, or HSH answered with an error of its own, such as being down
    CannotReach,
    /// HSH refused the integration user's name or password
    InvalidCredentials,
    /// The integration user belongs to no organisation on HSH
    NoOrganisation,
    /// The saved user isn't one of HSH's integration users
    NotIntegrationUser,
    /// HSH refused the request
    Rejected,
    /// Something answered, but not as HSH's API does
    UnexpectedResponse,
}

impl From<&HshError> for HshFailureKind {
    fn from(error: &HshError) -> Self {
        match error {
            HshError::CannotReach(_) => HshFailureKind::CannotReach,
            HshError::InvalidCredentials(_) => HshFailureKind::InvalidCredentials,
            HshError::NoOrganisation => HshFailureKind::NoOrganisation,
            HshError::NotIntegrationUser => HshFailureKind::NotIntegrationUser,
            HshError::Rejected { .. } => HshFailureKind::Rejected,
            HshError::UnexpectedResponse(_) => HshFailureKind::UnexpectedResponse,
        }
    }
}

/// A step of sending a tender to Health Supply Hub, in the order they run: each starts only once
/// the one before it is on HSH
#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug)]
#[graphql(remote = "ServiceUploadStep")]
pub enum HshUploadStep {
    TenderRequest,
    Lines,
    DocumentsForSuppliers,
}

/// Health Supply Hub couldn't be reached, or refused part of the upload. What was sent stays on
/// HSH, and uploading again carries on from it. The step it stopped at, once sending had begun,
/// goes with it, and the document if it stopped sending one.
pub struct HshUploadFailed {
    pub error: HshError,
    pub step: Option<ServiceUploadStep>,
    pub document: Option<String>,
}
#[Object]
impl HshUploadFailed {
    pub async fn description(&self) -> &str {
        match self.error {
            HshError::CannotReach(_) => "Health Supply Hub can't be reached",
            HshError::InvalidCredentials(_) => {
                "Health Supply Hub refused the user name or password"
            }
            HshError::NoOrganisation => "The Health Supply Hub user belongs to no organisation",
            HshError::NotIntegrationUser => "The Health Supply Hub user isn't an integration user",
            HshError::Rejected { .. } => "Health Supply Hub refused the upload",
            HshError::UnexpectedResponse(_) => "Health Supply Hub sent an unexpected response",
        }
    }

    /// Why it failed
    pub async fn kind(&self) -> HshFailureKind {
        HshFailureKind::from(&self.error)
    }

    /// The step HSH refused, or couldn't be reached for: the steps before it are on HSH. Null
    /// when the upload stopped before sending began, such as while signing in.
    pub async fn failed_step(&self) -> Option<HshUploadStep> {
        self.step.map(HshUploadStep::from)
    }

    /// The file name of the document for suppliers HSH refused, or couldn't be reached for, when
    /// the upload stopped sending one. Null otherwise.
    pub async fn failed_document(&self) -> Option<&str> {
        self.document.as_deref()
    }

    /// What Health Supply Hub said, in its own words
    pub async fn hsh_description(&self) -> String {
        self.error.to_string()
    }
}

/// Every part reached Health Supply Hub, and the tender is uploaded, but HSH didn't publish it.
/// Uploading again, or opening the Source tab, publishes it.
pub struct HshPublishFailed(pub HshError);
#[Object]
impl HshPublishFailed {
    pub async fn description(&self) -> &str {
        match self.0 {
            HshError::CannotReach(_) => {
                "Uploaded, but Health Supply Hub couldn't be reached to publish it"
            }
            _ => "Uploaded, but Health Supply Hub didn't publish it",
        }
    }

    /// Why publishing failed
    pub async fn kind(&self) -> HshFailureKind {
        HshFailureKind::from(&self.0)
    }

    /// What Health Supply Hub said, in its own words
    pub async fn hsh_description(&self) -> String {
        self.0.to_string()
    }
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "&str"))]
pub enum UploadTenderToHshErrorInterface {
    RecordNotFound(RecordNotFound),
    RecordBelongsToAnotherStore(RecordBelongsToAnotherStore),
    TenderNotAdvertisedThroughHsh(TenderNotAdvertisedThroughHsh),
    HshNotConnected(HshNotConnected),
    UploadTenderNotConfirmed(UploadTenderNotConfirmed),
    TenderAlreadyUploadedToHsh(TenderAlreadyUploadedToHsh),
    TenderResponseDeadlinePassed(TenderResponseDeadlinePassed),
    TenderDocumentFileMissing(TenderDocumentFileMissing),
    HshUploadFailed(HshUploadFailed),
    HshPublishFailed(HshPublishFailed),
}

#[derive(SimpleObject)]
pub struct UploadTenderToHshError {
    pub error: UploadTenderToHshErrorInterface,
}

#[derive(Union)]
pub enum UploadTenderToHshResponse {
    Response(TenderNode),
    Error(UploadTenderToHshError),
}

pub async fn upload_tender(
    ctx: &Context<'_>,
    store_id: &str,
    input: UploadTenderToHshInput,
) -> Result<UploadTenderToHshResponse> {
    let user_id = user_id(ctx, store_id, Resource::MutateTender)?;
    let base_dir = ctx.get_settings().server.base_dir.clone();
    let result = upload_tender_to_hsh(
        ctx.service_provider(),
        store_id,
        &user_id,
        &input.id,
        &base_dir,
    )
    .await;
    use UploadTenderToHshErrorInterface as Interface;
    let error = match result {
        Ok(tender) => {
            return Ok(UploadTenderToHshResponse::Response(
                TenderNode::from_domain(tender, parse_time_zone(None)?),
            ));
        }
        Err(error) => error,
    };
    let error = match error {
        ServiceUploadError::TenderDoesNotExist => Interface::RecordNotFound(RecordNotFound),
        ServiceUploadError::NotThisStoreTender => {
            Interface::RecordBelongsToAnotherStore(RecordBelongsToAnotherStore)
        }
        ServiceUploadError::NotAdvertisedThroughHsh => {
            Interface::TenderNotAdvertisedThroughHsh(TenderNotAdvertisedThroughHsh)
        }
        ServiceUploadError::NotConnectedToHsh => Interface::HshNotConnected(HshNotConnected),
        ServiceUploadError::TenderNotConfirmed => {
            Interface::UploadTenderNotConfirmed(UploadTenderNotConfirmed)
        }
        ServiceUploadError::AlreadyUploaded => {
            Interface::TenderAlreadyUploadedToHsh(TenderAlreadyUploadedToHsh)
        }
        ServiceUploadError::ResponseDeadlinePassed => {
            Interface::TenderResponseDeadlinePassed(TenderResponseDeadlinePassed)
        }
        ServiceUploadError::DocumentFileMissing(name) => {
            Interface::TenderDocumentFileMissing(TenderDocumentFileMissing(name))
        }
        ServiceUploadError::SendFailed {
            step,
            document,
            error,
        } => Interface::HshUploadFailed(HshUploadFailed {
            error,
            step: Some(step),
            document,
        }),
        ServiceUploadError::Hsh(error) => Interface::HshUploadFailed(HshUploadFailed {
            error,
            step: None,
            document: None,
        }),
        ServiceUploadError::PublishFailed(error) => {
            Interface::HshPublishFailed(HshPublishFailed(error))
        }
        ServiceUploadError::DatabaseError(error) => {
            return Err(StandardGraphqlError::InternalError(format!("{error:#?}")).extend());
        }
    };
    Ok(UploadTenderToHshResponse::Error(UploadTenderToHshError {
        error,
    }))
}

// ── Checking ────────────────────────────────────────────────────────────────

#[derive(InputObject)]
pub struct CheckTenderOnHshInput {
    pub id: String,
}

/// Where the tender has got to on Health Supply Hub, or why that isn't known
#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug)]
pub enum TenderHshState {
    /// The central server isn't connected to HSH now, so HSH wasn't asked
    NotConnected,
    /// HSH couldn't be reached, or refused the check
    Unreachable,
    /// HSH has no tender request for the tender
    NotFound,
    Draft,
    Open,
    Closed,
    Withdrawn,
    Cancelled,
    /// A status HSH added after this was written
    Unknown,
}

#[derive(SimpleObject)]
pub struct HshOrganisationNode {
    pub id: String,
    pub code: String,
    pub name: String,
}

impl From<HshOrganisationRef> for HshOrganisationNode {
    fn from(HshOrganisationRef { id, code, name }: HshOrganisationRef) -> Self {
        HshOrganisationNode { id, code, name }
    }
}

/// What a check found. The dates are HSH's, blank when HSH wasn't read.
#[derive(SimpleObject)]
pub struct TenderHshCheckNode {
    /// The tender after the check, which moves it to Advertised once HSH has published it
    pub tender: TenderNode,
    pub state: TenderHshState,
    /// Why HSH couldn't be read, in HSH's words, when it couldn't
    pub failure_description: Option<String>,
    pub published_datetime: Option<DateTime<Utc>>,
    /// When HSH closes, or closed, quotes
    pub closing_datetime: Option<DateTime<Utc>>,
    /// False for a Governance tender until a governance user releases its quotes on HSH
    pub quotes_downloadable: bool,
    /// The suppliers on HSH linked to no supplier in mSupply
    pub unlinked_suppliers: Vec<HshOrganisationNode>,
}

pub struct TenderNotUploadedToHsh;
#[Object]
impl TenderNotUploadedToHsh {
    pub async fn description(&self) -> &str {
        "The tender hasn't been uploaded to Health Supply Hub"
    }
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "&str"))]
pub enum CheckTenderOnHshErrorInterface {
    RecordNotFound(RecordNotFound),
    RecordBelongsToAnotherStore(RecordBelongsToAnotherStore),
    TenderNotUploadedToHsh(TenderNotUploadedToHsh),
}

#[derive(SimpleObject)]
pub struct CheckTenderOnHshError {
    pub error: CheckTenderOnHshErrorInterface,
}

#[derive(Union)]
pub enum CheckTenderOnHshResponse {
    Response(TenderHshCheckNode),
    Error(CheckTenderOnHshError),
}

pub async fn check_tender(
    ctx: &Context<'_>,
    store_id: &str,
    input: CheckTenderOnHshInput,
    timezone_offset: Option<i32>,
) -> Result<CheckTenderOnHshResponse> {
    let user_id = user_id(ctx, store_id, Resource::QueryTender)?;
    let time_zone = parse_time_zone(timezone_offset)?;
    // Publishing on HSH and moving the tender on change it, so they need the "create and edit
    // tenders" ability, as uploading does; anyone else's check only reads
    let can_publish = validate_auth(
        ctx,
        &ResourceAccessRequest {
            resource: Resource::MutateTender,
            store_id: Some(store_id.to_string()),
            require_central_standalone: false,
        },
    )
    .is_ok();
    let result = check_tender_on_hsh(
        ctx.service_provider(),
        store_id,
        &user_id,
        &input.id,
        time_zone,
        can_publish,
    )
    .await;
    use CheckTenderOnHshErrorInterface as Interface;
    let check = match result {
        Ok(check) => check,
        Err(error) => {
            let error = match error {
                ServiceCheckError::TenderDoesNotExist => Interface::RecordNotFound(RecordNotFound),
                ServiceCheckError::NotThisStoreTender => {
                    Interface::RecordBelongsToAnotherStore(RecordBelongsToAnotherStore)
                }
                ServiceCheckError::NotUploaded => {
                    Interface::TenderNotUploadedToHsh(TenderNotUploadedToHsh)
                }
                ServiceCheckError::DatabaseError(error) => {
                    return Err(StandardGraphqlError::InternalError(format!("{error:#?}")).extend());
                }
            };
            return Ok(CheckTenderOnHshResponse::Error(CheckTenderOnHshError {
                error,
            }));
        }
    };

    let tender = TenderNode::from_domain(check.tender, time_zone);
    let mut node = TenderHshCheckNode {
        tender,
        state: TenderHshState::NotConnected,
        failure_description: None,
        published_datetime: None,
        closing_datetime: None,
        quotes_downloadable: false,
        unlinked_suppliers: Vec::new(),
    };
    match check.state {
        HshTenderState::NotConnected => {}
        HshTenderState::Failed(error) => {
            node.state = TenderHshState::Unreachable;
            node.failure_description = Some(error.to_string());
        }
        HshTenderState::NotFound => node.state = TenderHshState::NotFound,
        HshTenderState::Found(found) => {
            node.state = hsh_state(found.status);
            node.published_datetime = found.published_datetime;
            node.closing_datetime = Some(found.closing_datetime);
            node.quotes_downloadable = found.quotes_downloadable;
            node.unlinked_suppliers = found
                .unlinked_suppliers
                .into_iter()
                .map(HshOrganisationNode::from)
                .collect();
        }
    }
    Ok(CheckTenderOnHshResponse::Response(node))
}

// ── Downloading ─────────────────────────────────────────────────────────────

#[derive(InputObject)]
pub struct DownloadTenderQuotesFromHshInput {
    pub id: String,
}

/// Why a download left something out, or loaded it without a detail
#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug)]
pub enum HshNotLoadedReason {
    /// No supplier is linked to the HSH organisation; its quotes aren't loaded
    UnlinkedOrganisation,
    /// More than one supplier is linked to the HSH organisation, to merge in legacy mSupply;
    /// its quotes aren't loaded
    SeveralSuppliersLinked,
    /// The linked supplier isn't visible in the tender's store; its quotes aren't loaded
    SupplierNotVisible,
    /// Quote lines in a currency mSupply doesn't have aren't loaded
    CurrencyMissing,
    /// Quote lines naming a manufacturer HSH doesn't list load with no manufacturer
    ManufacturerNotListed,
    /// Quote lines whose packs or pack size aren't more than 0, or whose price is less than 0,
    /// aren't loaded
    FiguresNotUsable,
    /// Quote lines for a tender line the tender doesn't have aren't loaded
    TenderLineNotFound,
    /// An attachment HSH didn't give, or that couldn't be kept, isn't loaded; the supplier's
    /// quotes are
    AttachmentNotLoaded,
}

/// One thing a download couldn't load, with what names it. Only the fields its reason uses are
/// filled.
#[derive(SimpleObject)]
pub struct HshNotLoadedNode {
    pub reason: HshNotLoadedReason,
    /// The HSH organisation's name and code
    pub hsh_name: Option<String>,
    pub hsh_code: Option<String>,
    /// The supplier in mSupply
    pub supplier: Option<String>,
    /// The suppliers linked to one HSH organisation
    pub suppliers: Vec<String>,
    pub currency: Option<String>,
    /// How many quote lines it holds back, or loaded without a manufacturer
    pub quote_count: Option<u32>,
    /// The attachment's file name
    pub file_name: Option<String>,
}

impl From<HshNotLoaded> for HshNotLoadedNode {
    fn from(not_loaded: HshNotLoaded) -> Self {
        let mut node = HshNotLoadedNode {
            reason: HshNotLoadedReason::UnlinkedOrganisation,
            hsh_name: None,
            hsh_code: None,
            supplier: None,
            suppliers: Vec::new(),
            currency: None,
            quote_count: None,
            file_name: None,
        };
        match not_loaded {
            HshNotLoaded::UnlinkedOrganisation { hsh_name, hsh_code } => {
                node.hsh_name = Some(hsh_name);
                node.hsh_code = Some(hsh_code);
            }
            HshNotLoaded::SeveralSuppliersLinked {
                hsh_name,
                hsh_code,
                suppliers,
            } => {
                node.reason = HshNotLoadedReason::SeveralSuppliersLinked;
                node.hsh_name = Some(hsh_name);
                node.hsh_code = Some(hsh_code);
                node.suppliers = suppliers;
            }
            HshNotLoaded::SupplierNotVisible {
                hsh_name,
                hsh_code,
                supplier,
            } => {
                node.reason = HshNotLoadedReason::SupplierNotVisible;
                node.hsh_name = Some(hsh_name);
                node.hsh_code = Some(hsh_code);
                node.supplier = Some(supplier);
            }
            HshNotLoaded::CurrencyMissing {
                currency,
                supplier,
                quote_count,
            } => {
                node.reason = HshNotLoadedReason::CurrencyMissing;
                node.currency = Some(currency);
                node.supplier = Some(supplier);
                node.quote_count = Some(quote_count as u32);
            }
            HshNotLoaded::ManufacturerNotListed {
                supplier,
                quote_count,
            } => {
                node.reason = HshNotLoadedReason::ManufacturerNotListed;
                node.supplier = Some(supplier);
                node.quote_count = Some(quote_count as u32);
            }
            HshNotLoaded::FiguresNotUsable {
                supplier,
                quote_count,
            } => {
                node.reason = HshNotLoadedReason::FiguresNotUsable;
                node.supplier = Some(supplier);
                node.quote_count = Some(quote_count as u32);
            }
            HshNotLoaded::TenderLineNotFound {
                supplier,
                quote_count,
            } => {
                node.reason = HshNotLoadedReason::TenderLineNotFound;
                node.supplier = Some(supplier);
                node.quote_count = Some(quote_count as u32);
            }
            HshNotLoaded::AttachmentNotLoaded {
                supplier,
                file_name,
            } => {
                node.reason = HshNotLoadedReason::AttachmentNotLoaded;
                node.supplier = Some(supplier);
                node.file_name = Some(file_name);
            }
        }
        node
    }
}

/// What a download loaded, and what it couldn't
#[derive(SimpleObject)]
pub struct TenderHshDownloadNode {
    /// The tender after the download: the first that loads a quote moves it to Responses
    /// Received
    pub tender: TenderNode,
    /// How many suppliers submitted a quote on HSH
    pub submitted_supplier_count: u32,
    /// How many suppliers had quotes loaded by this download
    pub supplier_count: u32,
    /// How many quotes this download loaded
    pub quote_count: u32,
    /// How many of the suppliers' attachments this download added to their documents
    pub document_count: u32,
    /// The suppliers this download added to the tender, by name
    pub added_suppliers: Vec<String>,
    pub not_loaded: Vec<HshNotLoadedNode>,
}

pub struct HshTenderNotFound;
#[Object]
impl HshTenderNotFound {
    pub async fn description(&self) -> &str {
        "Health Supply Hub has no tender for this one"
    }
}

/// HSH hasn't closed the tender, so its quotes can't be read yet
pub struct HshQuotesNotClosed {
    pub state: TenderHshState,
    pub closing_datetime: DateTime<Utc>,
}
#[Object]
impl HshQuotesNotClosed {
    pub async fn description(&self) -> &str {
        "Health Supply Hub hasn't closed the tender, so its quotes can't be downloaded yet"
    }

    /// Where the tender is on HSH
    pub async fn state(&self) -> TenderHshState {
        self.state
    }

    /// When HSH closes quotes
    pub async fn closing_datetime(&self) -> DateTime<Utc> {
        self.closing_datetime
    }
}

pub struct DownloadTenderInPlanning;
#[Object]
impl DownloadTenderInPlanning {
    pub async fn description(&self) -> &str {
        "The tender is in Planning, so its quotes can't be downloaded from Health Supply Hub"
    }
}

pub struct HshQuotesNotReleased;
#[Object]
impl HshQuotesNotReleased {
    pub async fn description(&self) -> &str {
        "A governance user must release the quotes on Health Supply Hub"
    }
}

/// Health Supply Hub couldn't be reached, or refused a read. Nothing was loaded.
pub struct HshDownloadFailed(pub HshError);
#[Object]
impl HshDownloadFailed {
    pub async fn description(&self) -> &str {
        match self.0 {
            HshError::CannotReach(_) => "Health Supply Hub can't be reached",
            HshError::InvalidCredentials(_) => {
                "Health Supply Hub refused the user name or password"
            }
            HshError::NoOrganisation => "The Health Supply Hub user belongs to no organisation",
            HshError::NotIntegrationUser => "The Health Supply Hub user isn't an integration user",
            HshError::Rejected { .. } => "Health Supply Hub refused the download",
            HshError::UnexpectedResponse(_) => "Health Supply Hub sent an unexpected response",
        }
    }

    /// Why it failed
    pub async fn kind(&self) -> HshFailureKind {
        HshFailureKind::from(&self.0)
    }

    /// What Health Supply Hub said, in its own words
    pub async fn hsh_description(&self) -> String {
        self.0.to_string()
    }
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "&str"))]
pub enum DownloadTenderQuotesFromHshErrorInterface {
    RecordNotFound(RecordNotFound),
    RecordBelongsToAnotherStore(RecordBelongsToAnotherStore),
    TenderNotUploadedToHsh(TenderNotUploadedToHsh),
    HshNotConnected(HshNotConnected),
    TenderIsFinalised(TenderIsFinalised),
    DownloadTenderInPlanning(DownloadTenderInPlanning),
    HshTenderNotFound(HshTenderNotFound),
    HshQuotesNotClosed(HshQuotesNotClosed),
    HshQuotesNotReleased(HshQuotesNotReleased),
    HshDownloadFailed(HshDownloadFailed),
}

#[derive(SimpleObject)]
pub struct DownloadTenderQuotesFromHshError {
    pub error: DownloadTenderQuotesFromHshErrorInterface,
}

#[derive(Union)]
pub enum DownloadTenderQuotesFromHshResponse {
    Response(TenderHshDownloadNode),
    Error(DownloadTenderQuotesFromHshError),
}

fn hsh_state(status: HshTenderRequestStatus) -> TenderHshState {
    match status {
        HshTenderRequestStatus::Draft => TenderHshState::Draft,
        HshTenderRequestStatus::Open => TenderHshState::Open,
        HshTenderRequestStatus::Closed => TenderHshState::Closed,
        HshTenderRequestStatus::Withdrawn => TenderHshState::Withdrawn,
        HshTenderRequestStatus::Cancelled => TenderHshState::Cancelled,
        HshTenderRequestStatus::Unknown => TenderHshState::Unknown,
    }
}

pub async fn download_quotes(
    ctx: &Context<'_>,
    store_id: &str,
    input: DownloadTenderQuotesFromHshInput,
    timezone_offset: Option<i32>,
) -> Result<DownloadTenderQuotesFromHshResponse> {
    // Downloading writes quotes, and shows them
    let user_id = user_id(ctx, store_id, Resource::MutateTender)?;
    self::user_id(ctx, store_id, Resource::QueryTenderQuote)?;
    let time_zone = parse_time_zone(timezone_offset)?;
    let base_dir = ctx.get_settings().server.base_dir.clone();
    let result = download_hsh_quotes(
        ctx.service_provider(),
        store_id,
        &user_id,
        &input.id,
        &base_dir,
        time_zone,
    )
    .await;
    use DownloadTenderQuotesFromHshErrorInterface as Interface;
    let error = match result {
        Ok(download) => {
            return Ok(DownloadTenderQuotesFromHshResponse::Response(
                TenderHshDownloadNode {
                    tender: TenderNode::from_domain(download.tender, time_zone),
                    submitted_supplier_count: download.submitted_supplier_count as u32,
                    supplier_count: download.supplier_count as u32,
                    quote_count: download.quote_count as u32,
                    document_count: download.document_count as u32,
                    added_suppliers: download.added_suppliers,
                    not_loaded: download
                        .not_loaded
                        .into_iter()
                        .map(HshNotLoadedNode::from)
                        .collect(),
                },
            ));
        }
        Err(error) => error,
    };
    let error = match error {
        ServiceDownloadError::TenderDoesNotExist => Interface::RecordNotFound(RecordNotFound),
        ServiceDownloadError::NotThisStoreTender => {
            Interface::RecordBelongsToAnotherStore(RecordBelongsToAnotherStore)
        }
        ServiceDownloadError::NotUploaded => {
            Interface::TenderNotUploadedToHsh(TenderNotUploadedToHsh)
        }
        ServiceDownloadError::NotConnectedToHsh => Interface::HshNotConnected(HshNotConnected),
        ServiceDownloadError::TenderIsFinalised => Interface::TenderIsFinalised(TenderIsFinalised),
        ServiceDownloadError::TenderInPlanning => {
            Interface::DownloadTenderInPlanning(DownloadTenderInPlanning)
        }
        ServiceDownloadError::NotFoundOnHsh => Interface::HshTenderNotFound(HshTenderNotFound),
        ServiceDownloadError::NotClosedOnHsh {
            status,
            closing_datetime,
        } => Interface::HshQuotesNotClosed(HshQuotesNotClosed {
            state: hsh_state(status),
            closing_datetime,
        }),
        ServiceDownloadError::QuotesNotReleased => {
            Interface::HshQuotesNotReleased(HshQuotesNotReleased)
        }
        ServiceDownloadError::Hsh(error) => Interface::HshDownloadFailed(HshDownloadFailed(error)),
        ServiceDownloadError::FileNotStored(reason) => {
            return Err(StandardGraphqlError::InternalError(format!(
                "The server's folder for attachments couldn't be used: {reason}"
            ))
            .extend());
        }
        ServiceDownloadError::DatabaseError(error) => {
            return Err(StandardGraphqlError::InternalError(format!("{error:#?}")).extend());
        }
    };
    Ok(DownloadTenderQuotesFromHshResponse::Error(
        DownloadTenderQuotesFromHshError { error },
    ))
}

#[derive(Default, Clone)]
pub struct TenderHshMutations;

#[Object]
impl TenderHshMutations {
    /// Uploads a confirmed tender to Health Supply Hub and publishes it there, so it becomes
    /// Advertised. An upload that stopped part way carries on: what HSH already has is left as it
    /// is, and one whose publishing stopped is published.
    pub async fn upload_tender_to_hsh(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UploadTenderToHshInput,
    ) -> Result<UploadTenderToHshResponse> {
        upload_tender(ctx, &store_id, input).await
    }

    /// Reads where an uploaded tender has got to on Health Supply Hub. Needs only the "view
    /// tenders" ability. With the "create and edit tenders" ability it also publishes the tender
    /// if its upload stopped before publishing, moves it to Advertised once HSH has published it,
    /// and fills each invited supplier's date sent from HSH; anyone else's check only reads.
    pub async fn check_tender_on_hsh(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: CheckTenderOnHshInput,
        #[graphql(desc = "Timezone offset, in hours, a supplier's date sent is counted in")]
        timezone_offset: Option<i32>,
    ) -> Result<CheckTenderOnHshResponse> {
        check_tender(ctx, &store_id, input, timezone_offset).await
    }

    /// Downloads the quotes suppliers submitted on Health Supply Hub into the tender, once HSH
    /// has closed it. Loads only what the tender doesn't have yet, adds each linked supplier that
    /// isn't invited, and lists what it couldn't load. The first download that loads a quote
    /// moves the tender to Responses Received.
    pub async fn download_tender_quotes_from_hsh(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: DownloadTenderQuotesFromHshInput,
        #[graphql(desc = "Timezone offset, in hours, a supplier's dates are counted in")]
        timezone_offset: Option<i32>,
    ) -> Result<DownloadTenderQuotesFromHshResponse> {
        download_quotes(ctx, &store_id, input, timezone_offset).await
    }
}

#[cfg(test)]
mod failure_kind_tests {
    use super::*;

    /// Each HSH failure has its own kind, so the front end can say each in the user's language
    #[test]
    fn hsh_failure_kind_names_each_hsh_error() {
        let cases = [
            (
                HshError::CannotReach("connection refused".into()),
                HshFailureKind::CannotReach,
            ),
            (
                HshError::InvalidCredentials("bad password".into()),
                HshFailureKind::InvalidCredentials,
            ),
            (HshError::NoOrganisation, HshFailureKind::NoOrganisation),
            (
                HshError::Rejected {
                    message: "Bad user input".into(),
                    details: Some("NotAuthorised".into()),
                },
                HshFailureKind::Rejected,
            ),
            (
                HshError::UnexpectedResponse("<html>".into()),
                HshFailureKind::UnexpectedResponse,
            ),
        ];
        for (error, kind) in cases {
            assert_eq!(HshFailureKind::from(&error), kind, "{error:?}");
        }
    }
}
