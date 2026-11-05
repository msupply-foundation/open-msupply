use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{RecordBelongsToAnotherStore, RecordNotFound},
    standard_graphql_error::{
        StandardGraphqlError::{self, InternalError},
        validate_auth,
    },
};
use graphql_types::types::DeleteResponse as GenericDeleteResponse;
use repository::{
    StorageConnection, SyncFileReferenceRow, SyncFileReferenceRowRepository,
    TenderDocumentRowRepository,
};
use service::{
    auth::{Resource, ResourceAccessRequest},
    tender_document::{
        RemoveTenderDocumentVersionError as ServiceError,
        RemoveTenderDocumentVersionInput as ServiceInput, TENDER_DOCUMENT_TABLE_NAME,
        TenderDocumentOwnerKind, purpose_owner_kind,
    },
};

use super::mutate_tender_context;
use crate::errors::{DocumentsForSuppliersLocked, TenderIsFinalised};

#[derive(InputObject)]
#[graphql(name = "RemoveTenderDocumentVersionInput")]
pub struct RemoveDocumentVersionInput {
    /// The version's file reference id
    pub id: String,
}

#[derive(Interface)]
#[graphql(name = "RemoveTenderDocumentVersionErrorInterface")]
#[graphql(field(name = "description", ty = "&str"))]
pub enum RemoveDocumentVersionErrorInterface {
    RecordNotFound(RecordNotFound),
    RecordBelongsToAnotherStore(RecordBelongsToAnotherStore),
    TenderIsFinalised(TenderIsFinalised),
    DocumentsForSuppliersLocked(DocumentsForSuppliersLocked),
}

#[derive(SimpleObject)]
#[graphql(name = "RemoveTenderDocumentVersionError")]
pub struct RemoveDocumentVersionError {
    pub error: RemoveDocumentVersionErrorInterface,
}

#[derive(Union)]
#[graphql(name = "RemoveTenderDocumentVersionResponse")]
pub enum RemoveDocumentVersionResponse {
    Error(RemoveDocumentVersionError),
    /// The removed version's id
    Response(GenericDeleteResponse),
}

/// Hides the version from the tender; its file is kept. A contract record's documents also need
/// the "see commercially sensitive contracts" permission.
pub fn remove_tender_document_version(
    ctx: &Context<'_>,
    store_id: &str,
    input: RemoveDocumentVersionInput,
) -> Result<RemoveDocumentVersionResponse> {
    let service_context = mutate_tender_context(ctx, store_id)?;

    if is_contract_document_version(&service_context.connection, &input.id)
        .map_err(StandardGraphqlError::from_repository_error)?
    {
        validate_auth(
            ctx,
            &ResourceAccessRequest {
                resource: Resource::QueryTenderContract,
                store_id: Some(store_id.to_string()),
                require_central_standalone: false,
            },
        )?;
    }

    map_response(
        ctx.service_provider()
            .tender_document_service
            .remove_tender_document_version(
                &service_context,
                store_id,
                ServiceInput { id: input.id },
            ),
    )
}

/// Whether the file reference is a version of a contract record's document.
fn is_contract_document_version(
    connection: &StorageConnection,
    id: &str,
) -> Result<bool, repository::RepositoryError> {
    let Some(version) = SyncFileReferenceRowRepository::new(connection)
        .find_one_by_id(id)?
        .filter(|version| version.table_name == TENDER_DOCUMENT_TABLE_NAME)
    else {
        return Ok(false);
    };
    Ok(TenderDocumentRowRepository::new(connection)
        .find_one_by_id(&version.record_id)?
        .is_some_and(|document| {
            purpose_owner_kind(document.purpose) == TenderDocumentOwnerKind::Contract
        }))
}

fn map_response(
    from: Result<SyncFileReferenceRow, ServiceError>,
) -> Result<RemoveDocumentVersionResponse> {
    match from {
        Ok(version) => Ok(RemoveDocumentVersionResponse::Response(
            GenericDeleteResponse(version.id),
        )),
        Err(error) => Ok(RemoveDocumentVersionResponse::Error(
            RemoveDocumentVersionError {
                error: map_error(error)?,
            },
        )),
    }
}

fn map_error(error: ServiceError) -> Result<RemoveDocumentVersionErrorInterface> {
    use RemoveDocumentVersionErrorInterface as Interface;
    let formatted_error = format!("{error:#?}");

    let structured = match error {
        ServiceError::VersionDoesNotExist => Interface::RecordNotFound(RecordNotFound),
        ServiceError::NotThisStoreTender => {
            Interface::RecordBelongsToAnotherStore(RecordBelongsToAnotherStore)
        }
        ServiceError::TenderIsFinalised => Interface::TenderIsFinalised(TenderIsFinalised),
        ServiceError::DocumentsForSuppliersLocked => {
            Interface::DocumentsForSuppliersLocked(DocumentsForSuppliersLocked)
        }
        ServiceError::DatabaseError(_) => return Err(InternalError(formatted_error).extend()),
    };

    Ok(structured)
}
