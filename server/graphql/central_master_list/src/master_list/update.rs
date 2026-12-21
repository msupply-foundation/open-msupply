use super::{
    CentralMasterListNode,
    errors::{
        CentralMasterListDefaultPriceListTaken, CentralMasterListDiscountOutOfRange,
        CentralMasterListNameRequired, CentralMasterListProtected,
    },
};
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
    central_records::master_list::{
        SaveMasterListError, UpdateMasterList, update_master_list as update,
    },
    master_list::upsert::UpsertMasterListError,
};

/// A field left out keeps its saved value. A program list's program fields are left as they are.
#[derive(InputObject)]
pub struct UpdateCentralMasterListInput {
    pub id: String,
    pub name: Option<String>,
    /// Blank for none.
    pub code: Option<String>,
    pub description: Option<String>,
    /// A master list is never deleted, as remote sites can't apply the delete: it's made
    /// inactive.
    pub is_active: Option<bool>,
    pub is_default_price_list: Option<bool>,
    pub discount_percentage: Option<NullableUpdateInput<f64>>,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum UpdateCentralMasterListErrorInterface {
    MasterListDoesNotExist(RecordNotFound),
    NameRequired(CentralMasterListNameRequired),
    /// Another active list has the name, or another list the code: `field` says which.
    DuplicateValue(UniqueValueViolation),
    DiscountOutOfRange(CentralMasterListDiscountOutOfRange),
    DefaultPriceListTaken(CentralMasterListDefaultPriceListTaken),
    Protected(CentralMasterListProtected),
}

#[derive(SimpleObject)]
pub struct UpdateCentralMasterListError {
    pub error: UpdateCentralMasterListErrorInterface,
}

#[derive(Union)]
pub enum UpdateCentralMasterListResponse {
    Error(UpdateCentralMasterListError),
    Response(CentralMasterListNode),
}

pub fn update_master_list(
    ctx: &Context<'_>,
    store_id: &str,
    input: UpdateCentralMasterListInput,
) -> Result<UpdateCentralMasterListResponse> {
    validate(ctx, Resource::MutateCentralMasterLists, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let UpdateCentralMasterListInput {
        id,
        name,
        code,
        description,
        is_active,
        is_default_price_list,
        discount_percentage,
    } = input;
    let input = UpdateMasterList {
        id,
        name,
        code,
        description,
        is_active,
        is_default_price_list,
        discount_percentage: discount_percentage.map(|discount| NullableUpdate {
            value: discount.value,
        }),
    };
    match update(&service_context, input) {
        Ok(master_list) => Ok(UpdateCentralMasterListResponse::Response(
            CentralMasterListNode { master_list },
        )),
        Err(error) => Ok(UpdateCentralMasterListResponse::Error(
            UpdateCentralMasterListError {
                error: map_error(error)?,
            },
        )),
    }
}

fn map_error(error: SaveMasterListError) -> Result<UpdateCentralMasterListErrorInterface> {
    use StandardGraphqlError::*;
    use UpdateCentralMasterListErrorInterface as Out;
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        SaveMasterListError::MasterListDoesNotExist => {
            return Ok(Out::MasterListDoesNotExist(RecordNotFound));
        }
        SaveMasterListError::Rule(rule) => {
            return Ok(match rule {
                UpsertMasterListError::NameRequired => {
                    Out::NameRequired(CentralMasterListNameRequired)
                }
                UpsertMasterListError::DuplicateName { .. } => {
                    Out::DuplicateValue(UniqueValueViolation(UniqueValueKey::Name))
                }
                UpsertMasterListError::DuplicateCode { .. } => {
                    Out::DuplicateValue(UniqueValueViolation(UniqueValueKey::Code))
                }
                UpsertMasterListError::DiscountOutOfRange => {
                    Out::DiscountOutOfRange(CentralMasterListDiscountOutOfRange)
                }
                UpsertMasterListError::Protected => Out::Protected(CentralMasterListProtected),
            });
        }
        SaveMasterListError::DefaultPriceListTaken { other_id } => {
            return Ok(Out::DefaultPriceListTaken(
                CentralMasterListDefaultPriceListTaken { other_id },
            ));
        }
        // An update never adds a list
        SaveMasterListError::MasterListAlreadyExists => InternalError(formatted_error),
        SaveMasterListError::DatabaseError(_) => InternalError(formatted_error),
    };

    Err(graphql_error.extend())
}
