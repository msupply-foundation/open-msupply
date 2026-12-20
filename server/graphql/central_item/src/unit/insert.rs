use super::CentralUnitNode;
use crate::validate;
use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{RecordAlreadyExist, UniqueValueKey, UniqueValueViolation},
    standard_graphql_error::StandardGraphqlError,
};
use service::{
    auth::Resource,
    central_records::unit::{InsertUnit, SaveUnitError, insert_unit as insert},
    unit::UpsertUnitError,
};

#[derive(InputObject)]
pub struct InsertCentralUnitInput {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    /// Where the unit sorts in lists, lowest first.
    pub index: i32,
}

pub struct CentralUnitNameRequired;
#[Object]
impl CentralUnitNameRequired {
    pub async fn description(&self) -> &str {
        "A unit needs a name"
    }
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum InsertCentralUnitErrorInterface {
    UnitAlreadyExists(RecordAlreadyExist),
    NameRequired(CentralUnitNameRequired),
    /// Another active unit has the name.
    DuplicateName(UniqueValueViolation),
}

#[derive(SimpleObject)]
pub struct InsertCentralUnitError {
    pub error: InsertCentralUnitErrorInterface,
}

#[derive(Union)]
pub enum InsertCentralUnitResponse {
    Error(InsertCentralUnitError),
    Response(CentralUnitNode),
}

pub fn insert_unit(
    ctx: &Context<'_>,
    store_id: &str,
    input: InsertCentralUnitInput,
) -> Result<InsertCentralUnitResponse> {
    validate(ctx, Resource::MutateCentralItems, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let InsertCentralUnitInput {
        id,
        name,
        description,
        index,
    } = input;
    let input = InsertUnit {
        id,
        name,
        description,
        index,
    };
    match insert(&service_context, input) {
        Ok(unit) => Ok(InsertCentralUnitResponse::Response(CentralUnitNode {
            unit,
        })),
        Err(error) => Ok(InsertCentralUnitResponse::Error(InsertCentralUnitError {
            error: map_error(error)?,
        })),
    }
}

fn map_error(error: SaveUnitError) -> Result<InsertCentralUnitErrorInterface> {
    use InsertCentralUnitErrorInterface as Out;
    use StandardGraphqlError::*;
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        SaveUnitError::UnitAlreadyExists => return Ok(Out::UnitAlreadyExists(RecordAlreadyExist)),
        SaveUnitError::Rule(UpsertUnitError::NameRequired) => {
            return Ok(Out::NameRequired(CentralUnitNameRequired));
        }
        SaveUnitError::Rule(UpsertUnitError::DuplicateName { .. }) => {
            return Ok(Out::DuplicateName(UniqueValueViolation(
                UniqueValueKey::Name,
            )));
        }
        // An insert never looks for a saved unit
        SaveUnitError::UnitDoesNotExist => InternalError(formatted_error),
        SaveUnitError::DatabaseError(_) => InternalError(formatted_error),
    };

    Err(graphql_error.extend())
}
