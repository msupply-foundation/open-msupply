use super::{CentralReasonOptionNode, CentralReasonOptionReasonRequired};
use crate::validate;
use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{RecordNotFound, UniqueValueKey, UniqueValueViolation},
    standard_graphql_error::StandardGraphqlError,
};
use graphql_types::types::ReasonOptionNodeType;
use service::{
    auth::Resource,
    central_records::reason_option::{
        SaveReasonOptionError, UpdateReasonOption, update_reason_option as update,
    },
    reason_option::UpsertReasonOptionError,
};

/// A field left out keeps its saved value.
#[derive(InputObject)]
pub struct UpdateCentralReasonOptionInput {
    pub id: String,
    pub r#type: Option<ReasonOptionNodeType>,
    pub reason: Option<String>,
    /// A reason is never deleted, as remote sites can't apply a delete and history refers to it:
    /// it's made inactive.
    pub is_active: Option<bool>,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum UpdateCentralReasonOptionErrorInterface {
    ReasonOptionDoesNotExist(RecordNotFound),
    ReasonRequired(CentralReasonOptionReasonRequired),
    /// Another active reason of the type has the text.
    DuplicateReason(UniqueValueViolation),
}

#[derive(SimpleObject)]
pub struct UpdateCentralReasonOptionError {
    pub error: UpdateCentralReasonOptionErrorInterface,
}

#[derive(Union)]
pub enum UpdateCentralReasonOptionResponse {
    Error(UpdateCentralReasonOptionError),
    Response(CentralReasonOptionNode),
}

pub fn update_reason_option(
    ctx: &Context<'_>,
    store_id: &str,
    input: UpdateCentralReasonOptionInput,
) -> Result<UpdateCentralReasonOptionResponse> {
    validate(ctx, Resource::MutateCentralReferenceData, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let UpdateCentralReasonOptionInput {
        id,
        r#type,
        reason,
        is_active,
    } = input;
    let input = UpdateReasonOption {
        id,
        r#type: r#type.map(Into::into),
        reason,
        is_active,
    };
    match update(&service_context, input) {
        Ok(reason_option) => Ok(UpdateCentralReasonOptionResponse::Response(
            CentralReasonOptionNode { reason_option },
        )),
        Err(error) => Ok(UpdateCentralReasonOptionResponse::Error(
            UpdateCentralReasonOptionError {
                error: map_error(error)?,
            },
        )),
    }
}

fn map_error(error: SaveReasonOptionError) -> Result<UpdateCentralReasonOptionErrorInterface> {
    use StandardGraphqlError::*;
    use UpdateCentralReasonOptionErrorInterface as Out;
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        SaveReasonOptionError::ReasonOptionDoesNotExist => {
            return Ok(Out::ReasonOptionDoesNotExist(RecordNotFound));
        }
        SaveReasonOptionError::Rule(UpsertReasonOptionError::ReasonRequired) => {
            return Ok(Out::ReasonRequired(CentralReasonOptionReasonRequired));
        }
        SaveReasonOptionError::Rule(UpsertReasonOptionError::DuplicateReason { .. }) => {
            return Ok(Out::DuplicateReason(UniqueValueViolation(
                UniqueValueKey::Name,
            )));
        }
        // An update never adds a reason
        SaveReasonOptionError::ReasonOptionAlreadyExists => InternalError(formatted_error),
        SaveReasonOptionError::DatabaseError(_) => InternalError(formatted_error),
    };

    Err(graphql_error.extend())
}
