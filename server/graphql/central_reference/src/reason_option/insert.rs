use super::{CentralReasonOptionNode, CentralReasonOptionReasonRequired};
use crate::validate;
use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{RecordAlreadyExist, UniqueValueKey, UniqueValueViolation},
    standard_graphql_error::StandardGraphqlError,
};
use graphql_types::types::ReasonOptionNodeType;
use service::{
    auth::Resource,
    central_records::reason_option::{
        InsertReasonOption, SaveReasonOptionError, insert_reason_option as insert,
    },
    reason_option::UpsertReasonOptionError,
};

#[derive(InputObject)]
pub struct InsertCentralReasonOptionInput {
    pub id: String,
    pub r#type: ReasonOptionNodeType,
    pub reason: String,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum InsertCentralReasonOptionErrorInterface {
    ReasonOptionAlreadyExists(RecordAlreadyExist),
    ReasonRequired(CentralReasonOptionReasonRequired),
    /// Another active reason of the type has the text.
    DuplicateReason(UniqueValueViolation),
}

#[derive(SimpleObject)]
pub struct InsertCentralReasonOptionError {
    pub error: InsertCentralReasonOptionErrorInterface,
}

#[derive(Union)]
pub enum InsertCentralReasonOptionResponse {
    Error(InsertCentralReasonOptionError),
    Response(CentralReasonOptionNode),
}

pub fn insert_reason_option(
    ctx: &Context<'_>,
    store_id: &str,
    input: InsertCentralReasonOptionInput,
) -> Result<InsertCentralReasonOptionResponse> {
    validate(ctx, Resource::MutateCentralReferenceData, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let InsertCentralReasonOptionInput { id, r#type, reason } = input;
    let input = InsertReasonOption {
        id,
        r#type: r#type.into(),
        reason,
    };
    match insert(&service_context, input) {
        Ok(reason_option) => Ok(InsertCentralReasonOptionResponse::Response(
            CentralReasonOptionNode { reason_option },
        )),
        Err(error) => Ok(InsertCentralReasonOptionResponse::Error(
            InsertCentralReasonOptionError {
                error: map_error(error)?,
            },
        )),
    }
}

fn map_error(error: SaveReasonOptionError) -> Result<InsertCentralReasonOptionErrorInterface> {
    use InsertCentralReasonOptionErrorInterface as Out;
    use StandardGraphqlError::*;
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        SaveReasonOptionError::ReasonOptionAlreadyExists => {
            return Ok(Out::ReasonOptionAlreadyExists(RecordAlreadyExist));
        }
        SaveReasonOptionError::Rule(UpsertReasonOptionError::ReasonRequired) => {
            return Ok(Out::ReasonRequired(CentralReasonOptionReasonRequired));
        }
        SaveReasonOptionError::Rule(UpsertReasonOptionError::DuplicateReason { .. }) => {
            return Ok(Out::DuplicateReason(UniqueValueViolation(
                UniqueValueKey::Name,
            )));
        }
        // An insert never looks for a saved reason
        SaveReasonOptionError::ReasonOptionDoesNotExist => InternalError(formatted_error),
        SaveReasonOptionError::DatabaseError(_) => InternalError(formatted_error),
    };

    Err(graphql_error.extend())
}
