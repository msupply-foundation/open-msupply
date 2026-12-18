use crate::validate;
use async_graphql::*;
use graphql_core::{
    ContextExt, simple_generic_errors::RecordNotFound, standard_graphql_error::StandardGraphqlError,
};
use graphql_types::types::DeleteResponse;
use service::{
    auth::Resource,
    central_records::abbreviation::{DeleteAbbreviationError, delete_abbreviation as delete},
};

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum DeleteCentralAbbreviationErrorInterface {
    AbbreviationDoesNotExist(RecordNotFound),
}

#[derive(SimpleObject)]
pub struct DeleteCentralAbbreviationError {
    pub error: DeleteCentralAbbreviationErrorInterface,
}

#[derive(Union)]
pub enum DeleteCentralAbbreviationResponse {
    Error(DeleteCentralAbbreviationError),
    Response(DeleteResponse),
}

pub fn delete_abbreviation(
    ctx: &Context<'_>,
    store_id: &str,
    id: &str,
) -> Result<DeleteCentralAbbreviationResponse> {
    validate(ctx, Resource::MutateCentralReferenceData, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    match delete(&service_context, id) {
        Ok(id) => Ok(DeleteCentralAbbreviationResponse::Response(DeleteResponse(
            id,
        ))),
        Err(DeleteAbbreviationError::AbbreviationDoesNotExist) => Ok(
            DeleteCentralAbbreviationResponse::Error(DeleteCentralAbbreviationError {
                error: DeleteCentralAbbreviationErrorInterface::AbbreviationDoesNotExist(
                    RecordNotFound,
                ),
            }),
        ),
        Err(error @ DeleteAbbreviationError::DatabaseError(_)) => {
            Err(StandardGraphqlError::InternalError(format!("{error:#?}")).extend())
        }
    }
}
