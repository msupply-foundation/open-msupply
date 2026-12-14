use super::{
    CentralDiagnosisCodeRequired, CentralDiagnosisDescriptionRequired, CentralDiagnosisNode,
};
use crate::validate;
use async_graphql::*;
use chrono::NaiveDate;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{RecordAlreadyExist, UniqueValueKey, UniqueValueViolation},
    standard_graphql_error::StandardGraphqlError,
};
use service::{
    auth::Resource,
    central_records::diagnosis::{InsertDiagnosis, SaveDiagnosisError, insert_diagnosis as insert},
    diagnosis::UpsertDiagnosisError,
};

#[derive(InputObject)]
pub struct InsertCentralDiagnosisInput {
    pub id: String,
    pub code: String,
    pub description: String,
    pub notes: Option<String>,
    /// Chosen on prescriptions until this date (not on it); none for no end.
    pub valid_till: Option<NaiveDate>,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum InsertCentralDiagnosisErrorInterface {
    DiagnosisAlreadyExists(RecordAlreadyExist),
    CodeRequired(CentralDiagnosisCodeRequired),
    DescriptionRequired(CentralDiagnosisDescriptionRequired),
    /// Another diagnosis has the code.
    DuplicateCode(UniqueValueViolation),
}

#[derive(SimpleObject)]
pub struct InsertCentralDiagnosisError {
    pub error: InsertCentralDiagnosisErrorInterface,
}

#[derive(Union)]
pub enum InsertCentralDiagnosisResponse {
    Error(InsertCentralDiagnosisError),
    Response(CentralDiagnosisNode),
}

pub fn insert_diagnosis(
    ctx: &Context<'_>,
    store_id: &str,
    input: InsertCentralDiagnosisInput,
) -> Result<InsertCentralDiagnosisResponse> {
    validate(ctx, Resource::MutateCentralReferenceData, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let InsertCentralDiagnosisInput {
        id,
        code,
        description,
        notes,
        valid_till,
    } = input;
    let input = InsertDiagnosis {
        id,
        code,
        description,
        notes,
        valid_till,
    };
    match insert(&service_context, input) {
        Ok(diagnosis) => Ok(InsertCentralDiagnosisResponse::Response(
            CentralDiagnosisNode { diagnosis },
        )),
        Err(error) => Ok(InsertCentralDiagnosisResponse::Error(
            InsertCentralDiagnosisError {
                error: map_error(error)?,
            },
        )),
    }
}

fn map_error(error: SaveDiagnosisError) -> Result<InsertCentralDiagnosisErrorInterface> {
    use InsertCentralDiagnosisErrorInterface as Out;
    use StandardGraphqlError::*;
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        SaveDiagnosisError::DiagnosisAlreadyExists => {
            return Ok(Out::DiagnosisAlreadyExists(RecordAlreadyExist));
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
        // An insert never looks for a saved diagnosis
        SaveDiagnosisError::DiagnosisDoesNotExist => InternalError(formatted_error),
        SaveDiagnosisError::DatabaseError(_) => InternalError(formatted_error),
    };

    Err(graphql_error.extend())
}
