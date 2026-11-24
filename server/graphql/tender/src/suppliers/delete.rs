use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{DatabaseError, RecordBelongsToAnotherStore, RecordNotFound},
};
use graphql_types::types::DeleteResponse as GenericDeleteResponse;
use service::tender_supplier::DeleteTenderSupplierError as ServiceError;

use super::errors::{TenderSupplierAddedByHsh, TenderSupplierHasQuotes};
use crate::{
    errors::{TenderIsFinalised, TenderUploadedToHsh},
    mutations::mutate_tender_context,
};

#[derive(Interface)]
#[graphql(field(name = "description", ty = "&str"))]
pub enum DeleteTenderSupplierErrorInterface {
    RecordNotFound(RecordNotFound),
    RecordBelongsToAnotherStore(RecordBelongsToAnotherStore),
    TenderIsFinalised(TenderIsFinalised),
    TenderUploadedToHsh(TenderUploadedToHsh),
    TenderSupplierAddedByHsh(TenderSupplierAddedByHsh),
    TenderSupplierHasQuotes(TenderSupplierHasQuotes),
    DatabaseError(DatabaseError),
}

#[derive(SimpleObject)]
pub struct DeleteTenderSupplierError {
    pub error: DeleteTenderSupplierErrorInterface,
}

#[derive(Union)]
pub enum DeleteTenderSupplierResponse {
    Error(DeleteTenderSupplierError),
    Response(GenericDeleteResponse),
}

/// One invited supplier's result, each removed on its own
#[derive(SimpleObject)]
pub struct DeleteTenderSupplierResponseWithId {
    pub id: String,
    pub response: DeleteTenderSupplierResponse,
}

pub fn delete_tender_suppliers(
    ctx: &Context<'_>,
    store_id: &str,
    ids: Vec<String>,
) -> Result<Vec<DeleteTenderSupplierResponseWithId>> {
    let service_context = mutate_tender_context(ctx, store_id)?;
    Ok(ctx
        .service_provider()
        .tender_supplier_service
        .delete_tender_suppliers(&service_context, store_id, ids)
        .into_iter()
        .map(|result| DeleteTenderSupplierResponseWithId {
            id: result.input,
            response: map_response(result.result),
        })
        .collect())
}

fn map_response(from: Result<String, ServiceError>) -> DeleteTenderSupplierResponse {
    match from {
        Ok(id) => DeleteTenderSupplierResponse::Response(GenericDeleteResponse(id)),
        Err(error) => DeleteTenderSupplierResponse::Error(DeleteTenderSupplierError {
            error: map_error(error),
        }),
    }
}

fn map_error(error: ServiceError) -> DeleteTenderSupplierErrorInterface {
    use DeleteTenderSupplierErrorInterface as Interface;
    match error {
        ServiceError::TenderSupplierDoesNotExist => Interface::RecordNotFound(RecordNotFound),
        ServiceError::NotThisStoreTender => {
            Interface::RecordBelongsToAnotherStore(RecordBelongsToAnotherStore)
        }
        ServiceError::TenderIsFinalised => Interface::TenderIsFinalised(TenderIsFinalised),
        ServiceError::TenderUploadedToHsh => Interface::TenderUploadedToHsh(TenderUploadedToHsh),
        ServiceError::SupplierAddedByHsh => {
            Interface::TenderSupplierAddedByHsh(TenderSupplierAddedByHsh)
        }
        ServiceError::SupplierHasQuotes => {
            Interface::TenderSupplierHasQuotes(TenderSupplierHasQuotes)
        }
        // Kept in the supplier's own result, so the other suppliers' results still reach the
        // caller.
        ServiceError::DatabaseError(error) => Interface::DatabaseError(DatabaseError(error)),
    }
}
