use super::{CentralUnitNameRequired, CentralUnitNode};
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
    central_records::unit::{SaveUnitError, UpdateUnit, update_unit as update},
    unit::UpsertUnitError,
};

/// A field left out keeps its saved value.
#[derive(InputObject)]
pub struct UpdateCentralUnitInput {
    pub id: String,
    pub name: Option<String>,
    pub description: Option<NullableUpdateInput<String>>,
    pub index: Option<i32>,
    /// A unit is never deleted, as items and history refer to it: it's made inactive.
    pub is_active: Option<bool>,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum UpdateCentralUnitErrorInterface {
    UnitDoesNotExist(RecordNotFound),
    NameRequired(CentralUnitNameRequired),
    /// Another active unit has the name.
    DuplicateName(UniqueValueViolation),
}

#[derive(SimpleObject)]
pub struct UpdateCentralUnitError {
    pub error: UpdateCentralUnitErrorInterface,
}

#[derive(Union)]
pub enum UpdateCentralUnitResponse {
    Error(UpdateCentralUnitError),
    Response(CentralUnitNode),
}

pub fn update_unit(
    ctx: &Context<'_>,
    store_id: &str,
    input: UpdateCentralUnitInput,
) -> Result<UpdateCentralUnitResponse> {
    validate(ctx, Resource::MutateCentralItems, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let UpdateCentralUnitInput {
        id,
        name,
        description,
        index,
        is_active,
    } = input;
    let input = UpdateUnit {
        id,
        name,
        description: description.map(|description| NullableUpdate {
            value: description.value,
        }),
        index,
        is_active,
    };
    match update(&service_context, input) {
        Ok(unit) => Ok(UpdateCentralUnitResponse::Response(CentralUnitNode {
            unit,
        })),
        Err(error) => Ok(UpdateCentralUnitResponse::Error(UpdateCentralUnitError {
            error: map_error(error)?,
        })),
    }
}

fn map_error(error: SaveUnitError) -> Result<UpdateCentralUnitErrorInterface> {
    use StandardGraphqlError::*;
    use UpdateCentralUnitErrorInterface as Out;
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        SaveUnitError::UnitDoesNotExist => return Ok(Out::UnitDoesNotExist(RecordNotFound)),
        SaveUnitError::Rule(UpsertUnitError::NameRequired) => {
            return Ok(Out::NameRequired(CentralUnitNameRequired));
        }
        SaveUnitError::Rule(UpsertUnitError::DuplicateName { .. }) => {
            return Ok(Out::DuplicateName(UniqueValueViolation(
                UniqueValueKey::Name,
            )));
        }
        // An update never adds a unit
        SaveUnitError::UnitAlreadyExists => InternalError(formatted_error),
        SaveUnitError::DatabaseError(_) => InternalError(formatted_error),
    };

    Err(graphql_error.extend())
}
