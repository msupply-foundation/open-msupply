//! A tender on Health Supply Hub (spec/procurement/hsh/rules.md, "Uploading a tender" and
//! "Checking HSH"): uploading a confirmed tender, and checking where an uploaded one has got to.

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
        CheckTenderOnHshError as ServiceCheckError, HshError, HshTenderState,
        UploadTenderToHshError as ServiceUploadError, check_tender_on_hsh,
        types::{HshOrganisationRef, HshTenderRequestStatus},
        upload_tender_to_hsh,
    },
};

use crate::{queries::parse_time_zone, types::TenderNode};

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
            HshError::Rejected { .. } => HshFailureKind::Rejected,
            HshError::UnexpectedResponse(_) => HshFailureKind::UnexpectedResponse,
        }
    }
}

/// Health Supply Hub couldn't be reached, or refused part of the upload. What was sent stays on
/// HSH, and uploading again carries on from it.
pub struct HshUploadFailed(pub HshError);
#[Object]
impl HshUploadFailed {
    pub async fn description(&self) -> &str {
        match self.0 {
            HshError::CannotReach(_) => "Health Supply Hub can't be reached",
            HshError::InvalidCredentials(_) => {
                "Health Supply Hub refused the user name or password"
            }
            HshError::NoOrganisation => "The Health Supply Hub user belongs to no organisation",
            HshError::Rejected { .. } => "Health Supply Hub refused the upload",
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
        ServiceUploadError::Hsh(error) => Interface::HshUploadFailed(HshUploadFailed(error)),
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
            node.state = match found.status {
                HshTenderRequestStatus::Draft => TenderHshState::Draft,
                HshTenderRequestStatus::Open => TenderHshState::Open,
                HshTenderRequestStatus::Closed => TenderHshState::Closed,
                HshTenderRequestStatus::Withdrawn => TenderHshState::Withdrawn,
                HshTenderRequestStatus::Cancelled => TenderHshState::Cancelled,
                HshTenderRequestStatus::Unknown => TenderHshState::Unknown,
            };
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
