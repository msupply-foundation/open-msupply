use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{DatabaseError, RecordBelongsToAnotherStore, RecordNotFound},
};
use repository::TenderRow;
use service::tender::DuplicateTenderError as ServiceError;

use super::{MutationWithId, mutate_tender_context};
use crate::{errors::NotACentralServerStore, queries::parse_time_zone, types::TenderNode};

#[derive(Interface)]
#[graphql(name = "DuplicateTenderErrorInterface")]
#[graphql(field(name = "description", ty = "&str"))]
pub enum DuplicateErrorInterface {
    RecordNotFound(RecordNotFound),
    RecordBelongsToAnotherStore(RecordBelongsToAnotherStore),
    NotACentralServerStore(NotACentralServerStore),
    DatabaseError(DatabaseError),
}

#[derive(SimpleObject)]
#[graphql(name = "DuplicateTenderError")]
pub struct DuplicateError {
    pub error: DuplicateErrorInterface,
}

#[derive(Union)]
#[graphql(name = "DuplicateTenderResponse")]
pub enum DuplicateResponse {
    Error(DuplicateError),
    /// The copy
    Response(TenderNode),
}

/// Each tender gets its own copy; the result for each original id is its copy or why it
/// couldn't be made.
pub fn duplicate_tenders(
    ctx: &Context<'_>,
    store_id: &str,
    ids: Vec<String>,
) -> Result<Vec<MutationWithId<DuplicateResponse>>> {
    let service_context = mutate_tender_context(ctx, store_id)?;
    let time_zone = parse_time_zone(None)?;
    Ok(ctx
        .service_provider()
        .tender_service
        .duplicate_tenders(&service_context, store_id, ids)
        .into_iter()
        .map(|result| MutationWithId {
            id: result.input,
            response: map_response(result.result, time_zone),
        })
        .collect())
}

fn map_response(
    from: Result<TenderRow, ServiceError>,
    time_zone: chrono::FixedOffset,
) -> DuplicateResponse {
    match from {
        Ok(copy) => DuplicateResponse::Response(TenderNode::from_domain(copy, time_zone)),
        Err(error) => DuplicateResponse::Error(DuplicateError {
            error: map_error(error),
        }),
    }
}

fn map_error(error: ServiceError) -> DuplicateErrorInterface {
    use DuplicateErrorInterface as Interface;
    match error {
        ServiceError::TenderDoesNotExist => Interface::RecordNotFound(RecordNotFound),
        ServiceError::NotThisStoreTender => {
            Interface::RecordBelongsToAnotherStore(RecordBelongsToAnotherStore)
        }
        ServiceError::NotACentralServerStore => {
            Interface::NotACentralServerStore(NotACentralServerStore)
        }
        // Kept in the tender's own result, so the other tenders' results still reach the
        // caller.
        ServiceError::DatabaseError(error) => Interface::DatabaseError(DatabaseError(error)),
    }
}
