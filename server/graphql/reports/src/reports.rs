use ::serde::Serialize;
use async_graphql::*;
use graphql_core::simple_generic_errors::{FailedTranslation, RecordNotFound};
use graphql_core::standard_graphql_error::{StandardGraphqlError, list_error_to_gql_err};
use graphql_core::{ContextExt, map_filter};
use graphql_core::{
    generic_filters::{EqualFilterStringInput, StringFilterInput},
    standard_graphql_error::validate_auth,
};
use graphql_types::types::FormSchemaNode;
use repository::{
    ContextType, EqualFilter, PaginationOption, Report, ReportFilter, ReportSort, ReportSortField,
    StringFilter,
};
use service::ListResult;
use service::auth::{Resource, ResourceAccessRequest};
use service::report::display::ReportDisplay;
use service::report::report_service::{GetReportError, GetReportsError};

#[derive(Enum, Copy, Clone, PartialEq, Eq)]
#[graphql(rename_items = "camelCase")]
#[graphql(remote = "repository::db_diesel::report::ReportSortField")]
pub enum ReportSortFieldInput {
    Id,
    Name,
    Code,
    Version,
}

#[derive(InputObject)]
pub struct ReportSortInput {
    /// Sort query result by `key`
    key: ReportSortFieldInput,
    /// Sort query result is sorted descending or ascending (if not provided the default is
    /// ascending)
    desc: Option<bool>,
}

#[derive(Debug, Enum, Copy, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
#[graphql(remote = "repository::db_diesel::report_row
::ContextType")]
pub enum ReportContext {
    Asset,
    InboundShipment,
    OutboundShipment,
    Requisition,
    Stocktake,
    Resource,
    Patient,
    Dispensary,
    Repack,
    OutboundReturn,
    InboundReturn,
    Report,
    Prescription,
    InternalOrder,
    PurchaseOrder,
    SupplierReturn,
    CustomerReturn,
    StockMovement,
    PrescriptionRequest,
    Tender,
}

#[derive(InputObject, Clone)]
pub struct EqualFilterReportContextInput {
    pub equal_to: Option<ReportContext>,
    pub equal_any: Option<Vec<ReportContext>>,
    pub not_equal_to: Option<ReportContext>,
    pub not_equal_all: Option<Vec<ReportContext>>,
}

#[derive(InputObject, Clone)]
pub struct ReportFilterInput {
    pub id: Option<EqualFilterStringInput>,
    pub name: Option<StringFilterInput>,
    pub code: Option<StringFilterInput>,
    pub context: Option<EqualFilterReportContextInput>,
    pub sub_context: Option<EqualFilterStringInput>,
    pub is_active: Option<bool>,
}

#[derive(Union)]
pub enum ReportResponse {
    Report(ReportNode),
    Error(QueryReportError),
}

#[derive(Union)]
pub enum ReportsResponse {
    Response(ReportConnector),
    Error(QueryReportsError),
}

#[derive(SimpleObject)]
pub struct ReportConnector {
    total_count: u32,
    nodes: Vec<ReportNode>,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum QueryReportErrorInterface {
    ReportTranslationError(FailedTranslation),
    RecordNotFound(RecordNotFound),
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum QueryReportsErrorInterface {
    ReportsTranslationError(FailedTranslation),
}

#[derive(SimpleObject)]
pub struct QueryReportError {
    pub error: QueryReportErrorInterface,
}

#[derive(SimpleObject)]
pub struct QueryReportsError {
    pub error: QueryReportsErrorInterface,
}

#[derive(PartialEq, Debug)]
pub struct ReportNode {
    row: Report,
    store_tag_ids: Vec<String>,
    is_displayed: bool,
}

#[Object]
impl ReportNode {
    pub async fn id(&self) -> &str {
        &self.row.report_row.id
    }

    /// Human readable name of the report
    pub async fn name(&self) -> &str {
        &self.row.report_row.name
    }

    pub async fn code(&self) -> &str {
        &self.row.report_row.code
    }

    pub async fn context(&self) -> ReportContext {
        ReportContext::from(self.row.report_row.context.clone())
    }

    pub async fn sub_context(&self) -> &Option<String> {
        &self.row.report_row.sub_context
    }

    pub async fn is_custom(&self) -> bool {
        self.row.report_row.is_custom
    }

    pub async fn is_active(&self) -> bool {
        self.row.report_row.is_active
    }

    pub async fn argument_schema(&self) -> Option<FormSchemaNode> {
        self.row
            .argument_schema
            .clone()
            .map(|schema| FormSchemaNode { schema })
    }

    pub async fn version(&self) -> &str {
        &self.row.report_row.version
    }

    /// The store tags this report is displayed for on the Reports page. Set
    /// per report code, so every version of a report has the same tags. Empty
    /// means every store.
    pub async fn store_tag_ids(&self) -> &Vec<String> {
        &self.store_tag_ids
    }

    /// Whether the queried store sees this report on the Reports page without
    /// pressing its category's "Show more": it has no store tags, or the store has one
    /// of them. A report that isn't displayed can still be run.
    pub async fn is_displayed(&self) -> bool {
        self.is_displayed
    }
}

impl ReportNode {
    pub fn from_domain(row: Report, display: &ReportDisplay) -> ReportNode {
        let code = &row.report_row.code;
        ReportNode {
            store_tag_ids: display.report_store_tag_ids(code),
            is_displayed: display.is_displayed(code),
            row,
        }
    }

    pub fn row(&self) -> &Report {
        &self.row
    }
}

impl ReportConnector {
    pub fn from_domain(reports: ListResult<Report>, display: &ReportDisplay) -> ReportConnector {
        ReportConnector {
            total_count: reports.count,
            nodes: reports
                .rows
                .into_iter()
                .map(|row| ReportNode::from_domain(row, display))
                .collect(),
        }
    }
}

pub fn report(
    ctx: &Context<'_>,
    store_id: String,
    user_language: String,
    id: String,
) -> Result<ReportResponse> {
    let user = validate_auth(
        ctx,
        &ResourceAccessRequest {
            resource: Resource::Report,
            store_id: Some(store_id.to_string()),
            require_central_standalone: false,
        },
    )?;

    let service_provider = ctx.service_provider();
    let service_context = service_provider.context(store_id.clone(), user.user_id)?;
    let localisations = service_provider
        .localisations_service
        .get_localisations(&service_context.connection)?;
    let display = ReportDisplay::load(&service_context.connection, &store_id)?;

    match service_provider.report_service.get_report(
        &service_context,
        &localisations,
        user_language,
        &id,
    ) {
        Ok(report) => Ok(ReportResponse::Report(ReportNode::from_domain(
            report, &display,
        ))),
        Err(err) => map_report_error(err),
    }
}

pub fn reports(
    ctx: &Context<'_>,
    store_id: String,
    user_language: String,
    filter: Option<ReportFilterInput>,
    sort: Option<Vec<ReportSortInput>>,
) -> Result<ReportsResponse> {
    let user = validate_auth(
        ctx,
        &ResourceAccessRequest {
            resource: Resource::Report,
            store_id: Some(store_id.to_string()),
            require_central_standalone: false,
        },
    )?;

    let service_provider = ctx.service_provider();
    let service_context = service_provider.context(store_id.clone(), user.user_id)?;

    let localisations = service_provider
        .localisations_service
        .get_localisations(&service_context.connection)?;
    let display = ReportDisplay::load(&service_context.connection, &store_id)?;

    match service_provider.report_service.query_reports(
        &service_context,
        &localisations,
        user_language,
        filter.map(|f| f.to_domain()),
        sort.and_then(|mut sort_list| sort_list.pop())
            .map(|sort| sort.to_domain()),
    ) {
        Ok(reports) => Ok(ReportsResponse::Response(ReportConnector {
            total_count: reports.len() as u32,
            nodes: reports
                .into_iter()
                .map(|row| ReportNode::from_domain(row, &display))
                .collect(),
        })),
        Err(err) => map_reports_error(err),
    }
}

pub fn all_report_versions(
    ctx: &Context<'_>,
    store_id: String,
    user_language: String,
    filter: Option<ReportFilterInput>,
    sort: Option<Vec<ReportSortInput>>,
    pagination: Option<PaginationOption>,
) -> Result<ReportsResponse> {
    let user = validate_auth(
        ctx,
        &ResourceAccessRequest {
            resource: Resource::ServerAdmin,
            store_id: Some(store_id.to_string()),
            require_central_standalone: false,
        },
    )?;

    let service_provider = ctx.service_provider();
    let service_context = service_provider.context(store_id.clone(), user.user_id)?;
    let localisations = &service_provider
        .localisations_service
        .get_localisations(&service_context.connection)?;
    let display = ReportDisplay::load(&service_context.connection, &store_id)?;

    let reports = match service_provider.report_service.query_all_report_versions(
        &service_context,
        localisations,
        user_language,
        filter.map(|f| f.to_domain()),
        sort.and_then(|mut sort_list| sort_list.pop())
            .map(|sort| sort.to_domain()),
        pagination,
    ) {
        Ok(reports) => reports,
        Err(err) => return map_reports_error(err),
    };

    Ok(ReportsResponse::Response(ReportConnector::from_domain(
        reports, &display,
    )))
}

impl ReportFilterInput {
    pub fn to_domain(self) -> ReportFilter {
        ReportFilter {
            id: self.id.map(EqualFilter::from),
            name: self.name.map(StringFilter::from),
            code: self.code.map(StringFilter::from),
            context: self.context.map(|t| map_filter!(t, ContextType::from)),
            sub_context: self.sub_context.map(EqualFilter::from),
            is_custom: None,
            is_active: self.is_active,
        }
    }
}

impl ReportSortInput {
    pub fn to_domain(self) -> ReportSort {
        ReportSort {
            key: ReportSortField::from(self.key),
            desc: self.desc,
        }
    }
}

fn map_report_error(error: GetReportError) -> Result<ReportResponse> {
    match error {
        GetReportError::ReportNotFound => Ok(ReportResponse::Error(QueryReportError {
            error: QueryReportErrorInterface::RecordNotFound(RecordNotFound),
        })),
        GetReportError::TranslationError(error) => Ok(ReportResponse::Error(QueryReportError {
            error: QueryReportErrorInterface::ReportTranslationError(FailedTranslation(
                error.to_string(),
            )),
        })),
        GetReportError::RepositoryError(error) => {
            Err(StandardGraphqlError::from_repository_error(error))
        }
    }
}

fn map_reports_error(error: GetReportsError) -> Result<ReportsResponse> {
    match error {
        GetReportsError::TranslationError(error) => Ok(ReportsResponse::Error(QueryReportsError {
            error: QueryReportsErrorInterface::ReportsTranslationError(FailedTranslation(
                error.to_string(),
            )),
        })),
        GetReportsError::ListError(error) => Err(list_error_to_gql_err(error)),
    }
}
