use crate::validate;
use async_graphql::*;
use graphql_core::{
    ContextExt, simple_generic_errors::RecordNotFound, standard_graphql_error::StandardGraphqlError,
};
use graphql_types::types::DeleteResponse;
use repository::DiagnosisUser;
use service::{
    auth::Resource,
    central_records::diagnosis::{RemoveDiagnosisError, delete_diagnosis as delete},
};

/// A prescription or prescription request refers to the diagnosis, so it can't be deleted. It
/// can be ended with validTill instead.
pub struct CentralDiagnosisInUse(pub DiagnosisUser);
#[Object]
impl CentralDiagnosisInUse {
    pub async fn description(&self) -> &str {
        match self.0 {
            DiagnosisUser::Invoice => {
                "A prescription has this diagnosis. End it with a valid-till date instead"
            }
            DiagnosisUser::PrescriptionRequest => {
                "A prescription request has this diagnosis. End it with a valid-till date instead"
            }
        }
    }
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum DeleteCentralDiagnosisErrorInterface {
    DiagnosisDoesNotExist(RecordNotFound),
    InUse(CentralDiagnosisInUse),
}

#[derive(SimpleObject)]
pub struct DeleteCentralDiagnosisError {
    pub error: DeleteCentralDiagnosisErrorInterface,
}

#[derive(Union)]
pub enum DeleteCentralDiagnosisResponse {
    Error(DeleteCentralDiagnosisError),
    Response(DeleteResponse),
}

pub fn delete_diagnosis(
    ctx: &Context<'_>,
    store_id: &str,
    id: &str,
) -> Result<DeleteCentralDiagnosisResponse> {
    validate(ctx, Resource::MutateCentralReferenceData, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    match delete(&service_context, id) {
        Ok(id) => Ok(DeleteCentralDiagnosisResponse::Response(DeleteResponse(id))),
        Err(error) => Ok(DeleteCentralDiagnosisResponse::Error(
            DeleteCentralDiagnosisError {
                error: map_error(error)?,
            },
        )),
    }
}

fn map_error(error: RemoveDiagnosisError) -> Result<DeleteCentralDiagnosisErrorInterface> {
    use DeleteCentralDiagnosisErrorInterface as Out;
    let formatted_error = format!("{error:#?}");

    match error {
        RemoveDiagnosisError::DiagnosisDoesNotExist => {
            Ok(Out::DiagnosisDoesNotExist(RecordNotFound))
        }
        RemoveDiagnosisError::InUse(user) => Ok(Out::InUse(CentralDiagnosisInUse(user))),
        RemoveDiagnosisError::DatabaseError(_) => {
            Err(StandardGraphqlError::InternalError(formatted_error).extend())
        }
    }
}
