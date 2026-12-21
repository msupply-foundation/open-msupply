use super::{
    CentralLocationTypeCodeRequired, CentralLocationTypeMaxBelowMin,
    CentralLocationTypeNameRequired, CentralLocationTypeNode,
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
    central_records::location_type::{
        InsertLocationType, SaveLocationTypeError, insert_location_type as insert,
    },
    location_type::UpsertLocationTypeError,
};

#[derive(InputObject)]
pub struct InsertCentralLocationTypeInput {
    pub id: String,
    pub code: String,
    pub name: String,
    pub min_temperature: f64,
    pub max_temperature: f64,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum InsertCentralLocationTypeErrorInterface {
    LocationTypeAlreadyExists(RecordAlreadyExist),
    CodeRequired(CentralLocationTypeCodeRequired),
    NameRequired(CentralLocationTypeNameRequired),
    MaxBelowMin(CentralLocationTypeMaxBelowMin),
    /// Another location type has the code.
    DuplicateCode(UniqueValueViolation),
}

#[derive(SimpleObject)]
pub struct InsertCentralLocationTypeError {
    pub error: InsertCentralLocationTypeErrorInterface,
}

#[derive(Union)]
pub enum InsertCentralLocationTypeResponse {
    Error(InsertCentralLocationTypeError),
    Response(CentralLocationTypeNode),
}

pub fn insert_location_type(
    ctx: &Context<'_>,
    store_id: &str,
    input: InsertCentralLocationTypeInput,
) -> Result<InsertCentralLocationTypeResponse> {
    validate(ctx, Resource::MutateCentralReferenceData, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let InsertCentralLocationTypeInput {
        id,
        code,
        name,
        min_temperature,
        max_temperature,
    } = input;
    let input = InsertLocationType {
        id,
        code,
        name,
        min_temperature,
        max_temperature,
    };
    match insert(&service_context, input) {
        Ok(location_type) => Ok(InsertCentralLocationTypeResponse::Response(
            CentralLocationTypeNode { location_type },
        )),
        Err(error) => Ok(InsertCentralLocationTypeResponse::Error(
            InsertCentralLocationTypeError {
                error: map_error(error)?,
            },
        )),
    }
}

fn map_error(error: SaveLocationTypeError) -> Result<InsertCentralLocationTypeErrorInterface> {
    use InsertCentralLocationTypeErrorInterface as Out;
    use StandardGraphqlError::*;
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        SaveLocationTypeError::LocationTypeAlreadyExists => {
            return Ok(Out::LocationTypeAlreadyExists(RecordAlreadyExist));
        }
        SaveLocationTypeError::Rule(rule) => {
            return Ok(match rule {
                UpsertLocationTypeError::CodeRequired => {
                    Out::CodeRequired(CentralLocationTypeCodeRequired)
                }
                UpsertLocationTypeError::NameRequired => {
                    Out::NameRequired(CentralLocationTypeNameRequired)
                }
                UpsertLocationTypeError::MaxBelowMin => {
                    Out::MaxBelowMin(CentralLocationTypeMaxBelowMin)
                }
                UpsertLocationTypeError::DuplicateCode { .. } => {
                    Out::DuplicateCode(UniqueValueViolation(UniqueValueKey::Code))
                }
            });
        }
        // An insert never looks for a saved location type
        SaveLocationTypeError::LocationTypeDoesNotExist => InternalError(formatted_error),
        SaveLocationTypeError::DatabaseError(_) => InternalError(formatted_error),
    };

    Err(graphql_error.extend())
}
