//! A tender's evaluation: outcomes, ranks and preferred quotes (spec/procurement/evaluation).

use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{NodeError, NodeErrorInterface},
    standard_graphql_error::{StandardGraphqlError, validate_auth},
};
use service::{
    auth::{Resource, ResourceAccessRequest},
    tender_evaluation::{
        TenderEvaluationLineInput as ServiceLineInput, TenderEvaluationLinesInput,
        TenderEvaluationQuoteSort, TenderEvaluationQuoteSortField as ServiceSortField,
        TenderEvaluationReadError as ServiceError,
    },
};

pub mod types;

#[cfg(test)]
mod tests;

use types::{TenderEvaluationLineDetailNode, TenderEvaluationLineView, TenderEvaluationLinesNode};

// A part with no operations is `EmptyMutation`, async-graphql's object with no fields: an
// `#[Object]` must have at least one field, and the part adds nothing to the schema.
// TO-DO: replace the alias with this folder's own `#[Object]` struct when it has an operation.
pub type TenderEvaluationMutations = async_graphql::EmptyMutation;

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
    ) -> Result<TenderEvaluationLinesResponse> {
        get_tender_evaluation_lines(ctx, &store_id, tender_id, filter)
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
    ) -> Result<TenderEvaluationLineResponse> {
        get_tender_evaluation_line(ctx, &store_id, tender_id, tender_line_id, sort)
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
    /// Offered quantity
    Quantity,
    SupplierComment,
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
) -> Result<TenderEvaluationLinesResponse> {
    let user_id = query_quotes_access(ctx, store_id)?;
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
) -> Result<TenderEvaluationLineResponse> {
    let user_id = query_quotes_access(ctx, store_id)?;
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
        );
    Ok(match result {
        Ok(detail) => {
            TenderEvaluationLineResponse::Response(TenderEvaluationLineDetailNode { detail })
        }
        Err(error) => TenderEvaluationLineResponse::Error(map_error(error)?),
    })
}
