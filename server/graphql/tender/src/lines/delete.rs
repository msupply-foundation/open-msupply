use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{DatabaseError, RecordBelongsToAnotherStore, RecordNotFound},
};
use graphql_types::types::DeleteResponse as GenericDeleteResponse;
use service::tender_line::DeleteTenderLineError as ServiceError;

use crate::{errors::TenderNotInPlanning, mutations::mutate_tender_context};

#[derive(Interface)]
#[graphql(name = "DeleteTenderLineErrorInterface")]
#[graphql(field(name = "description", ty = "&str"))]
pub enum DeleteErrorInterface {
    RecordNotFound(RecordNotFound),
    RecordBelongsToAnotherStore(RecordBelongsToAnotherStore),
    TenderNotInPlanning(TenderNotInPlanning),
    DatabaseError(DatabaseError),
}

#[derive(SimpleObject)]
#[graphql(name = "DeleteTenderLineError")]
pub struct DeleteError {
    pub error: DeleteErrorInterface,
}

#[derive(Union)]
#[graphql(name = "DeleteTenderLineResponse")]
pub enum DeleteResponse {
    Error(DeleteError),
    Response(GenericDeleteResponse),
}

/// One line's result in a batch
#[derive(SimpleObject)]
#[graphql(name = "DeleteTenderLineResponseWithId")]
pub struct DeleteResponseWithId {
    pub id: String,
    pub response: DeleteResponse,
}

/// Each line is checked and deleted on its own, so one that can't be deleted leaves the rest
/// to be deleted. The lines after each deleted line are renumbered.
pub fn delete_tender_lines(
    ctx: &Context<'_>,
    store_id: &str,
    ids: Vec<String>,
) -> Result<Vec<DeleteResponseWithId>> {
    let service_context = mutate_tender_context(ctx, store_id)?;
    Ok(ctx
        .service_provider()
        .tender_line_service
        .delete_tender_lines(&service_context, store_id, ids)
        .into_iter()
        .map(|result| DeleteResponseWithId {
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
        ServiceError::TenderLineDoesNotExist => Interface::RecordNotFound(RecordNotFound),
        ServiceError::NotThisStoreTender => {
            Interface::RecordBelongsToAnotherStore(RecordBelongsToAnotherStore)
        }
        ServiceError::TenderNotInPlanning => Interface::TenderNotInPlanning(TenderNotInPlanning),
        // Kept in the line's own result, so the other lines' results still reach the caller.
        ServiceError::DatabaseError(error) => Interface::DatabaseError(DatabaseError(error)),
    }
}
