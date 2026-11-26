//! A tender's evaluation: outcomes, ranks and preferred quotes (spec/procurement/evaluation).

use async_graphql::*;
use chrono::NaiveDate;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{NodeError, NodeErrorInterface},
    standard_graphql_error::{StandardGraphqlError, validate_auth},
};
use service::{
    auth::{Resource, ResourceAccessRequest},
    service_provider::ServiceContext,
    tender::today_in_time_zone,
    tender_evaluation::{
        TenderEvaluationLineInput as ServiceLineInput, TenderEvaluationLinesInput,
        TenderEvaluationQuoteSort, TenderEvaluationQuoteSortField as ServiceSortField,
        TenderEvaluationReadError as ServiceError,
    },
};

use crate::queries::parse_time_zone;

pub mod errors;
pub mod evaluate_quote;
pub mod types;
pub mod update_line;

#[cfg(test)]
mod tests;
#[cfg(test)]
mod write_tests;

use evaluate_quote::{
    EvaluateTenderQuoteInput, EvaluateTenderQuoteResponse, evaluate_tender_quote,
};
use types::{TenderEvaluationLineDetailNode, TenderEvaluationLineView, TenderEvaluationLinesNode};
use update_line::{
    UpdateTenderLineEvaluationInput, UpdateTenderLineEvaluationResponse,
    update_tender_line_evaluation,
};

#[derive(Default, Clone)]
pub struct TenderEvaluationMutations;

#[Object]
impl TenderEvaluationMutations {
    /// Judges a quote: its outcome, preferred mark, rank, price adjustment and evaluator
    /// comment. Returns the quote's line with all its quotes, so a preferred mark or ranks the
    /// server moved are returned too
    pub async fn evaluate_tender_quote(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: EvaluateTenderQuoteInput,
        #[graphql(desc = "Timezone offset, in hours, today is counted in")] timezone_offset: Option<
            i32,
        >,
    ) -> Result<EvaluateTenderQuoteResponse> {
        evaluate_tender_quote(ctx, &store_id, input, timezone_offset)
    }

    /// Changes a tender line's evaluation note, or returns its ranks to cost order. Returns the
    /// line with all its quotes
    pub async fn update_tender_line_evaluation(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UpdateTenderLineEvaluationInput,
        #[graphql(desc = "Timezone offset, in hours, today is counted in")] timezone_offset: Option<
            i32,
        >,
    ) -> Result<UpdateTenderLineEvaluationResponse> {
        update_tender_line_evaluation(ctx, &store_id, input, timezone_offset)
    }
}

#[derive(Default, Clone)]
pub struct TenderEvaluationQueries;

#[Object]
impl TenderEvaluationQueries {
    /// The tender's lines as the Evaluate tab lists them, each with its quotes and counts,
    /// and the tender's counts
    pub async fn tender_evaluation_lines(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        tender_id: String,
        filter: Option<TenderEvaluationLineFilterInput>,
        #[graphql(desc = "Timezone offset, in hours, today is counted in")] timezone_offset: Option<
            i32,
        >,
    ) -> Result<TenderEvaluationLinesResponse> {
        get_tender_evaluation_lines(ctx, &store_id, tender_id, filter, timezone_offset)
    }

    /// One tender line with its quotes, for its line page
    pub async fn tender_evaluation_line(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        tender_id: String,
        tender_line_id: String,
        #[graphql(desc = "The supplier-name order when not given")] sort: Option<
            TenderEvaluationQuoteSortInput,
        >,
        #[graphql(desc = "Timezone offset, in hours, today is counted in")] timezone_offset: Option<
            i32,
        >,
    ) -> Result<TenderEvaluationLineResponse> {
        get_tender_evaluation_line(
            ctx,
            &store_id,
            tender_id,
            tender_line_id,
            sort,
            timezone_offset,
        )
    }
}

#[derive(InputObject, Clone)]
pub struct TenderEvaluationLineFilterInput {
    /// All lines when not given
    pub view: Option<TenderEvaluationLineView>,
    /// The lines whose item code or name contains it
    pub item_code_or_name: Option<String>,
}

/// The columns of a line's quotes table, each sorting by the first fact its cell shows. Quotes
/// alike in a column follow in the supplier-name order, and a quote with no value in it is last
#[derive(Enum, Copy, Clone, PartialEq, Eq)]
#[graphql(rename_items = "camelCase")]
#[graphql(remote = "service::tender_evaluation::TenderEvaluationQuoteSortField")]
pub enum TenderEvaluationQuoteSortFieldInput {
    /// By supplier name, then a supplier's own quotes by manufacturer, then brand name
    SupplierName,
    /// Manufacturer, then brand name
    Product,
    /// Offered pack size
    PackSize,
    /// Offered quantity
    Quantity,
    /// Shelf life in months, read from the shelf life or expiry
    ShelfLife,
    /// Manufacturer lead time plus delivery time
    DeliveryTime,
    /// Fastest first: air, road, then sea
    DeliveryMethod,
    SupplierComment,
    SupplierReference,
    UnitCost,
    /// Total in the store's currency
    Total,
    PriceAdjustment,
    AdjustedUnitCost,
    Rank,
    EvaluatorComment,
    /// Preferred, acceptable, not evaluated, then disqualified
    Decision,
}

#[derive(InputObject)]
pub struct TenderEvaluationQuoteSortInput {
    /// Sort query result by `key`
    key: TenderEvaluationQuoteSortFieldInput,
    desc: Option<bool>,
}

#[derive(Union)]
pub enum TenderEvaluationLinesResponse {
    Error(NodeError),
    Response(TenderEvaluationLinesNode),
}

#[derive(Union)]
pub enum TenderEvaluationLineResponse {
    Error(NodeError),
    Response(TenderEvaluationLineDetailNode),
}

/// Reading a tender's quotes needs "view tenders" and "view suppliers' quotes".
fn query_quotes_access(ctx: &Context<'_>, store_id: &str) -> Result<String> {
    let mut user_id = String::new();
    for resource in [Resource::QueryTender, Resource::QueryTenderQuote] {
        user_id = validate_auth(
            ctx,
            &ResourceAccessRequest {
                resource,
                store_id: Some(store_id.to_string()),
                require_central_standalone: false,
            },
        )?
        .user_id;
    }
    Ok(user_id)
}

/// What every evaluation write needs: "create and edit tenders", and "view suppliers' quotes"
/// because the write shows the quotes. Never "change suppliers' quotes", and never a reason
/// (spec/procurement/evaluation/rules.md, "Abilities"). Returns a context for the change.
pub(crate) fn evaluation_write_context(
    ctx: &Context<'_>,
    store_id: &str,
) -> Result<ServiceContext> {
    let mut user_id = String::new();
    for resource in [Resource::MutateTender, Resource::QueryTenderQuote] {
        user_id = validate_auth(
            ctx,
            &ResourceAccessRequest {
                resource,
                store_id: Some(store_id.to_string()),
                require_central_standalone: false,
            },
        )?
        .user_id;
    }
    Ok(ctx
        .service_provider()
        .context(store_id.to_string(), user_id)?)
}

/// The user's date, from the offset the client gives: a quote's shelf life given as an expiry
/// date is counted from it.
fn user_today(timezone_offset: Option<i32>) -> Result<NaiveDate> {
    Ok(today_in_time_zone(&parse_time_zone(timezone_offset)?))
}

fn map_error(error: ServiceError) -> Result<NodeError> {
    match error {
        // A tender in another store isn't one this store can see.
        ServiceError::TenderDoesNotExist
        | ServiceError::NotThisStoreTender
        | ServiceError::TenderLineDoesNotExist => Ok(NodeError {
            error: NodeErrorInterface::record_not_found(),
        }),
        error @ ServiceError::DatabaseError(_) => {
            Err(StandardGraphqlError::InternalError(format!("{error:?}")).extend())
        }
    }
}

pub fn get_tender_evaluation_lines(
    ctx: &Context<'_>,
    store_id: &str,
    tender_id: String,
    filter: Option<TenderEvaluationLineFilterInput>,
    timezone_offset: Option<i32>,
) -> Result<TenderEvaluationLinesResponse> {
    let user_id = query_quotes_access(ctx, store_id)?;
    let today = user_today(timezone_offset)?;
    let service_provider = ctx.service_provider();
    let service_context = service_provider.context(store_id.to_string(), user_id)?;
    let (view, item_code_or_name) = filter
        .map(|filter| (filter.view, filter.item_code_or_name))
        .unwrap_or_default();

    let result = service_provider
        .tender_evaluation_service
        .get_tender_evaluation_lines(
            &service_context,
            store_id,
            TenderEvaluationLinesInput {
                tender_id,
                view: view.map(Into::into),
                item_code_or_name,
            },
            today,
        );
    Ok(match result {
        Ok(lines) => TenderEvaluationLinesResponse::Response(TenderEvaluationLinesNode { lines }),
        Err(error) => TenderEvaluationLinesResponse::Error(map_error(error)?),
    })
}

pub fn get_tender_evaluation_line(
    ctx: &Context<'_>,
    store_id: &str,
    tender_id: String,
    tender_line_id: String,
    sort: Option<TenderEvaluationQuoteSortInput>,
    timezone_offset: Option<i32>,
) -> Result<TenderEvaluationLineResponse> {
    let user_id = query_quotes_access(ctx, store_id)?;
    let today = user_today(timezone_offset)?;
    let service_provider = ctx.service_provider();
    let service_context = service_provider.context(store_id.to_string(), user_id)?;

    let result = service_provider
        .tender_evaluation_service
        .get_tender_evaluation_line(
            &service_context,
            store_id,
            ServiceLineInput {
                tender_id,
                tender_line_id,
                sort: sort.map(|sort| TenderEvaluationQuoteSort {
                    key: ServiceSortField::from(sort.key),
                    desc: sort.desc,
                }),
            },
            today,
        );
    Ok(match result {
        Ok(detail) => {
            TenderEvaluationLineResponse::Response(TenderEvaluationLineDetailNode { detail })
        }
        Err(error) => TenderEvaluationLineResponse::Error(map_error(error)?),
    })
}
