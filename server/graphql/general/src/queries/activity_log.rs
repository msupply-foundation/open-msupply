use async_graphql::*;
use graphql_core::{
    ContextExt,
    generic_filters::EqualFilterStringInput,
    map_filter,
    pagination::PaginationInput,
    standard_graphql_error::{StandardGraphqlError, validate_auth},
};
use graphql_types::types::{ActivityLogConnector, ActivityLogNodeType};
use repository::{
    ActivityLogType,
    activity_log::{ActivityLogFilter, ActivityLogSort, ActivityLogSortField},
};
use repository::{EqualFilter, PaginationOption};
use service::{
    activity_log::get_activity_logs,
    auth::{Resource, ResourceAccessRequest},
    tender::HIGH_RISK_TENDER_LOG_TYPES,
};

#[derive(Enum, Copy, Clone, PartialEq, Eq)]
#[graphql(rename_items = "camelCase")]
#[graphql(remote = "repository::activity_log::ActivityLogSortField")]
pub enum ActivityLogSortFieldInput {
    Id,
    ActivityLogType,
    UserId,
    RecordId,
}

#[derive(InputObject)]
pub struct ActivityLogSortInput {
    /// Sort query result by `key`
    key: ActivityLogSortFieldInput,
    /// Sort query result is sorted descending or ascending (if not provided the default is
    /// ascending)
    desc: Option<bool>,
}

#[derive(InputObject, Clone)]
pub struct EqualFilterActivityLogTypeInput {
    pub equal_to: Option<ActivityLogNodeType>,
    pub equal_any: Option<Vec<ActivityLogNodeType>>,
    pub not_equal_to: Option<ActivityLogNodeType>,
    pub not_equal_all: Option<Vec<ActivityLogNodeType>>,
}

#[derive(InputObject, Clone)]
pub struct ActivityLogFilterInput {
    pub id: Option<EqualFilterStringInput>,
    pub r#type: Option<EqualFilterActivityLogTypeInput>,
    pub user_id: Option<EqualFilterStringInput>,
    pub store_id: Option<EqualFilterStringInput>,
    pub record_id: Option<EqualFilterStringInput>,
    /// true: only the high-risk events; false: none of them
    pub is_high_risk: Option<bool>,
}

#[derive(Union)]
pub enum ActivityLogResponse {
    Response(ActivityLogConnector),
}

pub fn activity_logs(
    ctx: &Context<'_>,
    store_id: String,
    page: Option<PaginationInput>,
    filter: Option<ActivityLogFilterInput>,
    sort: Option<Vec<ActivityLogSortInput>>,
) -> Result<ActivityLogResponse> {
    validate_auth(
        ctx,
        &ResourceAccessRequest {
            resource: Resource::QueryLog,
            store_id: Some(store_id),
            require_central_standalone: false,
        },
    )?;

    let connection_manager = ctx.get_connection_manager();
    let items = get_activity_logs(
        connection_manager,
        page.map(PaginationOption::from),
        filter.map(|filter| filter.to_domain()),
        // Currently only one sort option is supported, use the first from the list.
        sort.and_then(|mut sort_list| sort_list.pop())
            .map(|sort| sort.to_domain()),
    )
    .map_err(StandardGraphqlError::from_list_error)?;

    Ok(ActivityLogResponse::Response(
        ActivityLogConnector::from_domain(items),
    ))
}

impl ActivityLogFilterInput {
    pub fn to_domain(self) -> ActivityLogFilter {
        let ActivityLogFilterInput {
            id,
            r#type,
            user_id,
            store_id,
            record_id,
            is_high_risk,
        } = self;

        let r#type = r#type.map(|t| map_filter!(t, ActivityLogType::from));
        ActivityLogFilter {
            id: id.map(EqualFilter::from),
            r#type: match is_high_risk {
                Some(is_high_risk) => Some(high_risk_type_filter(r#type, is_high_risk)),
                None => r#type,
            },
            user_id: user_id.map(EqualFilter::from),
            store_id: store_id.map(EqualFilter::from),
            record_id: record_id.map(EqualFilter::from),
        }
    }
}

/// Narrows the type filter to the high-risk events, or to the rest. Every part of an equal
/// filter must hold, so the high-risk events are intersected with any `equal_any` given, or
/// added to any `not_equal_all`.
fn high_risk_type_filter(
    filter: Option<EqualFilter<ActivityLogType>>,
    is_high_risk: bool,
) -> EqualFilter<ActivityLogType> {
    let mut filter = filter.unwrap_or_default();
    let high_risk = HIGH_RISK_TENDER_LOG_TYPES.to_vec();
    if is_high_risk {
        filter.equal_any = Some(match filter.equal_any {
            Some(types) => types
                .into_iter()
                .filter(|log_type| high_risk.contains(log_type))
                .collect(),
            None => high_risk,
        });
    } else {
        let mut excluded = filter.not_equal_all.unwrap_or_default();
        excluded.extend(high_risk);
        filter.not_equal_all = Some(excluded);
    }
    filter
}

impl ActivityLogSortInput {
    pub fn to_domain(&self) -> ActivityLogSort {
        ActivityLogSort {
            key: ActivityLogSortField::from(self.key),
            desc: self.desc,
        }
    }
}
