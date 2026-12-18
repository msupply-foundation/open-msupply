use crate::validate;
use async_graphql::*;
use graphql_core::{
    ContextExt, simple_generic_errors::RecordNotFound, standard_graphql_error::StandardGraphqlError,
};
use graphql_types::types::DeleteResponse;
use repository::LocationTypeUser;
use service::{
    auth::Resource,
    central_records::location_type::{RemoveLocationTypeError, delete_location_type as delete},
};

/// Something refers to the location type, so it can't be deleted.
pub struct CentralLocationTypeInUse(pub LocationTypeUser);
#[Object]
impl CentralLocationTypeInUse {
    pub async fn description(&self) -> &str {
        match self.0 {
            LocationTypeUser::Location => "A location has this location type",
            LocationTypeUser::Item => "An item is restricted to this location type",
            LocationTypeUser::ItemVariant => "An item variant has this location type",
            LocationTypeUser::RequisitionLine => "A requisition line asks for this location type",
        }
    }
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum DeleteCentralLocationTypeErrorInterface {
    LocationTypeDoesNotExist(RecordNotFound),
    InUse(CentralLocationTypeInUse),
}

#[derive(SimpleObject)]
pub struct DeleteCentralLocationTypeError {
    pub error: DeleteCentralLocationTypeErrorInterface,
}

#[derive(Union)]
pub enum DeleteCentralLocationTypeResponse {
    Error(DeleteCentralLocationTypeError),
    Response(DeleteResponse),
}

pub fn delete_location_type(
    ctx: &Context<'_>,
    store_id: &str,
    id: &str,
) -> Result<DeleteCentralLocationTypeResponse> {
    validate(ctx, Resource::MutateCentralReferenceData, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    match delete(&service_context, id) {
        Ok(id) => Ok(DeleteCentralLocationTypeResponse::Response(DeleteResponse(
            id,
        ))),
        Err(error) => Ok(DeleteCentralLocationTypeResponse::Error(
            DeleteCentralLocationTypeError {
                error: map_error(error)?,
            },
        )),
    }
}

fn map_error(error: RemoveLocationTypeError) -> Result<DeleteCentralLocationTypeErrorInterface> {
    use DeleteCentralLocationTypeErrorInterface as Out;
    let formatted_error = format!("{error:#?}");

    match error {
        RemoveLocationTypeError::LocationTypeDoesNotExist => {
            Ok(Out::LocationTypeDoesNotExist(RecordNotFound))
        }
        RemoveLocationTypeError::InUse(user) => Ok(Out::InUse(CentralLocationTypeInUse(user))),
        RemoveLocationTypeError::DatabaseError(_) => {
            Err(StandardGraphqlError::InternalError(formatted_error).extend())
        }
    }
}
