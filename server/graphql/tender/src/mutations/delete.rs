use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{DatabaseError, RecordBelongsToAnotherStore, RecordNotFound},
};
use graphql_types::types::DeleteResponse as GenericDeleteResponse;
use service::tender::DeleteTenderError as ServiceError;

use super::{MutationWithId, mutate_tender_context};
use crate::errors::{TenderHasBeenConfirmed, TenderNotInPlanning};

#[derive(Interface)]
#[graphql(name = "DeleteTenderErrorInterface")]
#[graphql(field(name = "description", ty = "&str"))]
pub enum DeleteErrorInterface {
    RecordNotFound(RecordNotFound),
    RecordBelongsToAnotherStore(RecordBelongsToAnotherStore),
    TenderNotInPlanning(TenderNotInPlanning),
    TenderHasBeenConfirmed(TenderHasBeenConfirmed),
    DatabaseError(DatabaseError),
}

#[derive(SimpleObject)]
#[graphql(name = "DeleteTenderError")]
pub struct DeleteError {
    pub error: DeleteErrorInterface,
}

#[derive(Union)]
#[graphql(name = "DeleteTenderResponse")]
pub enum DeleteResponse {
    Error(DeleteError),
    Response(GenericDeleteResponse),
}

/// Each tender is checked and deleted on its own, so one that can't be deleted leaves the rest
/// to be deleted.
pub fn delete_tenders(
    ctx: &Context<'_>,
    store_id: &str,
    ids: Vec<String>,
) -> Result<Vec<MutationWithId<DeleteResponse>>> {
    let service_context = mutate_tender_context(ctx, store_id)?;
    Ok(ctx
        .service_provider()
        .tender_service
        .delete_tenders(&service_context, store_id, ids)
        .into_iter()
        .map(|result| MutationWithId {
            id: result.input,
            response: map_response(result.result),
        })
        .collect())
}

fn map_response(from: Result<String, ServiceError>) -> DeleteResponse {
    match from {
        Ok(id) => DeleteResponse::Response(GenericDeleteResponse(id)),
        Err(error) => DeleteResponse::Error(DeleteError {
            error: map_error(error),
        }),
    }
}

fn map_error(error: ServiceError) -> DeleteErrorInterface {
    use DeleteErrorInterface as Interface;
    match error {
        ServiceError::TenderDoesNotExist => Interface::RecordNotFound(RecordNotFound),
        ServiceError::NotThisStoreTender => {
            Interface::RecordBelongsToAnotherStore(RecordBelongsToAnotherStore)
        }
        ServiceError::TenderNotInPlanning => Interface::TenderNotInPlanning(TenderNotInPlanning),
        ServiceError::TenderHasBeenConfirmed => {
            Interface::TenderHasBeenConfirmed(TenderHasBeenConfirmed)
        }
        // Kept in the tender's own result, so the other tenders' results still reach the
        // caller.
        ServiceError::DatabaseError(error) => Interface::DatabaseError(DatabaseError(error)),
    }
}
