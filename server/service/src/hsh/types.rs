//! What HSH's API sends and receives, named as HSH names it. Fields follow HSH's own schema
//! (the `health-supply-hub` repo, `backend/graphql`), not 4D's copies of its queries.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

/// One page of a list, as HSH returns every list
#[derive(Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HshConnector<T> {
    pub total_count: u32,
    pub nodes: Vec<T>,
}

#[derive(Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HshOrganisationRef {
    pub id: String,
    pub code: String,
    pub name: String,
}

/// The HSH user open mSupply signs in as, and the organisation it acts for
#[derive(Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HshUser {
    pub id: String,
    pub username: String,
    pub display_name: String,
    pub organisation: Option<HshOrganisationRef>,
    /// HSH's permissions, such as `ORGANISATION_INTEGRATION`. Kept as text, so a permission HSH
    /// adds later still reads.
    #[serde(default)]
    pub permissions: Vec<String>,
}

/// HSH's permission for an organisation's integration user: the account another system signs in
/// as, rather than a person's
pub const HSH_INTEGRATION_PERMISSION: &str = "ORGANISATION_INTEGRATION";

impl HshUser {
    pub fn is_integration_user(&self) -> bool {
        self.permissions
            .iter()
            .any(|permission| permission == HSH_INTEGRATION_PERMISSION)
    }
}

/// Who HSH says the user is, when the connection is tested
#[derive(Debug, Clone, PartialEq)]
pub struct HshConnectionTest {
    pub username: String,
    pub display_name: String,
    pub organisation: HshOrganisationRef,
}

#[derive(Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HshOrganisation {
    pub id: String,
    pub code: String,
    pub name: String,
    pub is_supplier: bool,
    pub is_manufacturer: bool,
    pub is_customer: bool,
    pub contact_name: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub website: Option<String>,
    pub country: Option<String>,
    pub postal_address: Option<String>,
    pub operating_address: Option<String>,
}

#[derive(Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HshTenderOrganisations {
    /// The suppliers invited to the tender request
    pub suppliers: HshConnector<HshOrganisation>,
    /// The manufacturers named on its quotes
    pub manufacturers: HshConnector<HshOrganisation>,
}

#[derive(Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum HshTenderRequestStatus {
    Draft,
    Open,
    Closed,
    Cancelled,
    Withdrawn,
    #[serde(other)]
    Unknown,
}

#[derive(Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum HshWorkflowType {
    Standard,
    Governance,
    /// A workflow type HSH added after this was written, so reading a tender request still
    /// works
    #[serde(other)]
    Unknown,
}

/// A status to set on a tender request. Separate from `HshTenderRequestStatus`, which can be
/// `Unknown`, so only a status HSH knows can be sent.
#[derive(Serialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum HshTenderRequestStatusInput {
    Draft,
    Open,
    Closed,
    Cancelled,
    Withdrawn,
}

/// A workflow type to set on a tender request. Separate from `HshWorkflowType`, which can be
/// `Unknown`, so only a type HSH knows can be sent.
#[derive(Serialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum HshWorkflowTypeInput {
    Standard,
    Governance,
}

#[derive(Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HshTenderRequest {
    pub id: String,
    pub description: String,
    pub status: HshTenderRequestStatus,
    pub created_datetime: DateTime<Utc>,
    pub modified_datetime: DateTime<Utc>,
    pub published_datetime: Option<DateTime<Utc>>,
    pub closing_datetime: DateTime<Utc>,
    pub organisation_id: String,
    pub line_count: u32,
    pub incoterm: Option<String>,
    pub workflow_type: HshWorkflowType,
    /// False for a governance tender until a governance user unlocks its quotes
    pub quotes_downloadable: bool,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HshInsertTenderRequest {
    /// The tender's own id, so HSH's records point back to it
    pub id: String,
    pub organisation_id: String,
    pub description: String,
    pub closing_datetime: DateTime<Utc>,
    pub incoterm: Option<String>,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HshInsertTenderRequestLine {
    /// The tender line's own id. HSH's quote lines refer back to it.
    pub id: String,
    pub tender_request_id: String,
    pub item_id: String,
    pub item_name: String,
    pub item_code: String,
    pub universal_code: Option<String>,
    pub units: String,
    pub unit_quantity: f64,
    pub number_of_packs: f64,
    pub preferred_pack_size: f64,
    pub conditions: String,
    pub comments: String,
    pub msupply_line_number: i32,
    pub product_specifications: Option<String>,
}

#[derive(Serialize, Debug, Clone, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct HshUpdateTenderRequest {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<HshTenderRequestStatusInput>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub closing_datetime: Option<DateTime<Utc>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub workflow_type: Option<HshWorkflowTypeInput>,
}

#[derive(Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum HshQuoteStatus {
    Draft,
    Confirmed,
    Withdrawn,
    #[serde(other)]
    Unknown,
}

#[derive(Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HshQuote {
    pub id: String,
    pub tender_request_id: String,
    pub organisation_id: String,
    pub organisation: Option<HshOrganisationRef>,
    pub status: HshQuoteStatus,
    pub line_count: u32,
    pub currency: String,
    pub freight_type: String,
    pub supplier_notes: Option<String>,
    pub created_datetime: DateTime<Utc>,
    pub modified_datetime: DateTime<Utc>,
    pub finalised_datetime: Option<DateTime<Utc>>,
}

#[derive(Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HshQuoteLine {
    pub id: String,
    pub quote_id: String,
    /// The tender line it quotes for
    pub tender_request_line_id: String,
    pub item_code: String,
    pub supplier_item_id: Option<String>,
    pub manufacturer_id: String,
    pub pack_size: f64,
    pub number_of_packs: i64,
    pub price_per_pack: f64,
    pub currency: String,
    pub expiry_period: String,
    pub delivery_lead_time: String,
    pub method_of_delivery: String,
    pub supplier_notes: String,
    pub created_datetime: DateTime<Utc>,
    pub modified_datetime: DateTime<Utc>,
}

/// Where an invited supplier has got to: invited, a quote started, submitted or withdrawn
#[derive(Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum HshQuoteSummaryStatus {
    Invited,
    Draft,
    Confirmed,
    Withdrawn,
    #[serde(other)]
    Unknown,
}

/// One invited supplier's progress on a tender request
#[derive(Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HshQuoteSummary {
    pub id: String,
    pub organisation_id: String,
    pub organisation: Option<HshOrganisationRef>,
    pub status: HshQuoteSummaryStatus,
    pub line_count: u32,
    pub modified_datetime: Option<DateTime<Utc>>,
    pub invited_datetime: Option<DateTime<Utc>>,
    pub email_sent_at: Option<DateTime<Utc>>,
}

/// A document for suppliers on a tender request
#[derive(Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HshTenderRequestUpload {
    pub id: String,
    pub file_name: String,
    pub description: String,
}

/// What HSH's file route answers for each file it saved
#[derive(Deserialize, Debug, Clone, PartialEq)]
pub(crate) struct HshUploadedFile {
    pub id: String,
    pub name: String,
    pub filename: String,
}

/// A file to send to HSH
#[derive(Clone, PartialEq)]
pub struct HshFile {
    pub file_name: String,
    pub description: String,
    pub mime_type: Option<String>,
    /// Read from disk once; each send shares them rather than copying
    pub bytes: bytes::Bytes,
}

/// Hand-written so a file's contents never reach a log through `{:?}`
impl std::fmt::Debug for HshFile {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("HshFile")
            .field("file_name", &self.file_name)
            .field("description", &self.description)
            .field("mime_type", &self.mime_type)
            .field("bytes", &self.bytes.len())
            .finish()
    }
}

/// A supplier's attachment to its submitted quote. HSH keeps the file under the same id.
#[derive(Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HshQuoteUpload {
    pub id: String,
    pub quote_id: String,
    pub file_name: String,
    pub content_type: Option<String>,
    pub description: Option<String>,
}
