use super::{
    CentralVVMStatusCodeRequired, CentralVVMStatusDescriptionRequired, CentralVVMStatusNode,
    CentralVVMStatusReasonNotFound,
};
use crate::validate;
use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{RecordAlreadyExist, UniqueValueKey, UniqueValueViolation},
    standard_graphql_error::StandardGraphqlError,
};
use service::{
    auth::Resource,
    central_records::vvm_status::{
        InsertVVMStatus, SaveVVMStatusError, insert_vvm_status as insert,
    },
    vvm::vvm_status::upsert::UpsertVVMStatusError,
};

#[derive(InputObject)]
pub struct InsertCentralVVMStatusInput {
    pub id: String,
    pub description: String,
    pub code: String,
    /// The order stock is picked in, lowest first.
    pub priority: i32,
    pub unusable: bool,
    pub reason_id: Option<String>,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum InsertCentralVVMStatusErrorInterface {
    VVMStatusAlreadyExists(RecordAlreadyExist),
    DescriptionRequired(CentralVVMStatusDescriptionRequired),
    CodeRequired(CentralVVMStatusCodeRequired),
    ReasonNotFound(CentralVVMStatusReasonNotFound),
    /// Another active VVM status has the code.
    DuplicateCode(UniqueValueViolation),
}

#[derive(SimpleObject)]
pub struct InsertCentralVVMStatusError {
    pub error: InsertCentralVVMStatusErrorInterface,
}

#[derive(Union)]
pub enum InsertCentralVVMStatusResponse {
    Error(InsertCentralVVMStatusError),
    Response(CentralVVMStatusNode),
}

pub fn insert_vvm_status(
    ctx: &Context<'_>,
    store_id: &str,
    input: InsertCentralVVMStatusInput,
) -> Result<InsertCentralVVMStatusResponse> {
    validate(ctx, Resource::MutateCentralReferenceData, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let InsertCentralVVMStatusInput {
        id,
        description,
        code,
        priority,
        unusable,
        reason_id,
    } = input;
    let input = InsertVVMStatus {
        id,
        description,
        code,
        priority,
        unusable,
        reason_id,
    };
    match insert(&service_context, input) {
        Ok(vvm_status) => Ok(InsertCentralVVMStatusResponse::Response(
            CentralVVMStatusNode { vvm_status },
        )),
        Err(error) => Ok(InsertCentralVVMStatusResponse::Error(
            InsertCentralVVMStatusError {
                error: map_error(error)?,
            },
        )),
    }
}

fn map_error(error: SaveVVMStatusError) -> Result<InsertCentralVVMStatusErrorInterface> {
    use InsertCentralVVMStatusErrorInterface as Out;
    use StandardGraphqlError::*;
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        SaveVVMStatusError::VVMStatusAlreadyExists => {
            return Ok(Out::VVMStatusAlreadyExists(RecordAlreadyExist));
        }
        SaveVVMStatusError::Rule(rule) => {
            return Ok(match rule {
                UpsertVVMStatusError::DescriptionRequired => {
                    Out::DescriptionRequired(CentralVVMStatusDescriptionRequired)
                }
                UpsertVVMStatusError::CodeRequired => {
                    Out::CodeRequired(CentralVVMStatusCodeRequired)
                }
                UpsertVVMStatusError::ReasonDoesNotExist => {
                    Out::ReasonNotFound(CentralVVMStatusReasonNotFound)
                }
                UpsertVVMStatusError::DuplicateCode { .. } => {
                    Out::DuplicateCode(UniqueValueViolation(UniqueValueKey::Code))
                }
            });
        }
        // An insert never looks for a saved VVM status
        SaveVVMStatusError::VVMStatusDoesNotExist => InternalError(formatted_error),
        SaveVVMStatusError::DatabaseError(_) => InternalError(formatted_error),
    };

    Err(graphql_error.extend())
}
