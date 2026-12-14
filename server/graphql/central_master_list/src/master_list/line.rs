//! The items on a master list.
use super::errors::{
    CentralMasterListLineDuplicate, CentralMasterListLineNegativePrice, CentralMasterListNotFound,
    CentralMasterListProtected,
};
use crate::validate;
use async_graphql::*;
use graphql_core::{
    ContextExt,
    generic_inputs::NullableUpdateInput,
    pagination::PaginationInput,
    simple_generic_errors::{ForeignKey, ForeignKeyError, RecordAlreadyExist, RecordNotFound},
    standard_graphql_error::StandardGraphqlError,
};
use graphql_types::types::DeleteResponse;
use repository::{MasterListLineSort, MasterListLineSortField, PaginationOption};
use service::{
    NullableUpdate,
    auth::Resource,
    central_records::master_list::line::{
        self, CentralMasterListLine, DeleteMasterListLineError, InsertMasterListLine,
        SaveMasterListLineError, UpdateMasterListLine,
    },
    master_list::upsert_line::UpsertMasterListLineError,
};

pub struct CentralMasterListLineNode {
    pub line: CentralMasterListLine,
}

#[Object]
impl CentralMasterListLineNode {
    pub async fn id(&self) -> &str {
        &self.line.line.id
    }

    pub async fn master_list_id(&self) -> &str {
        &self.line.line.master_list_id
    }

    pub async fn item_id(&self) -> &str {
        &self.line.line.item_id
    }

    pub async fn item_code(&self) -> &str {
        &self.line.item_code
    }

    pub async fn item_name(&self) -> &str {
        &self.line.item_name
    }

    /// The item's unit's name, if it has one.
    pub async fn unit(&self) -> &Option<String> {
        &self.line.unit
    }

    pub async fn price_per_unit(&self) -> Option<f64> {
        self.line.line.price_per_unit
    }
}

#[derive(SimpleObject)]
pub struct CentralMasterListLineConnector {
    pub total_count: u32,
    pub nodes: Vec<CentralMasterListLineNode>,
}

#[derive(InputObject, Default)]
pub struct CentralMasterListLineFilterInput {
    /// Part of the item's code or name, in any letter case.
    pub item_code_or_name: Option<String>,
}

#[derive(Enum, Copy, Clone, PartialEq, Eq)]
#[graphql(rename_items = "camelCase")]
pub enum CentralMasterListLineSortFieldInput {
    /// The item's name.
    Name,
    /// The item's code.
    Code,
}

#[derive(InputObject)]
pub struct CentralMasterListLineSortInput {
    pub key: CentralMasterListLineSortFieldInput,
    /// Ascending if left out.
    pub desc: Option<bool>,
}

/// A page of the list's lines, by item name unless `sort` says otherwise.
pub fn master_list_lines(
    ctx: &Context<'_>,
    store_id: &str,
    master_list_id: &str,
    page: Option<PaginationInput>,
    filter: Option<CentralMasterListLineFilterInput>,
    sort: Option<CentralMasterListLineSortInput>,
) -> Result<CentralMasterListLineConnector> {
    validate(ctx, Resource::QueryCentralRecords, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let sort = sort.map(
        |CentralMasterListLineSortInput { key, desc }| MasterListLineSort {
            key: match key {
                CentralMasterListLineSortFieldInput::Name => MasterListLineSortField::Name,
                CentralMasterListLineSortFieldInput::Code => MasterListLineSortField::Code,
            },
            desc,
        },
    );
    let lines = line::master_list_lines(
        &service_context,
        master_list_id,
        page.map(PaginationOption::from),
        filter.unwrap_or_default().item_code_or_name,
        sort,
    )
    .map_err(StandardGraphqlError::from_list_error)?;
    Ok(CentralMasterListLineConnector {
        total_count: lines.count,
        nodes: lines
            .rows
            .into_iter()
            .map(|line| CentralMasterListLineNode { line })
            .collect(),
    })
}

#[derive(InputObject)]
pub struct InsertCentralMasterListLineInput {
    pub id: String,
    pub master_list_id: String,
    pub item_id: String,
    pub price_per_unit: Option<f64>,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum InsertCentralMasterListLineErrorInterface {
    LineAlreadyExists(RecordAlreadyExist),
    MasterListNotFound(CentralMasterListNotFound),
    /// The item isn't there.
    ItemNotFound(ForeignKeyError),
    NegativePrice(CentralMasterListLineNegativePrice),
    DuplicateLine(CentralMasterListLineDuplicate),
    Protected(CentralMasterListProtected),
}

#[derive(SimpleObject)]
pub struct InsertCentralMasterListLineError {
    pub error: InsertCentralMasterListLineErrorInterface,
}

#[derive(Union)]
pub enum InsertCentralMasterListLineResponse {
    Error(InsertCentralMasterListLineError),
    Response(CentralMasterListLineNode),
}

pub fn insert_master_list_line(
    ctx: &Context<'_>,
    store_id: &str,
    input: InsertCentralMasterListLineInput,
) -> Result<InsertCentralMasterListLineResponse> {
    validate(ctx, Resource::MutateCentralMasterLists, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let InsertCentralMasterListLineInput {
        id,
        master_list_id,
        item_id,
        price_per_unit,
    } = input;
    let input = InsertMasterListLine {
        id,
        master_list_id,
        item_id,
        price_per_unit,
    };
    match line::insert_master_list_line(&service_context, input) {
        Ok(line) => Ok(InsertCentralMasterListLineResponse::Response(
            CentralMasterListLineNode { line },
        )),
        Err(error) => Ok(InsertCentralMasterListLineResponse::Error(
            InsertCentralMasterListLineError {
                error: map_insert_error(error)?,
            },
        )),
    }
}

fn map_insert_error(
    error: SaveMasterListLineError,
) -> Result<InsertCentralMasterListLineErrorInterface> {
    use InsertCentralMasterListLineErrorInterface as Out;
    use StandardGraphqlError::*;
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        SaveMasterListLineError::LineAlreadyExists => {
            return Ok(Out::LineAlreadyExists(RecordAlreadyExist));
        }
        SaveMasterListLineError::MasterListDoesNotExist => {
            return Ok(Out::MasterListNotFound(CentralMasterListNotFound));
        }
        SaveMasterListLineError::ItemDoesNotExist => {
            return Ok(Out::ItemNotFound(ForeignKeyError(ForeignKey::ItemId)));
        }
        SaveMasterListLineError::Rule(rule) => {
            return Ok(match rule {
                UpsertMasterListLineError::NegativePrice => {
                    Out::NegativePrice(CentralMasterListLineNegativePrice)
                }
                UpsertMasterListLineError::DuplicateLine { other_id } => {
                    Out::DuplicateLine(CentralMasterListLineDuplicate { other_id })
                }
                UpsertMasterListLineError::Protected => Out::Protected(CentralMasterListProtected),
            });
        }
        // An insert never looks for a saved line
        SaveMasterListLineError::LineDoesNotExist => InternalError(formatted_error),
        SaveMasterListLineError::DatabaseError(_) => InternalError(formatted_error),
    };

    Err(graphql_error.extend())
}

/// A field left out keeps its saved value. A line never moves to another list or item: it's
/// deleted and another added.
#[derive(InputObject)]
pub struct UpdateCentralMasterListLineInput {
    pub id: String,
    pub price_per_unit: Option<NullableUpdateInput<f64>>,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum UpdateCentralMasterListLineErrorInterface {
    LineDoesNotExist(RecordNotFound),
    NegativePrice(CentralMasterListLineNegativePrice),
}

#[derive(SimpleObject)]
pub struct UpdateCentralMasterListLineError {
    pub error: UpdateCentralMasterListLineErrorInterface,
}

#[derive(Union)]
pub enum UpdateCentralMasterListLineResponse {
    Error(UpdateCentralMasterListLineError),
    Response(CentralMasterListLineNode),
}

pub fn update_master_list_line(
    ctx: &Context<'_>,
    store_id: &str,
    input: UpdateCentralMasterListLineInput,
) -> Result<UpdateCentralMasterListLineResponse> {
    validate(ctx, Resource::MutateCentralMasterLists, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    let UpdateCentralMasterListLineInput { id, price_per_unit } = input;
    let input = UpdateMasterListLine {
        id,
        price_per_unit: price_per_unit.map(|price| NullableUpdate { value: price.value }),
    };
    match line::update_master_list_line(&service_context, input) {
        Ok(line) => Ok(UpdateCentralMasterListLineResponse::Response(
            CentralMasterListLineNode { line },
        )),
        Err(error) => Ok(UpdateCentralMasterListLineResponse::Error(
            UpdateCentralMasterListLineError {
                error: map_update_error(error)?,
            },
        )),
    }
}

fn map_update_error(
    error: SaveMasterListLineError,
) -> Result<UpdateCentralMasterListLineErrorInterface> {
    use StandardGraphqlError::*;
    use UpdateCentralMasterListLineErrorInterface as Out;
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        SaveMasterListLineError::LineDoesNotExist => {
            return Ok(Out::LineDoesNotExist(RecordNotFound));
        }
        SaveMasterListLineError::Rule(UpsertMasterListLineError::NegativePrice) => {
            return Ok(Out::NegativePrice(CentralMasterListLineNegativePrice));
        }
        // An update changes only the price, so not the list or item these check
        SaveMasterListLineError::Rule(_)
        | SaveMasterListLineError::MasterListDoesNotExist
        | SaveMasterListLineError::ItemDoesNotExist
        | SaveMasterListLineError::LineAlreadyExists
        | SaveMasterListLineError::DatabaseError(_) => InternalError(formatted_error),
    };

    Err(graphql_error.extend())
}

#[derive(InputObject)]
pub struct DeleteCentralMasterListLineInput {
    pub id: String,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum DeleteCentralMasterListLineErrorInterface {
    LineDoesNotExist(RecordNotFound),
    Protected(CentralMasterListProtected),
}

#[derive(SimpleObject)]
pub struct DeleteCentralMasterListLineError {
    pub error: DeleteCentralMasterListLineErrorInterface,
}

#[derive(Union)]
pub enum DeleteCentralMasterListLineResponse {
    Error(DeleteCentralMasterListLineError),
    Response(DeleteResponse),
}

/// Takes the item off the list. The line is deleted outright, as the import's `DELETE` does.
pub fn delete_master_list_line(
    ctx: &Context<'_>,
    store_id: &str,
    input: DeleteCentralMasterListLineInput,
) -> Result<DeleteCentralMasterListLineResponse> {
    validate(ctx, Resource::MutateCentralMasterLists, store_id)?;
    let service_context = ctx.service_provider().basic_context()?;

    match line::delete_master_list_line(&service_context, &input.id) {
        Ok(id) => Ok(DeleteCentralMasterListLineResponse::Response(
            DeleteResponse(id),
        )),
        Err(error) => {
            use DeleteCentralMasterListLineErrorInterface as Out;
            let error = match error {
                DeleteMasterListLineError::LineDoesNotExist => {
                    Out::LineDoesNotExist(RecordNotFound)
                }
                DeleteMasterListLineError::Protected => Out::Protected(CentralMasterListProtected),
                DeleteMasterListLineError::DatabaseError(error) => {
                    return Err(StandardGraphqlError::from_repository_error(error));
                }
            };
            Ok(DeleteCentralMasterListLineResponse::Error(
                DeleteCentralMasterListLineError { error },
            ))
        }
    }
}
