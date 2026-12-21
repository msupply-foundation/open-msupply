//! An item's directions. Remote sites apply a delete for this table, so a direction is deleted
//! outright.

use crate::{
    errors::{CentralItemDoesNotExist, central_error},
    validate,
};
use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{RecordAlreadyExist, RecordNotFound},
    standard_graphql_error::StandardGraphqlError,
};
use graphql_types::types::DeleteResponse;
use repository::ItemDirectionRow;
use service::{
    auth::Resource,
    central_records::item_direction::{
        self as service_direction, InsertItemDirection, SaveItemDirectionError, UpdateItemDirection,
    },
    item::direction::UpsertItemDirectionError,
};

pub struct CentralItemDirectionNode {
    pub direction: ItemDirectionRow,
}

#[Object]
impl CentralItemDirectionNode {
    pub async fn id(&self) -> &str {
        &self.direction.id
    }

    pub async fn item_id(&self) -> &str {
        &self.direction.item_id
    }

    pub async fn directions(&self) -> &str {
        &self.direction.directions
    }

    /// Where it sorts in the item's list, lowest first.
    pub async fn priority(&self) -> i64 {
        self.direction.priority
    }
}

#[derive(SimpleObject)]
pub struct CentralItemDirectionConnector {
    pub total_count: u32,
    pub nodes: Vec<CentralItemDirectionNode>,
}

#[derive(InputObject)]
pub struct InsertCentralItemDirectionInput {
    pub id: String,
    pub item_id: String,
    pub directions: String,
    /// Where it sorts in the item's list, lowest first.
    pub priority: i64,
}

/// A field left out keeps its saved value. The item can't change.
#[derive(InputObject)]
pub struct UpdateCentralItemDirectionInput {
    pub id: String,
    pub directions: Option<String>,
    pub priority: Option<i64>,
}

central_error!(
    CentralItemDirectionTextRequired,
    "A direction needs its text"
);

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum CentralItemDirectionErrorInterface {
    /// Insert only.
    ItemDirectionAlreadyExists(RecordAlreadyExist),
    /// Update and delete only.
    ItemDirectionDoesNotExist(RecordNotFound),
    DirectionsRequired(CentralItemDirectionTextRequired),
    ItemDoesNotExist(CentralItemDoesNotExist),
}

/// Shared by `insertItemDirection`, `updateItemDirection` and `deleteItemDirection`.
#[derive(SimpleObject)]
pub struct CentralItemDirectionError {
    pub error: CentralItemDirectionErrorInterface,
}

#[derive(Union)]
pub enum CentralItemDirectionResponse {
    Error(CentralItemDirectionError),
    Response(CentralItemDirectionNode),
}

#[derive(Union)]
pub enum DeleteCentralItemDirectionResponse {
    Error(CentralItemDirectionError),
    Response(DeleteResponse),
}

#[derive(Default, Clone)]
pub struct CentralItemDirectionQueries;

#[Object]
impl CentralItemDirectionQueries {
    /// The item's directions, by priority. The item node lists them too.
    pub async fn item_directions(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        item_id: String,
    ) -> Result<CentralItemDirectionConnector> {
        validate(ctx, Resource::QueryCentralRecords, &store_id)?;
        let service_context = ctx.service_provider().basic_context()?;
        let directions = service_direction::directions_of_items(&service_context, &[item_id])
            .map_err(StandardGraphqlError::from_repository_error)?
            .into_values()
            .next()
            .unwrap_or_default();
        Ok(CentralItemDirectionConnector {
            total_count: directions.len() as u32,
            nodes: directions
                .into_iter()
                .map(|direction| CentralItemDirectionNode { direction })
                .collect(),
        })
    }
}

#[derive(Default, Clone)]
pub struct CentralItemDirectionMutations;

#[Object]
impl CentralItemDirectionMutations {
    pub async fn insert_item_direction(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: InsertCentralItemDirectionInput,
    ) -> Result<CentralItemDirectionResponse> {
        validate(ctx, Resource::MutateCentralItems, &store_id)?;
        let service_context = ctx.service_provider().basic_context()?;
        let InsertCentralItemDirectionInput {
            id,
            item_id,
            directions,
            priority,
        } = input;
        match service_direction::insert_item_direction(
            &service_context,
            InsertItemDirection {
                id,
                item_id,
                directions,
                priority,
            },
        ) {
            Ok(direction) => Ok(CentralItemDirectionResponse::Response(
                CentralItemDirectionNode { direction },
            )),
            Err(error) => Ok(CentralItemDirectionResponse::Error(map_error(error)?)),
        }
    }

    pub async fn update_item_direction(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UpdateCentralItemDirectionInput,
    ) -> Result<CentralItemDirectionResponse> {
        validate(ctx, Resource::MutateCentralItems, &store_id)?;
        let service_context = ctx.service_provider().basic_context()?;
        let UpdateCentralItemDirectionInput {
            id,
            directions,
            priority,
        } = input;
        match service_direction::update_item_direction(
            &service_context,
            UpdateItemDirection {
                id,
                directions,
                priority,
            },
        ) {
            Ok(direction) => Ok(CentralItemDirectionResponse::Response(
                CentralItemDirectionNode { direction },
            )),
            Err(error) => Ok(CentralItemDirectionResponse::Error(map_error(error)?)),
        }
    }

    /// Deletes the direction outright, on remote sites too.
    pub async fn delete_item_direction(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        id: String,
    ) -> Result<DeleteCentralItemDirectionResponse> {
        validate(ctx, Resource::MutateCentralItems, &store_id)?;
        let service_context = ctx.service_provider().basic_context()?;
        match service_direction::delete_item_direction(&service_context, &id) {
            Ok(id) => Ok(DeleteCentralItemDirectionResponse::Response(
                DeleteResponse(id),
            )),
            Err(error) => Ok(DeleteCentralItemDirectionResponse::Error(map_error(error)?)),
        }
    }
}

fn map_error(error: SaveItemDirectionError) -> Result<CentralItemDirectionError> {
    use CentralItemDirectionErrorInterface as Out;
    let formatted_error = format!("{error:#?}");
    let error = match error {
        SaveItemDirectionError::ItemDirectionAlreadyExists => {
            Out::ItemDirectionAlreadyExists(RecordAlreadyExist)
        }
        SaveItemDirectionError::ItemDirectionDoesNotExist => {
            Out::ItemDirectionDoesNotExist(RecordNotFound)
        }
        SaveItemDirectionError::Rule(UpsertItemDirectionError::DirectionsRequired) => {
            Out::DirectionsRequired(CentralItemDirectionTextRequired)
        }
        SaveItemDirectionError::Rule(UpsertItemDirectionError::ItemDoesNotExist) => {
            Out::ItemDoesNotExist(CentralItemDoesNotExist)
        }
        SaveItemDirectionError::DatabaseError(_) => {
            return Err(StandardGraphqlError::InternalError(formatted_error).extend());
        }
    };
    Ok(CentralItemDirectionError { error })
}

#[cfg(test)]
mod tests;
