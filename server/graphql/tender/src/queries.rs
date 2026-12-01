use async_graphql::*;
use chrono::FixedOffset;
use graphql_core::{
    ContextExt,
    generic_filters::{DatetimeFilterInput, EqualFilterStringInput, StringFilterInput},
    map_filter,
    pagination::PaginationInput,
    simple_generic_errors::{NodeError, NodeErrorInterface},
    standard_graphql_error::{StandardGraphqlError, validate_auth},
};
use repository::{
    DatetimeFilter, EqualFilter, PaginationOption, StringFilter, TenderFilter, TenderSort,
    TenderSortField, TenderStatus,
};
use service::{
    auth::{Resource, ResourceAccessRequest},
    tender::{
        TenderEstimatedCostsError as ServiceError,
        TenderEstimatedCostsInput as ServiceEstimatedCostsInput, TenderListFilter,
    },
};
use util::timezone::offset_to_timezone;

use crate::types::{
    TenderAttention, TenderConnector, TenderEstimatedCostBasis, TenderEstimatedCostsNode,
    TenderNode, TenderNodeStatus,
};

#[derive(Enum, Copy, Clone, PartialEq, Eq)]
#[graphql(rename_items = "camelCase")]
#[graphql(remote = "repository::TenderSortField")]
pub enum TenderSortFieldInput {
    Number,
    /// In the order of the status lifecycle
    Status,
    Description,
    CreatedDatetime,
    ResponseDeadlineDatetime,
}

#[derive(InputObject)]
pub struct TenderSortInput {
    /// Sort query result by `key`
    key: TenderSortFieldInput,
    desc: Option<bool>,
}

#[derive(InputObject, Clone)]
pub struct EqualFilterTenderStatusInput {
    pub equal_to: Option<TenderNodeStatus>,
    pub equal_any: Option<Vec<TenderNodeStatus>>,
    pub not_equal_to: Option<TenderNodeStatus>,
    pub not_equal_all: Option<Vec<TenderNodeStatus>>,
}

#[derive(InputObject, Clone)]
pub struct TenderFilterInput {
    pub id: Option<EqualFilterStringInput>,
    /// Matches the description or our reference
    pub description_or_reference: Option<StringFilterInput>,
    pub status: Option<EqualFilterTenderStatusInput>,
    pub created_datetime: Option<DatetimeFilterInput>,
    /// When the tender reached Advertised; a tender not yet advertised never matches
    pub advertised_datetime: Option<DatetimeFilterInput>,
    /// Today is counted in the query's time zone
    pub attention: Option<TenderAttention>,
}

#[derive(Union)]
pub enum TendersResponse {
    Response(TenderConnector),
}

#[derive(Union)]
pub enum TenderResponse {
    Error(NodeError),
    Response(TenderNode),
}

#[derive(InputObject)]
pub struct TenderEstimatedCostsInput {
    pub tender_id: String,
    pub basis: TenderEstimatedCostBasis,
    /// The period of an average price, in months up to now; 12 when not given
    pub months: Option<u32>,
}

#[derive(Union)]
pub enum TenderEstimatedCostsResponse {
    Error(NodeError),
    Response(TenderEstimatedCostsNode),
}

/// The time zone "today" is counted in for attention: the offset the client gives, in hours, or
/// the server's own when none is given, as the dashboard counts days.
pub fn parse_time_zone(timezone_offset: Option<i32>) -> Result<FixedOffset> {
    offset_to_timezone(&timezone_offset)
        .ok_or(StandardGraphqlError::BadUserInput("Invalid timezone offset".to_string()).extend())
}

fn query_tender_access(ctx: &Context<'_>, store_id: &str) -> Result<String> {
    let user = validate_auth(
        ctx,
        &ResourceAccessRequest {
            resource: Resource::QueryTender,
            store_id: Some(store_id.to_string()),
            require_central_standalone: false,
        },
    )?;
    Ok(user.user_id)
}

pub fn get_tenders(
    ctx: &Context<'_>,
    store_id: &str,
    page: Option<PaginationInput>,
    filter: Option<TenderFilterInput>,
    sort: Option<Vec<TenderSortInput>>,
    timezone_offset: Option<i32>,
) -> Result<TendersResponse> {
    let user_id = query_tender_access(ctx, store_id)?;
    let time_zone = parse_time_zone(timezone_offset)?;

    let service_provider = ctx.service_provider();
    let service_context = service_provider.context(store_id.to_string(), user_id)?;

    let result = service_provider
        .tender_service
        .get_tenders(
            &service_context,
            store_id,
            page.map(PaginationOption::from),
            filter.map(TenderFilterInput::to_domain),
            // Only one sort is supported: the last given is used
            sort.and_then(|mut sort_list| sort_list.pop())
                .map(TenderSortInput::to_domain),
            &time_zone,
        )
        .map_err(StandardGraphqlError::from_list_error)?;

    Ok(TendersResponse::Response(TenderConnector::from_domain(
        result, time_zone,
    )))
}

pub fn get_tender(
    ctx: &Context<'_>,
    store_id: &str,
    id: &str,
    timezone_offset: Option<i32>,
) -> Result<TenderResponse> {
    let user_id = query_tender_access(ctx, store_id)?;
    let time_zone = parse_time_zone(timezone_offset)?;

    let service_provider = ctx.service_provider();
    let service_context = service_provider.context(store_id.to_string(), user_id)?;

    let tender = service_provider
        .tender_service
        .get_tender(&service_context, store_id, id)
        .map_err(StandardGraphqlError::from_repository_error)?;

    Ok(match tender {
        Some(tender) => TenderResponse::Response(TenderNode::from_domain(tender, time_zone)),
        None => TenderResponse::Error(NodeError {
            error: NodeErrorInterface::record_not_found(),
        }),
    })
}

pub fn get_tender_estimated_costs(
    ctx: &Context<'_>,
    store_id: &str,
    input: TenderEstimatedCostsInput,
) -> Result<TenderEstimatedCostsResponse> {
    let user_id = query_tender_access(ctx, store_id)?;

    let service_provider = ctx.service_provider();
    let service_context = service_provider.context(store_id.to_string(), user_id)?;

    let TenderEstimatedCostsInput {
        tender_id,
        basis,
        months,
    } = input;
    let result = service_provider.tender_service.tender_estimated_costs(
        &service_context,
        store_id,
        ServiceEstimatedCostsInput {
            tender_id,
            basis: basis.into(),
            months,
        },
    );

    match result {
        Ok(costs) => Ok(TenderEstimatedCostsResponse::Response(
            TenderEstimatedCostsNode { costs },
        )),
        // A tender in another store isn't one this store can see.
        Err(ServiceError::TenderDoesNotExist | ServiceError::NotThisStoreTender) => {
            Ok(TenderEstimatedCostsResponse::Error(NodeError {
                error: NodeErrorInterface::record_not_found(),
            }))
        }
        Err(error @ ServiceError::InvalidMonths) => {
            Err(StandardGraphqlError::BadUserInput(format!("{error:?}")).extend())
        }
        Err(error @ ServiceError::DatabaseError(_)) => {
            Err(StandardGraphqlError::InternalError(format!("{error:?}")).extend())
        }
    }
}

impl TenderFilterInput {
    pub fn to_domain(self) -> TenderListFilter {
        let TenderFilterInput {
            id,
            description_or_reference,
            status,
            created_datetime,
            advertised_datetime,
            attention,
        } = self;

        TenderListFilter {
            tender: TenderFilter {
                id: id.map(EqualFilter::from),
                // The service always limits the list to the caller's store.
                store_id: None,
                status: status.map(|status| map_filter!(status, TenderStatus::from)),
                created_datetime: created_datetime.map(DatetimeFilter::from),
                advertised_datetime: advertised_datetime.map(DatetimeFilter::from),
                description_or_reference: description_or_reference.map(StringFilter::from),
            },
            attention: attention.map(service::tender::TenderAttention::from),
        }
    }
}

impl TenderSortInput {
    pub fn to_domain(self) -> TenderSort {
        TenderSort {
            key: TenderSortField::from(self.key),
            desc: self.desc,
        }
    }
}
