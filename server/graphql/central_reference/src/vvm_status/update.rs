use super::{
    CentralVVMStatusCodeRequired, CentralVVMStatusDescriptionRequired, CentralVVMStatusNode,
    CentralVVMStatusReasonNotFound,
};
use crate::validate;
use async_graphql::*;
use graphql_core::{
    ContextExt,
    generic_inputs::NullableUpdateInput,
    simple_generic_errors::{RecordNotFound, UniqueValueKey, UniqueValueViolation},
    standard_graphql_error::StandardGraphqlError,
};
use service::{
    NullableUpdate,
    auth::Resource,
    central_records::vvm_status::{
        SaveVVMStatusError, UpdateVVMStatus, update_vvm_status as update,
    },
    vvm::vvm_status::upsert::UpsertVVMStatusError,
};

/// A field left out keeps its saved value.
#[derive(InputObject)]
pub struct UpdateCentralVVMStatusInput {
    pub id: String,
    pub description: Option<String>,
    pub code: Option<String>,
    pub priority: Option<i32>,
    pub unusable: Option<bool>,
    pub reason_id: Option<NullableUpdateInput<String>>,
    /// A VVM status is never deleted, as stock and its history refer to it: it's made inactive.
    pub is_active: Option<bool>,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum UpdateCentralVVMStatusErrorInterface {
    VVMStatusDoesNotExist(RecordNotFound),
    DescriptionRequired(CentralVVMStatusDescriptionRequired),
    CodeRequired(CentralVVMStatusCodeRequired),
    ReasonNotFound(CentralVVMStatusReasonNotFound),
    /// Another active VVM status has the code.
    DuplicateCode(UniqueValueViolation),
}

#[derive(SimpleObject)]
pub struct UpdateCentralVVMStatusError {
    pub error: UpdateCentralVVMStatusErrorInterface,
}

#[derive(Union)]
pub enum UpdateCentralVVMStatusResponse {
    Error(UpdateCentralVVMStatusError),
    Response(CentralVVMStatusNode),
}

pub fn update_vvm_status(
    ctx: &Context<'_>,
    store_id: &str,
    input: UpdateCentralVVMStatusInput,
) -> Result<UpdateCentralVVMStatusResponse> {
    validate(ctx, Resource::MutateCentralReferenceData, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let UpdateCentralVVMStatusInput {
        id,
        description,
        code,
        priority,
        unusable,
        reason_id,
        is_active,
    } = input;
    let input = UpdateVVMStatus {
        id,
        description,
        code,
        priority,
        unusable,
        reason_id: reason_id.map(|reason_id| NullableUpdate {
            value: reason_id.value,
        }),
        is_active,
    };
    match update(&service_context, input) {
        Ok(vvm_status) => Ok(UpdateCentralVVMStatusResponse::Response(
            CentralVVMStatusNode { vvm_status },
        )),
        Err(error) => Ok(UpdateCentralVVMStatusResponse::Error(
            UpdateCentralVVMStatusError {
                error: map_error(error)?,
            },
        )),
    }
}

fn map_error(error: SaveVVMStatusError) -> Result<UpdateCentralVVMStatusErrorInterface> {
    use StandardGraphqlError::*;
    use UpdateCentralVVMStatusErrorInterface as Out;
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        SaveVVMStatusError::VVMStatusDoesNotExist => {
            return Ok(Out::VVMStatusDoesNotExist(RecordNotFound));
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
        // An update never adds a VVM status
        SaveVVMStatusError::VVMStatusAlreadyExists => InternalError(formatted_error),
        SaveVVMStatusError::DatabaseError(_) => InternalError(formatted_error),
    };

    Err(graphql_error.extend())
}
