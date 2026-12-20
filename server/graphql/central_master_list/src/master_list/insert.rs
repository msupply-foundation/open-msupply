use super::{
    CentralMasterListNode,
    errors::{
        CentralMasterListDefaultPriceListTaken, CentralMasterListDiscountOutOfRange,
        CentralMasterListNameRequired,
    },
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
    central_records::master_list::{
        InsertMasterList, SaveMasterListError, insert_master_list as insert,
    },
    master_list::upsert::UpsertMasterListError,
};

/// A new list is active.
#[derive(InputObject)]
pub struct InsertCentralMasterListInput {
    pub id: String,
    pub name: String,
    pub code: Option<String>,
    pub description: Option<String>,
    /// `false` if left out.
    pub is_default_price_list: Option<bool>,
    pub discount_percentage: Option<f64>,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum InsertCentralMasterListErrorInterface {
    MasterListAlreadyExists(RecordAlreadyExist),
    NameRequired(CentralMasterListNameRequired),
    /// Another active list has the name, or another list the code: `field` says which.
    DuplicateValue(UniqueValueViolation),
    DiscountOutOfRange(CentralMasterListDiscountOutOfRange),
    DefaultPriceListTaken(CentralMasterListDefaultPriceListTaken),
}

#[derive(SimpleObject)]
pub struct InsertCentralMasterListError {
    pub error: InsertCentralMasterListErrorInterface,
}

#[derive(Union)]
pub enum InsertCentralMasterListResponse {
    Error(InsertCentralMasterListError),
    Response(CentralMasterListNode),
}

pub fn insert_master_list(
    ctx: &Context<'_>,
    store_id: &str,
    input: InsertCentralMasterListInput,
) -> Result<InsertCentralMasterListResponse> {
    validate(ctx, Resource::MutateCentralMasterLists, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let InsertCentralMasterListInput {
        id,
        name,
        code,
        description,
        is_default_price_list,
        discount_percentage,
    } = input;
    let input = InsertMasterList {
        id,
        name,
        code,
        description,
        is_default_price_list: is_default_price_list.unwrap_or(false),
        discount_percentage,
    };
    match insert(&service_context, input) {
        Ok(master_list) => Ok(InsertCentralMasterListResponse::Response(
            CentralMasterListNode { master_list },
        )),
        Err(error) => Ok(InsertCentralMasterListResponse::Error(
            InsertCentralMasterListError {
                error: map_error(error)?,
            },
        )),
    }
}

fn map_error(error: SaveMasterListError) -> Result<InsertCentralMasterListErrorInterface> {
    use InsertCentralMasterListErrorInterface as Out;
    use StandardGraphqlError::*;
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        SaveMasterListError::MasterListAlreadyExists => {
            return Ok(Out::MasterListAlreadyExists(RecordAlreadyExist));
        }
        SaveMasterListError::Rule(rule) => match rule {
            UpsertMasterListError::NameRequired => {
                return Ok(Out::NameRequired(CentralMasterListNameRequired));
            }
            UpsertMasterListError::DuplicateName { .. } => {
                return Ok(Out::DuplicateValue(UniqueValueViolation(
                    UniqueValueKey::Name,
                )));
            }
            UpsertMasterListError::DuplicateCode { .. } => {
                return Ok(Out::DuplicateValue(UniqueValueViolation(
                    UniqueValueKey::Code,
                )));
            }
            UpsertMasterListError::DiscountOutOfRange => {
                return Ok(Out::DiscountOutOfRange(CentralMasterListDiscountOutOfRange));
            }
            // The placeholder list is saved already, so an insert of it is refused first
            UpsertMasterListError::Protected => InternalError(formatted_error),
        },
        SaveMasterListError::DefaultPriceListTaken { other_id } => {
            return Ok(Out::DefaultPriceListTaken(
                CentralMasterListDefaultPriceListTaken { other_id },
            ));
        }
        // An insert never looks for a saved list
        SaveMasterListError::MasterListDoesNotExist => InternalError(formatted_error),
        SaveMasterListError::DatabaseError(_) => InternalError(formatted_error),
    };

    Err(graphql_error.extend())
}
