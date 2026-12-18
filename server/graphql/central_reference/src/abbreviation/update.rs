use super::{
    CentralAbbreviationExpansionRequired, CentralAbbreviationNode, CentralAbbreviationTextRequired,
};
use crate::validate;
use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{RecordNotFound, UniqueValueKey, UniqueValueViolation},
    standard_graphql_error::StandardGraphqlError,
};
use service::{
    abbreviation::UpsertAbbreviationError,
    auth::Resource,
    central_records::abbreviation::{
        SaveAbbreviationError, UpdateAbbreviation, update_abbreviation as update,
    },
};

/// A field left out keeps its saved value.
#[derive(InputObject)]
pub struct UpdateCentralAbbreviationInput {
    pub id: String,
    pub text: Option<String>,
    pub expansion: Option<String>,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum UpdateCentralAbbreviationErrorInterface {
    AbbreviationDoesNotExist(RecordNotFound),
    TextRequired(CentralAbbreviationTextRequired),
    ExpansionRequired(CentralAbbreviationExpansionRequired),
    /// Another abbreviation has the text, whatever its letter case.
    DuplicateText(UniqueValueViolation),
}

#[derive(SimpleObject)]
pub struct UpdateCentralAbbreviationError {
    pub error: UpdateCentralAbbreviationErrorInterface,
}

#[derive(Union)]
pub enum UpdateCentralAbbreviationResponse {
    Error(UpdateCentralAbbreviationError),
    Response(CentralAbbreviationNode),
}

pub fn update_abbreviation(
    ctx: &Context<'_>,
    store_id: &str,
    input: UpdateCentralAbbreviationInput,
) -> Result<UpdateCentralAbbreviationResponse> {
    validate(ctx, Resource::MutateCentralReferenceData, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let UpdateCentralAbbreviationInput {
        id,
        text,
        expansion,
    } = input;
    let input = UpdateAbbreviation {
        id,
        text,
        expansion,
    };
    match update(&service_context, input) {
        Ok(abbreviation) => Ok(UpdateCentralAbbreviationResponse::Response(
            CentralAbbreviationNode { abbreviation },
        )),
        Err(error) => Ok(UpdateCentralAbbreviationResponse::Error(
            UpdateCentralAbbreviationError {
                error: map_error(error)?,
            },
        )),
    }
}

fn map_error(error: SaveAbbreviationError) -> Result<UpdateCentralAbbreviationErrorInterface> {
    use StandardGraphqlError::*;
    use UpdateCentralAbbreviationErrorInterface as Out;
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        SaveAbbreviationError::AbbreviationDoesNotExist => {
            return Ok(Out::AbbreviationDoesNotExist(RecordNotFound));
        }
        SaveAbbreviationError::Rule(rule) => {
            return Ok(match rule {
                UpsertAbbreviationError::TextRequired => {
                    Out::TextRequired(CentralAbbreviationTextRequired)
                }
                UpsertAbbreviationError::ExpansionRequired => {
                    Out::ExpansionRequired(CentralAbbreviationExpansionRequired)
                }
                UpsertAbbreviationError::DuplicateText { .. } => {
                    Out::DuplicateText(UniqueValueViolation(UniqueValueKey::Code))
                }
            });
        }
        // An update never adds an abbreviation
        SaveAbbreviationError::AbbreviationAlreadyExists => InternalError(formatted_error),
        SaveAbbreviationError::DatabaseError(_) => InternalError(formatted_error),
    };

    Err(graphql_error.extend())
}
