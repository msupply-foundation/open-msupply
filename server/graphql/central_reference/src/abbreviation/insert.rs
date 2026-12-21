use super::{
    CentralAbbreviationExpansionRequired, CentralAbbreviationNode, CentralAbbreviationTextRequired,
};
use crate::validate;
use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{RecordAlreadyExist, UniqueValueKey, UniqueValueViolation},
    standard_graphql_error::StandardGraphqlError,
};
use service::{
    abbreviation::UpsertAbbreviationError,
    auth::Resource,
    central_records::abbreviation::{
        InsertAbbreviation, SaveAbbreviationError, insert_abbreviation as insert,
    },
};

#[derive(InputObject)]
pub struct InsertCentralAbbreviationInput {
    pub id: String,
    pub text: String,
    pub expansion: String,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum InsertCentralAbbreviationErrorInterface {
    AbbreviationAlreadyExists(RecordAlreadyExist),
    TextRequired(CentralAbbreviationTextRequired),
    ExpansionRequired(CentralAbbreviationExpansionRequired),
    /// Another abbreviation has the text, whatever its letter case.
    DuplicateText(UniqueValueViolation),
}

#[derive(SimpleObject)]
pub struct InsertCentralAbbreviationError {
    pub error: InsertCentralAbbreviationErrorInterface,
}

#[derive(Union)]
pub enum InsertCentralAbbreviationResponse {
    Error(InsertCentralAbbreviationError),
    Response(CentralAbbreviationNode),
}

pub fn insert_abbreviation(
    ctx: &Context<'_>,
    store_id: &str,
    input: InsertCentralAbbreviationInput,
) -> Result<InsertCentralAbbreviationResponse> {
    validate(ctx, Resource::MutateCentralReferenceData, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let InsertCentralAbbreviationInput {
        id,
        text,
        expansion,
    } = input;
    let input = InsertAbbreviation {
        id,
        text,
        expansion,
    };
    match insert(&service_context, input) {
        Ok(abbreviation) => Ok(InsertCentralAbbreviationResponse::Response(
            CentralAbbreviationNode { abbreviation },
        )),
        Err(error) => Ok(InsertCentralAbbreviationResponse::Error(
            InsertCentralAbbreviationError {
                error: map_error(error)?,
            },
        )),
    }
}

fn map_error(error: SaveAbbreviationError) -> Result<InsertCentralAbbreviationErrorInterface> {
    use InsertCentralAbbreviationErrorInterface as Out;
    use StandardGraphqlError::*;
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        SaveAbbreviationError::AbbreviationAlreadyExists => {
            return Ok(Out::AbbreviationAlreadyExists(RecordAlreadyExist));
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
        // An insert never looks for a saved abbreviation
        SaveAbbreviationError::AbbreviationDoesNotExist => InternalError(formatted_error),
        SaveAbbreviationError::DatabaseError(_) => InternalError(formatted_error),
    };

    Err(graphql_error.extend())
}
