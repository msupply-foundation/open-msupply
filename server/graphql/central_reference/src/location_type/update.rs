use super::{
    CentralLocationTypeCodeRequired, CentralLocationTypeMaxBelowMin,
    CentralLocationTypeNameRequired, CentralLocationTypeNode,
};
use crate::validate;
use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{RecordNotFound, UniqueValueKey, UniqueValueViolation},
    standard_graphql_error::StandardGraphqlError,
};
use service::{
    auth::Resource,
    central_records::location_type::{
        SaveLocationTypeError, UpdateLocationType, update_location_type as update,
    },
    location_type::UpsertLocationTypeError,
};

/// A field left out keeps its saved value.
#[derive(InputObject)]
pub struct UpdateCentralLocationTypeInput {
    pub id: String,
    pub code: Option<String>,
    pub name: Option<String>,
    pub min_temperature: Option<f64>,
    pub max_temperature: Option<f64>,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum UpdateCentralLocationTypeErrorInterface {
    LocationTypeDoesNotExist(RecordNotFound),
    CodeRequired(CentralLocationTypeCodeRequired),
    NameRequired(CentralLocationTypeNameRequired),
    MaxBelowMin(CentralLocationTypeMaxBelowMin),
    /// Another location type has the code.
    DuplicateCode(UniqueValueViolation),
}

#[derive(SimpleObject)]
pub struct UpdateCentralLocationTypeError {
    pub error: UpdateCentralLocationTypeErrorInterface,
}

#[derive(Union)]
pub enum UpdateCentralLocationTypeResponse {
    Error(UpdateCentralLocationTypeError),
    Response(CentralLocationTypeNode),
}

pub fn update_location_type(
    ctx: &Context<'_>,
    store_id: &str,
    input: UpdateCentralLocationTypeInput,
) -> Result<UpdateCentralLocationTypeResponse> {
    validate(ctx, Resource::MutateCentralReferenceData, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let UpdateCentralLocationTypeInput {
        id,
        code,
        name,
        min_temperature,
        max_temperature,
    } = input;
    let input = UpdateLocationType {
        id,
        code,
        name,
        min_temperature,
        max_temperature,
    };
    match update(&service_context, input) {
        Ok(location_type) => Ok(UpdateCentralLocationTypeResponse::Response(
            CentralLocationTypeNode { location_type },
        )),
        Err(error) => Ok(UpdateCentralLocationTypeResponse::Error(
            UpdateCentralLocationTypeError {
                error: map_error(error)?,
            },
        )),
    }
}

fn map_error(error: SaveLocationTypeError) -> Result<UpdateCentralLocationTypeErrorInterface> {
    use StandardGraphqlError::*;
    use UpdateCentralLocationTypeErrorInterface as Out;
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        SaveLocationTypeError::LocationTypeDoesNotExist => {
            return Ok(Out::LocationTypeDoesNotExist(RecordNotFound));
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
        // An update never adds a location type
        SaveLocationTypeError::LocationTypeAlreadyExists => InternalError(formatted_error),
        SaveLocationTypeError::DatabaseError(_) => InternalError(formatted_error),
    };

    Err(graphql_error.extend())
}
