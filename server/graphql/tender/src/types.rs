use async_graphql::{dataloader::DataLoader, *};
use chrono::{DateTime, FixedOffset, NaiveDate, NaiveDateTime, Utc};
use graphql_core::{
    ContextExt,
    loader::{
        AllowedCustomFieldKeysByScopeLoader, ItemLoader, TenderEverConfirmedLoader, UserLoader,
    },
    standard_graphql_error::{StandardGraphqlError, validate_auth},
};
use graphql_types::types::{ItemNode, UserNode, filter_custom_fields};
use repository::{TenderDocumentRow, TenderDocumentVersionRow, TenderRow};

use crate::hsh::tender::HshNotLoadedNode;
use service::{
    ListResult,
    auth::{Resource, ResourceAccessRequest},
    hsh::hsh_download_not_loaded,
    tender::{
        TENDER_CUSTOM_FIELD_SCOPE, TenderEstimatedCosts, TenderLineEstimatedCost,
        finalise_reasons_for_status, tender_attention, tender_confirm_gaps, today_in_time_zone,
    },
    tender_document::{
        TenderDocumentOwnerKind, TenderDocumentWithVersions, TenderDocumentsFilter,
        purpose_owner_kind,
    },
};

#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug)]
#[graphql(remote = "repository::TenderStatus")]
pub enum TenderNodeStatus {
    Planning,
    Confirmed,
    Advertised,
    ResponsesReceived,
    Evaluation,
    NegotiationAndAward,
    Finalised,
}

#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug)]
#[graphql(remote = "repository::TenderSourcingType")]
pub enum TenderSourcingType {
    Competitive,
    DirectContracting,
}

#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug)]
#[graphql(remote = "repository::TenderAdvertisingRoute")]
pub enum TenderAdvertisingRoute {
    Hsh,
    Other,
}

pub use graphql_types::types::TenderMethod;

#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug)]
#[graphql(remote = "repository::TenderTerm")]
pub enum TenderTerm {
    OneOff,
    ContractPeriod,
    ContractEndDate,
    NoTerm,
}

#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug)]
#[graphql(remote = "repository::TenderWorkflow")]
pub enum TenderWorkflow {
    Standard,
    Governance,
}

/// The Incoterms 2020 codes
#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug)]
#[graphql(remote = "repository::Incoterm")]
pub enum Incoterm {
    Exw,
    Fca,
    Cpt,
    Cip,
    Dap,
    Dpu,
    Ddp,
    Fas,
    Fob,
    Cfr,
    Cif,
}

#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug)]
#[graphql(remote = "repository::TenderFinaliseReason")]
pub enum TenderFinaliseReason {
    DidNotProgress,
    Withdrawn,
    NoQuotesReceived,
    NoAcceptableQuotesReceived,
    NoFurtherOrdersToBeMade,
    SupplyTermEnded,
    /// Explained in the finalise comment
    Other,
}

/// What a document is for. INTERNAL, FOR_SUPPLIERS and APPROVAL belong to the tender itself,
/// FROM_SUPPLIER and RETURNED_QUOTE_TEMPLATE to an invited supplier, ITEM_SPECIFIC to a quote,
/// and NEGOTIATION, SIGNED_AGREEMENT and CONTRACT_REVIEW to a contract record
#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug)]
#[graphql(remote = "repository::TenderDocumentPurpose")]
pub enum TenderDocumentPurpose {
    Internal,
    ForSuppliers,
    Approval,
    FromSupplier,
    ReturnedQuoteTemplate,
    ItemSpecific,
    Negotiation,
    SignedAgreement,
    ContractReview,
}

#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug)]
#[graphql(remote = "service::tender::TenderAttention")]
pub enum TenderAttention {
    /// From 6 months before the supply term ends up to and including the day it ends
    ApproachingExpiry,
    /// From the day after the supply term ends
    DueForFinalising,
}

/// Something the tender is missing before it can be confirmed: the plan's, in the order its
/// fields are shown, then the Items tab's, then the Source tab's
#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug)]
#[graphql(remote = "service::tender::TenderConfirmGap")]
pub enum TenderConfirmGap {
    Description,
    Method,
    Incoterm,
    AdvertisementDate,
    ResponseDeadline,
    Term,
    ContractPeriodLength,
    ContractEndDate,
    ResponseDeadlineBeforeAdvertisement,
    NoLines,
    IncompleteLines,
    NoInvitedSupplier,
    NoAdvertisingRoute,
}

/// A plan detail, named by an error when a change to it is rejected
#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug)]
#[graphql(remote = "service::tender::TenderDetailField")]
pub enum TenderDetailField {
    SourcingType,
    Reference,
    Description,
    Method,
    Incoterm,
    Workflow,
    CustomFields,
    PlannedAdvertisementDatetime,
    ResponseDeadlineDatetime,
    Term,
    ContractPeriod,
    ContractEndDate,
    Notes,
}

#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug)]
#[graphql(remote = "service::tender::TenderEstimatedCostBasis")]
pub enum TenderEstimatedCostBasis {
    LastPurchase,
    AveragePrice,
    /// The estimated price per unit entered on each line
    EstimatedPrice,
}

/// Every tender is for supplies; equipment comes in a later release
#[derive(Enum, Copy, Clone, PartialEq, Eq, Debug)]
pub enum TenderType {
    Supplies,
}

#[derive(PartialEq, Debug)]
pub struct TenderNode {
    pub tender: TenderRow,
    /// The time zone `attention` counts today in.
    pub time_zone: FixedOffset,
}

#[derive(SimpleObject)]
pub struct TenderConnector {
    pub total_count: u32,
    pub nodes: Vec<TenderNode>,
}

fn utc(datetime: NaiveDateTime) -> DateTime<Utc> {
    DateTime::<Utc>::from_naive_utc_and_offset(datetime, Utc)
}

async fn load_user(ctx: &Context<'_>, user_id: Option<&String>) -> Result<Option<UserNode>> {
    let Some(user_id) = user_id else {
        return Ok(None);
    };
    let loader = ctx.get_loader::<DataLoader<UserLoader>>();
    Ok(loader
        .load_one(user_id.clone())
        .await?
        .map(UserNode::from_domain))
}

#[Object]
impl TenderNode {
    pub async fn id(&self) -> &str {
        &self.row().id
    }

    pub async fn store_id(&self) -> &str {
        &self.row().store_id
    }

    /// Unique within the store, given when the tender is created
    pub async fn number(&self) -> i64 {
        self.row().tender_number
    }

    pub async fn status(&self) -> TenderNodeStatus {
        self.row().status.into()
    }

    pub async fn r#type(&self) -> TenderType {
        TenderType::Supplies
    }

    pub async fn sourcing_type(&self) -> TenderSourcingType {
        self.row().sourcing_type.into()
    }

    /// How the tender reaches suppliers: blank until it is chosen, which only a competitive
    /// tender on a central server connected to HSH starts without
    pub async fn advertising_route(&self) -> Option<TenderAdvertisingRoute> {
        self.row().advertising_route.map(Into::into)
    }

    pub async fn description(&self) -> &Option<String> {
        &self.row().description
    }

    /// Empty for direct contracting, and for a competitive tender until a method is chosen
    pub async fn method(&self) -> Option<TenderMethod> {
        self.row().method.map(TenderMethod::from)
    }

    pub async fn term(&self) -> Option<TenderTerm> {
        self.row().term.map(TenderTerm::from)
    }

    pub async fn contract_period_years(&self) -> Option<i32> {
        self.row().contract_period_years
    }

    pub async fn contract_period_months(&self) -> Option<i32> {
        self.row().contract_period_months
    }

    pub async fn contract_period_days(&self) -> Option<i32> {
        self.row().contract_period_days
    }

    pub async fn contract_end_date(&self) -> Option<NaiveDate> {
        self.row().contract_end_date
    }

    pub async fn incoterm(&self) -> Option<Incoterm> {
        self.row().incoterm.map(Incoterm::from)
    }

    pub async fn notes(&self) -> &Option<String> {
        &self.row().notes
    }

    /// Our reference
    pub async fn reference(&self) -> &Option<String> {
        &self.row().reference
    }

    pub async fn response_deadline_datetime(&self) -> Option<DateTime<Utc>> {
        self.row().response_deadline_datetime.map(utc)
    }

    /// When the tender is meant to reach suppliers
    pub async fn planned_advertisement_datetime(&self) -> Option<DateTime<Utc>> {
        self.row().planned_advertisement_datetime.map(utc)
    }

    pub async fn workflow(&self) -> TenderWorkflow {
        self.row().workflow.into()
    }

    /// Filtered to the keys visible on the tender scope, the category among them
    pub async fn custom_fields(&self, ctx: &Context<'_>) -> Result<Option<serde_json::Value>> {
        let Some(raw) = self.row().custom_fields.clone() else {
            return Ok(None);
        };
        let loader = ctx.get_loader::<DataLoader<AllowedCustomFieldKeysByScopeLoader>>();
        let allowed_keys = loader
            .load_one(TENDER_CUSTOM_FIELD_SCOPE.to_string())
            .await?
            .unwrap_or_default();
        Ok(Some(filter_custom_fields(raw, &allowed_keys)))
    }

    pub async fn created_datetime(&self) -> DateTime<Utc> {
        utc(self.row().created_datetime)
    }

    pub async fn created_by(&self, ctx: &Context<'_>) -> Result<Option<UserNode>> {
        load_user(ctx, Some(&self.row().created_by)).await
    }

    /// Cleared when the tender is returned to Planning
    pub async fn confirmed_datetime(&self) -> Option<DateTime<Utc>> {
        self.row().confirmed_datetime.map(utc)
    }

    pub async fn confirmed_by(&self, ctx: &Context<'_>) -> Result<Option<UserNode>> {
        load_user(ctx, self.row().confirmed_by.as_ref()).await
    }

    pub async fn finalise_reason(&self) -> Option<TenderFinaliseReason> {
        self.row().finalise_reason.map(TenderFinaliseReason::from)
    }

    /// The explanation given with the finalise reason
    pub async fn finalise_comment(&self) -> &Option<String> {
        &self.row().finalise_comment
    }

    /// When the tender reached Advertised
    pub async fn advertised_datetime(&self) -> Option<DateTime<Utc>> {
        self.row().advertised_datetime.map(utc)
    }

    pub async fn responses_received_datetime(&self) -> Option<DateTime<Utc>> {
        self.row().responses_received_datetime.map(utc)
    }

    pub async fn evaluation_datetime(&self) -> Option<DateTime<Utc>> {
        self.row().evaluation_datetime.map(utc)
    }

    pub async fn negotiation_and_award_datetime(&self) -> Option<DateTime<Utc>> {
        self.row().negotiation_and_award_datetime.map(utc)
    }

    pub async fn finalised_datetime(&self) -> Option<DateTime<Utc>> {
        self.row().finalised_datetime.map(utc)
    }

    /// When the tender's exchange rates were last confirmed; empty until they are
    pub async fn exchange_rates_confirmed_datetime(&self) -> Option<DateTime<Utc>> {
        self.row().exchange_rates_confirmed_datetime.map(utc)
    }

    /// When the tender's upload to Health Supply Hub completed; blank until it has
    pub async fn hsh_uploaded_datetime(&self) -> Option<DateTime<Utc>> {
        self.row().hsh_uploaded_datetime.map(utc)
    }

    /// When the tender's upload to Health Supply Hub started; blank until it has. From then on
    /// part of it may be on HSH, so the tender is held as it is
    pub async fn hsh_upload_started_datetime(&self) -> Option<DateTime<Utc>> {
        self.row().hsh_upload_started_datetime.map(utc)
    }

    /// What the latest download from Health Supply Hub couldn't load, or loaded without a
    /// detail. Each download replaces it, so it lists what is still missing until a later
    /// download loads it; empty before the first download
    pub async fn hsh_download_not_loaded(&self) -> Vec<HshNotLoadedNode> {
        hsh_download_not_loaded(self.row())
            .into_iter()
            .map(HshNotLoadedNode::from)
            .collect()
    }

    pub async fn hsh_uploaded_by(&self, ctx: &Context<'_>) -> Result<Option<UserNode>> {
        load_user(ctx, self.row().hsh_uploaded_by.as_ref()).await
    }

    /// The tender's page on Health Supply Hub, once it is uploaded and while the server has an
    /// HSH address
    pub async fn hsh_url(&self, ctx: &Context<'_>) -> Result<Option<String>> {
        if self.row().hsh_uploaded_datetime.is_none() {
            return Ok(None);
        }
        let service_context = ctx.service_provider().basic_context()?;
        Ok(service::hsh::get_hsh_settings(&service_context.connection)?
            .filter(|settings| !settings.url.trim().is_empty())
            .map(|settings| settings.tender_request_page_url(&self.row().id)))
    }

    /// Whether the tender needs attention today, in the time zone the query asked for
    pub async fn attention(&self) -> Option<TenderAttention> {
        tender_attention(
            self.row(),
            today_in_time_zone(&self.time_zone),
            &self.time_zone,
        )
        .map(TenderAttention::from)
    }

    /// What the tender is missing before it can be confirmed
    pub async fn confirm_gaps(&self, ctx: &Context<'_>) -> Result<Vec<TenderConfirmGap>> {
        let connection = ctx.get_connection_manager().connection()?;
        Ok(tender_confirm_gaps(&connection, self.row())?
            .into_iter()
            .map(TenderConfirmGap::from)
            .collect())
    }

    /// Whether the tender has ever been confirmed, even if returned to Planning since. Such a
    /// tender can't be deleted
    pub async fn ever_confirmed(&self, ctx: &Context<'_>) -> Result<bool> {
        let loader = ctx.get_loader::<DataLoader<TenderEverConfirmedLoader>>();
        Ok(loader
            .load_one(self.row().id.clone())
            .await?
            .unwrap_or(false))
    }

    /// The reasons the tender can be finalised with at its status; none once finalised
    pub async fn finalise_reasons(&self) -> Vec<TenderFinaliseReason> {
        finalise_reasons_for_status(self.row().status)
            .into_iter()
            .map(TenderFinaliseReason::from)
            .collect()
    }

    /// Each status the tender has reached, in lifecycle order, with when it was reached
    pub async fn status_history(&self) -> Vec<TenderStatusHistoryNode> {
        let row = self.row();
        let reached = [
            (
                repository::TenderStatus::Planning,
                Some(row.created_datetime),
            ),
            (repository::TenderStatus::Confirmed, row.confirmed_datetime),
            (
                repository::TenderStatus::Advertised,
                row.advertised_datetime,
            ),
            (
                repository::TenderStatus::ResponsesReceived,
                row.responses_received_datetime,
            ),
            (
                repository::TenderStatus::Evaluation,
                row.evaluation_datetime,
            ),
            (
                repository::TenderStatus::NegotiationAndAward,
                row.negotiation_and_award_datetime,
            ),
            (repository::TenderStatus::Finalised, row.finalised_datetime),
        ];
        reached
            .into_iter()
            .filter_map(|(status, datetime)| {
                Some(TenderStatusHistoryNode {
                    status: status.into(),
                    datetime: utc(datetime?),
                    user_id: (status == repository::TenderStatus::Confirmed)
                        .then(|| row.confirmed_by.clone())
                        .flatten(),
                })
            })
            .collect()
    }

    /// The documents of the tender and its parts with at least one version that hasn't been
    /// removed, in the order they were first uploaded: of the purpose, the invited supplier and
    /// the quote, each when given. An invited supplier's and a quote's documents are left out
    /// for a user who can't view suppliers' quotes, and contract records' for one who can't see
    /// commercially sensitive contracts
    pub async fn documents(
        &self,
        ctx: &Context<'_>,
        purpose: Option<TenderDocumentPurpose>,
        tender_supplier_id: Option<String>,
        tender_quote_id: Option<String>,
    ) -> Result<Vec<TenderDocumentNode>> {
        let user = validate_auth(
            ctx,
            &ResourceAccessRequest {
                resource: Resource::NoPermissionRequired,
                store_id: None,
                require_central_standalone: false,
            },
        )?;
        let service_provider = ctx.service_provider();
        let service_context =
            service_provider.context(self.row().store_id.clone(), user.user_id)?;
        let documents = service_provider
            .tender_document_service
            .get_filtered_tender_documents(
                &service_context,
                &self.row().store_id,
                &self.row().id,
                TenderDocumentsFilter {
                    purpose: purpose.map(repository::TenderDocumentPurpose::from),
                    tender_supplier_id,
                    tender_quote_id,
                },
            )
            .map_err(|error| StandardGraphqlError::InternalError(format!("{error:?}")).extend())?;

        let is_contract = |document: &TenderDocumentWithVersions| {
            purpose_owner_kind(document.document.purpose) == TenderDocumentOwnerKind::Contract
        };
        let may_see_contracts = documents.iter().any(is_contract)
            && validate_auth(
                ctx,
                &ResourceAccessRequest {
                    resource: Resource::QueryTenderContract,
                    store_id: Some(self.row().store_id.clone()),
                    require_central_standalone: false,
                },
            )
            .is_ok();

        Ok(documents
            .into_iter()
            .filter(|document| may_see_contracts || !is_contract(document))
            .map(TenderDocumentNode::from_domain)
            .collect())
    }
}

impl TenderNode {
    pub fn from_domain(tender: TenderRow, time_zone: FixedOffset) -> TenderNode {
        TenderNode { tender, time_zone }
    }

    pub fn row(&self) -> &TenderRow {
        &self.tender
    }
}

impl TenderConnector {
    pub fn from_domain(tenders: ListResult<TenderRow>, time_zone: FixedOffset) -> TenderConnector {
        TenderConnector {
            total_count: tenders.count,
            nodes: tenders
                .rows
                .into_iter()
                .map(|tender| TenderNode::from_domain(tender, time_zone))
                .collect(),
        }
    }
}

pub struct TenderStatusHistoryNode {
    pub status: TenderNodeStatus,
    pub datetime: DateTime<Utc>,
    /// Who confirmed the tender, for Confirmed only.
    pub user_id: Option<String>,
}

#[Object]
impl TenderStatusHistoryNode {
    pub async fn status(&self) -> TenderNodeStatus {
        self.status
    }

    pub async fn datetime(&self) -> DateTime<Utc> {
        self.datetime
    }

    /// The user who confirmed the tender, for Confirmed only
    pub async fn user(&self, ctx: &Context<'_>) -> Result<Option<UserNode>> {
        load_user(ctx, self.user_id.as_ref()).await
    }
}

pub struct TenderDocumentNode {
    pub document: TenderDocumentRow,
    pub versions: Vec<TenderDocumentVersionRow>,
}

#[Object]
impl TenderDocumentNode {
    pub async fn id(&self) -> &str {
        &self.document.id
    }

    pub async fn tender_id(&self) -> &str {
        &self.document.tender_id
    }

    pub async fn purpose(&self) -> TenderDocumentPurpose {
        self.document.purpose.into()
    }

    /// The invited supplier the document belongs to, if it belongs to one
    pub async fn tender_supplier_id(&self) -> &Option<String> {
        &self.document.tender_supplier_id
    }

    /// The quote the document belongs to, if it belongs to one
    pub async fn tender_quote_id(&self) -> &Option<String> {
        &self.document.tender_quote_id
    }

    /// The contract record the document belongs to, if it belongs to one
    pub async fn tender_contract_id(&self) -> &Option<String> {
        &self.document.tender_contract_id
    }

    /// Downloaded from Health Supply Hub: its first version, the file HSH sent, can't be
    /// removed
    pub async fn is_from_hsh(&self) -> bool {
        self.document.hsh_file_id.is_some()
    }

    /// The versions that haven't been removed, oldest first: a version's number is its place
    /// in this list, counting from 1. Each is downloaded from
    /// `/sync_files/tender_document/{document id}/{version id}`
    pub async fn versions(&self) -> Vec<TenderDocumentVersionNode> {
        self.versions
            .iter()
            .cloned()
            .map(|version| TenderDocumentVersionNode { version })
            .collect()
    }
}

impl TenderDocumentNode {
    pub fn from_domain(document: TenderDocumentWithVersions) -> TenderDocumentNode {
        TenderDocumentNode {
            document: document.document,
            versions: document.versions,
        }
    }
}

/// One version of a tender document: a file
pub struct TenderDocumentVersionNode {
    pub version: TenderDocumentVersionRow,
}

#[Object]
impl TenderDocumentVersionNode {
    pub async fn id(&self) -> &str {
        &self.version.id
    }

    pub async fn file_name(&self) -> &str {
        &self.version.file_name
    }

    pub async fn mime_type(&self) -> &Option<String> {
        &self.version.mime_type
    }

    pub async fn total_bytes(&self) -> i32 {
        self.version.total_bytes
    }

    /// When the file was uploaded, or downloaded from Health Supply Hub
    pub async fn created_datetime(&self) -> DateTime<Utc> {
        DateTime::<Utc>::from_naive_utc_and_offset(self.version.created_datetime, Utc)
    }

    /// The user who uploaded the file, or downloaded it from Health Supply Hub
    pub async fn user(&self, ctx: &Context<'_>) -> Result<Option<UserNode>> {
        load_user(ctx, Some(&self.version.created_by)).await
    }
}

pub struct TenderEstimatedCostsNode {
    pub costs: TenderEstimatedCosts,
}

#[Object]
impl TenderEstimatedCostsNode {
    /// One per tender line, in line order
    pub async fn lines(&self) -> Vec<TenderLineEstimatedCostNode> {
        self.costs
            .lines
            .iter()
            .cloned()
            .map(|line| TenderLineEstimatedCostNode { line })
            .collect()
    }

    /// The number of lines with no price on the basis
    pub async fn lines_without_price(&self) -> u32 {
        self.costs.lines_without_price
    }

    /// The period the average price covers
    pub async fn months(&self) -> u32 {
        self.costs.months
    }

    /// The sum of the lines' predicted costs
    pub async fn total_cost(&self) -> f64 {
        self.costs.total_cost
    }

    /// Whether any line holds an estimated price, so the estimated price basis can be offered
    pub async fn has_estimated_prices(&self) -> bool {
        self.costs.has_estimated_prices
    }
}

pub struct TenderLineEstimatedCostNode {
    pub line: TenderLineEstimatedCost,
}

#[derive(SimpleObject)]
pub struct TenderLinePurchaseNode {
    pub received_datetime: DateTime<Utc>,
    pub pack_size: f64,
    pub cost_price_per_pack: f64,
}

#[Object]
impl TenderLineEstimatedCostNode {
    pub async fn tender_line_id(&self) -> &str {
        &self.line.tender_line.id
    }

    pub async fn line_number(&self) -> i64 {
        self.line.tender_line.line_number
    }

    pub async fn item(&self, ctx: &Context<'_>) -> Result<ItemNode> {
        let item_id = &self.line.tender_line.item_id;
        let loader = ctx.get_loader::<DataLoader<ItemLoader>>();
        loader
            .load_one(item_id.clone())
            .await?
            .map(ItemNode::from_domain)
            .ok_or_else(|| {
                StandardGraphqlError::InternalError(format!(
                    "Cannot find item ({item_id}) on tender line ({})",
                    self.line.tender_line.id
                ))
                .extend()
            })
    }

    /// The line's preferred pack size
    pub async fn pack_size(&self) -> Option<f64> {
        self.line.tender_line.pack_size
    }

    pub async fn number_of_packs(&self) -> Option<i32> {
        self.line.tender_line.number_of_packs
    }

    /// In the item's unit
    pub async fn total_quantity(&self) -> Option<f64> {
        self.line.tender_line.total_quantity
    }

    /// Empty when the item has no price on the basis
    pub async fn price_per_unit(&self) -> Option<f64> {
        self.line.price_per_unit
    }

    /// The price per unit × the pack size. Empty for a line with no pack size or no price
    pub async fn predicted_price_per_pack(&self) -> Option<f64> {
        self.line.predicted_price_per_pack
    }

    /// The predicted price per pack × the number of packs or, for a line with a total and no
    /// pack size, the price per unit × the total. Empty when there is no price or quantity to
    /// price
    pub async fn predicted_cost(&self) -> Option<f64> {
        self.line.predicted_cost
    }

    /// The purchase the price came from, for the last purchase basis
    pub async fn last_purchase(&self) -> Option<TenderLinePurchaseNode> {
        self.line
            .last_purchase
            .as_ref()
            .map(|purchase| TenderLinePurchaseNode {
                received_datetime: utc(purchase.received_datetime),
                pack_size: purchase.pack_size,
                cost_price_per_pack: purchase.cost_price_per_pack,
            })
    }
}
