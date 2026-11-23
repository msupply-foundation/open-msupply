//! A tender's lines and their quantities (spec/procurement/items).

use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{NodeError, NodeErrorInterface},
    standard_graphql_error::{StandardGraphqlError, validate_auth},
};
use repository::{EqualFilter, TenderLineRow};
use service::{
    auth::{Resource, ResourceAccessRequest},
    tender_line::{TenderLinesError, TenderLinesFilter},
};

pub mod delete;
pub mod errors;
pub mod import;
pub mod insert;
pub mod item_history;
pub mod move_lines;
pub mod types;
pub mod update;

#[cfg(test)]
mod tests;

use delete::{DeleteResponseWithId, delete_tender_lines};
use import::{ImportResponse, ImportTenderLinesInput, import_tender_lines};
use insert::{InsertResponse, InsertTenderLineInput, insert_tender_line};
use item_history::{TenderItemHistoryNode, tender_item_history};
use move_lines::{MoveResponse, MoveTenderLinesInput, move_tender_lines};
use types::{TenderLineConnector, TenderLineNode};
use update::{UpdateResponse, UpdateTenderLineInput, update_tender_line};

#[derive(InputObject, Clone, Default)]
pub struct TenderLineFilterInput {
    /// Part of the item's code or name, in any letter case
    pub code_or_name: Option<String>,
    /// `true` for the lines with no total quantity, `false` for those with one
    pub is_incomplete: Option<bool>,
    /// `true` for the lines whose item is on another line, `false` for the rest
    pub is_duplicate: Option<bool>,
}

#[derive(Union)]
pub enum TenderLinesResponse {
    Error(NodeError),
    Response(TenderLineConnector),
}

#[derive(Default, Clone)]
pub struct TenderLineQueries;

#[Object]
impl TenderLineQueries {
    /// The tender's lines in line-number order, each with its incomplete and duplicate marks
    pub async fn tender_lines(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        tender_id: String,
        filter: Option<TenderLineFilterInput>,
    ) -> Result<TenderLinesResponse> {
        validate_auth(
            ctx,
            &ResourceAccessRequest {
                resource: Resource::QueryTender,
                store_id: Some(store_id.clone()),
                require_central_standalone: false,
            },
        )?;
        let TenderLineFilterInput {
            code_or_name,
            is_incomplete,
            is_duplicate,
        } = filter.unwrap_or_default();
        let result = tender_line_details(
            ctx,
            &store_id,
            &tender_id,
            TenderLinesFilter {
                id: None,
                code_or_name,
                is_incomplete,
                is_duplicate,
            },
        );
        match result {
            Ok(details) => Ok(TenderLinesResponse::Response(
                TenderLineConnector::from_domain(details),
            )),
            // A tender in another store isn't one this store can see.
            Err(TenderLinesError::TenderDoesNotExist | TenderLinesError::NotThisStoreTender) => {
                Ok(TenderLinesResponse::Error(NodeError {
                    error: NodeErrorInterface::record_not_found(),
                }))
            }
            Err(error @ TenderLinesError::DatabaseError(_)) => {
                Err(StandardGraphqlError::InternalError(format!("{error:?}")).extend())
            }
        }
    }

    /// The item's history in the store, for the tender line window: what the store last paid,
    /// its average price, AMC, use and days out of stock in the last two 12-month periods
    pub async fn tender_item_history(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        item_id: String,
        #[graphql(desc = "Timezone offset, in hours, today is counted in")] timezone_offset: Option<
            i32,
        >,
    ) -> Result<TenderItemHistoryNode> {
        tender_item_history(ctx, &store_id, &item_id, timezone_offset).await
    }
}

#[derive(Default, Clone)]
pub struct TenderLineMutations;

#[Object]
impl TenderLineMutations {
    /// Adds a line after the tender's last line
    pub async fn insert_tender_line(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: InsertTenderLineInput,
    ) -> Result<InsertResponse> {
        insert_tender_line(ctx, &store_id, input)
    }

    /// Changes one line's quantity, notes or estimated price
    pub async fn update_tender_line(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UpdateTenderLineInput,
    ) -> Result<UpdateResponse> {
        update_tender_line(ctx, &store_id, input)
    }

    /// One result per id
    pub async fn delete_tender_lines(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        ids: Vec<String>,
    ) -> Result<Vec<DeleteResponseWithId>> {
        delete_tender_lines(ctx, &store_id, ids)
    }

    pub async fn move_tender_lines(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: MoveTenderLinesInput,
    ) -> Result<MoveResponse> {
        move_tender_lines(ctx, &store_id, input)
    }

    /// Adds every row as a line, or none
    pub async fn import_tender_lines(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: ImportTenderLinesInput,
    ) -> Result<ImportResponse> {
        import_tender_lines(ctx, &store_id, input)
    }
}

/// The tender's lines as the list shows them. The caller has checked the user's access.
fn tender_line_details(
    ctx: &Context<'_>,
    store_id: &str,
    tender_id: &str,
    filter: TenderLinesFilter,
) -> Result<Vec<service::tender_line::TenderLineDetail>, TenderLinesError> {
    let service_provider = ctx.service_provider();
    let service_context = service_provider
        .basic_context()
        .map_err(TenderLinesError::DatabaseError)?;
    service_provider.tender_line_service.get_tender_lines(
        &service_context,
        store_id,
        tender_id,
        filter,
    )
}

/// The tender's lines, or those with the ids, after a change. The caller has checked the
/// user's access.
pub(crate) fn lines_connector(
    ctx: &Context<'_>,
    store_id: &str,
    tender_id: &str,
    id: Option<EqualFilter<String>>,
) -> Result<TenderLineConnector> {
    tender_line_details(
        ctx,
        store_id,
        tender_id,
        TenderLinesFilter {
            id,
            ..Default::default()
        },
    )
    .map(TenderLineConnector::from_domain)
    .map_err(|error| StandardGraphqlError::InternalError(format!("{error:?}")).extend())
}

/// One line as the list shows it, after a change.
pub(crate) fn line_node(
    ctx: &Context<'_>,
    store_id: &str,
    line: &TenderLineRow,
) -> Result<TenderLineNode> {
    lines_connector(
        ctx,
        store_id,
        &line.tender_id,
        Some(EqualFilter::equal_to(line.id.clone())),
    )?
    .nodes
    .pop()
    .ok_or_else(|| {
        StandardGraphqlError::InternalError(format!("Cannot find tender line ({})", line.id))
            .extend()
    })
}
