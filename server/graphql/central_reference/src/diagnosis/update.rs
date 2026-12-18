use super::{
    CentralDiagnosisCodeRequired, CentralDiagnosisDescriptionRequired, CentralDiagnosisNode,
};
use crate::validate;
use async_graphql::*;
use chrono::NaiveDate;
use graphql_core::{
    ContextExt,
    generic_inputs::NullableUpdateInput,
    simple_generic_errors::{RecordNotFound, UniqueValueKey, UniqueValueViolation},
    standard_graphql_error::StandardGraphqlError,
};
use service::{
    NullableUpdate,
    auth::Resource,
    central_records::diagnosis::{SaveDiagnosisError, UpdateDiagnosis, update_diagnosis as update},
    diagnosis::UpsertDiagnosisError,
};

/// A field left out keeps its saved value.
#[derive(InputObject)]
pub struct UpdateCentralDiagnosisInput {
    pub id: String,
    pub code: Option<String>,
    pub description: Option<String>,
    pub notes: Option<NullableUpdateInput<String>>,
    /// A diagnosis is made inactive by giving it a date that has passed.
    pub valid_till: Option<NullableUpdateInput<NaiveDate>>,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum UpdateCentralDiagnosisErrorInterface {
    DiagnosisDoesNotExist(RecordNotFound),
    CodeRequired(CentralDiagnosisCodeRequired),
    DescriptionRequired(CentralDiagnosisDescriptionRequired),
    /// Another diagnosis has the code.
    DuplicateCode(UniqueValueViolation),
}

#[derive(SimpleObject)]
pub struct UpdateCentralDiagnosisError {
    pub error: UpdateCentralDiagnosisErrorInterface,
}

#[derive(Union)]
pub enum UpdateCentralDiagnosisResponse {
    Error(UpdateCentralDiagnosisError),
    Response(CentralDiagnosisNode),
}

pub fn update_diagnosis(
    ctx: &Context<'_>,
    store_id: &str,
    input: UpdateCentralDiagnosisInput,
) -> Result<UpdateCentralDiagnosisResponse> {
    validate(ctx, Resource::MutateCentralReferenceData, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let UpdateCentralDiagnosisInput {
        id,
        code,
        description,
        notes,
        valid_till,
    } = input;
    let input = UpdateDiagnosis {
        id,
        code,
        description,
        notes: notes.map(|notes| NullableUpdate { value: notes.value }),
        valid_till: valid_till.map(|valid_till| NullableUpdate {
            value: valid_till.value,
        }),
    };
    match update(&service_context, input) {
        Ok(diagnosis) => Ok(UpdateCentralDiagnosisResponse::Response(
            CentralDiagnosisNode { diagnosis },
        )),
        Err(error) => Ok(UpdateCentralDiagnosisResponse::Error(
            UpdateCentralDiagnosisError {
                error: map_error(error)?,
            },
        )),
    }
}

fn map_error(error: SaveDiagnosisError) -> Result<UpdateCentralDiagnosisErrorInterface> {
    use StandardGraphqlError::*;
    use UpdateCentralDiagnosisErrorInterface as Out;
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        SaveDiagnosisError::DiagnosisDoesNotExist => {
            return Ok(Out::DiagnosisDoesNotExist(RecordNotFound));
        }
        SaveDiagnosisError::Rule(rule) => {
            return Ok(match rule {
                UpsertDiagnosisError::CodeRequired => {
                    Out::CodeRequired(CentralDiagnosisCodeRequired)
                }
                UpsertDiagnosisError::DescriptionRequired => {
                    Out::DescriptionRequired(CentralDiagnosisDescriptionRequired)
                }
                UpsertDiagnosisError::DuplicateCode { .. } => {
                    Out::DuplicateCode(UniqueValueViolation(UniqueValueKey::Code))
                }
            });
        }
        // An update never adds a diagnosis
        SaveDiagnosisError::DiagnosisAlreadyExists => InternalError(formatted_error),
        SaveDiagnosisError::DatabaseError(_) => InternalError(formatted_error),
    };

    Err(graphql_error.extend())
}
