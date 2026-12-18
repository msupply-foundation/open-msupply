//! An item's settings in one store. Remote sites apply a delete for this table, so removing a
//! store's settings deletes them and the item takes the defaults there again.

use crate::{
    errors::{
        CentralItemDoesNotExist, CentralItemStoreDoesNotExist, CentralLocationDoesNotExist,
        central_error,
    },
    validate,
};
use async_graphql::{dataloader::DataLoader, *};
use graphql_core::{
    ContextExt,
    generic_inputs::NullableUpdateInput,
    loader::{LocationByIdLoader, StoreByIdLoader},
    simple_generic_errors::{RecordAlreadyExist, RecordNotFound},
    standard_graphql_error::StandardGraphqlError,
};
use graphql_types::types::DeleteResponse;
use repository::ItemStoreJoinRow;
use service::{
    NullableUpdate,
    auth::Resource,
    central_records::item_store_join::{
        self as service_join, InsertItemStoreJoin, SaveItemStoreJoinError, UpdateItemStoreJoin,
    },
    item_store_join::UpsertItemStoreJoinError,
};

pub struct CentralItemStoreJoinNode {
    pub join: ItemStoreJoinRow,
}

#[Object]
impl CentralItemStoreJoinNode {
    pub async fn id(&self) -> &str {
        &self.join.id
    }

    pub async fn item_id(&self) -> &str {
        &self.join.item_id
    }

    pub async fn store_id(&self) -> &str {
        &self.join.store_id
    }

    pub async fn store_code(&self, ctx: &Context<'_>) -> Result<Option<String>> {
        let loader = ctx.get_loader::<DataLoader<StoreByIdLoader>>();
        Ok(loader
            .load_one(self.join.store_id.clone())
            .await?
            .map(|store| store.store_row.code))
    }

    pub async fn store_name(&self, ctx: &Context<'_>) -> Result<Option<String>> {
        let loader = ctx.get_loader::<DataLoader<StoreByIdLoader>>();
        Ok(loader
            .load_one(self.join.store_id.clone())
            .await?
            .map(|store| store.name_row.name))
    }

    pub async fn default_sell_price_per_pack(&self) -> f64 {
        self.join.default_sell_price_per_pack
    }

    pub async fn margin(&self) -> f64 {
        self.join.margin
    }

    pub async fn ignore_for_orders(&self) -> bool {
        self.join.ignore_for_orders
    }

    pub async fn default_location_id(&self) -> &Option<String> {
        &self.join.default_location_id
    }

    pub async fn default_location_code(&self, ctx: &Context<'_>) -> Result<Option<String>> {
        let Some(location_id) = &self.join.default_location_id else {
            return Ok(None);
        };
        let loader = ctx.get_loader::<DataLoader<LocationByIdLoader>>();
        Ok(loader
            .load_one(location_id.clone())
            .await?
            .map(|location| location.location_row.code))
    }
}

#[derive(SimpleObject)]
pub struct CentralItemStoreJoinConnector {
    pub total_count: u32,
    pub nodes: Vec<CentralItemStoreJoinNode>,
}

#[derive(InputObject)]
pub struct InsertCentralItemStoreJoinInput {
    pub id: String,
    pub item_id: String,
    /// The store the settings are for (not the one the admin is logged in to).
    pub store_id: String,
    pub default_sell_price_per_pack: f64,
    pub margin: f64,
    pub ignore_for_orders: bool,
    /// One of the store's locations.
    pub default_location_id: Option<String>,
}

/// A field left out keeps its saved value. The item and store can't change.
#[derive(InputObject)]
pub struct UpdateCentralItemStoreJoinInput {
    pub id: String,
    pub default_sell_price_per_pack: Option<f64>,
    pub margin: Option<f64>,
    pub ignore_for_orders: Option<bool>,
    pub default_location_id: Option<NullableUpdateInput<String>>,
}

central_error!(
    CentralItemStoreJoinNegativePrice,
    "The default sell price can't be negative"
);
central_error!(
    CentralItemStoreJoinLocationInAnotherStore,
    "The default location belongs to another store"
);
central_error!(
    CentralItemStoreJoinDuplicate,
    "The item already has settings in this store"
);

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum CentralItemStoreJoinErrorInterface {
    /// Insert only.
    ItemStoreJoinAlreadyExists(RecordAlreadyExist),
    /// Update and delete only.
    ItemStoreJoinDoesNotExist(RecordNotFound),
    ItemDoesNotExist(CentralItemDoesNotExist),
    StoreDoesNotExist(CentralItemStoreDoesNotExist),
    LocationDoesNotExist(CentralLocationDoesNotExist),
    LocationInAnotherStore(CentralItemStoreJoinLocationInAnotherStore),
    NegativePrice(CentralItemStoreJoinNegativePrice),
    DuplicateJoin(CentralItemStoreJoinDuplicate),
}

/// Shared by `insertItemStoreJoin`, `updateItemStoreJoin` and `deleteItemStoreJoin`.
#[derive(SimpleObject)]
pub struct CentralItemStoreJoinError {
    pub error: CentralItemStoreJoinErrorInterface,
}

#[derive(Union)]
pub enum CentralItemStoreJoinResponse {
    Error(CentralItemStoreJoinError),
    Response(CentralItemStoreJoinNode),
}

#[derive(Union)]
pub enum DeleteCentralItemStoreJoinResponse {
    Error(CentralItemStoreJoinError),
    Response(DeleteResponse),
}

#[derive(Default, Clone)]
pub struct CentralItemStoreJoinQueries;

#[Object]
impl CentralItemStoreJoinQueries {
    /// The item's settings in every store that has any.
    pub async fn item_store_joins(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        item_id: String,
    ) -> Result<CentralItemStoreJoinConnector> {
        validate(ctx, Resource::QueryCentralRecords, &store_id)?;
        let service_context = ctx.service_provider().basic_context()?;
        let joins = service_join::item_store_joins(&service_context, &item_id)
            .map_err(StandardGraphqlError::from_repository_error)?;
        Ok(CentralItemStoreJoinConnector {
            total_count: joins.len() as u32,
            nodes: joins
                .into_iter()
                .map(|join| CentralItemStoreJoinNode { join })
                .collect(),
        })
    }
}

#[derive(Default, Clone)]
pub struct CentralItemStoreJoinMutations;

#[Object]
impl CentralItemStoreJoinMutations {
    pub async fn insert_item_store_join(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: InsertCentralItemStoreJoinInput,
    ) -> Result<CentralItemStoreJoinResponse> {
        validate(ctx, Resource::MutateCentralItems, &store_id)?;
        let service_context = ctx.service_provider().basic_context()?;
        let InsertCentralItemStoreJoinInput {
            id,
            item_id,
            store_id,
            default_sell_price_per_pack,
            margin,
            ignore_for_orders,
            default_location_id,
        } = input;
        join_response(service_join::insert_item_store_join(
            &service_context,
            InsertItemStoreJoin {
                id,
                item_id,
                store_id,
                default_sell_price_per_pack,
                margin,
                ignore_for_orders,
                default_location_id,
            },
        ))
    }

    pub async fn update_item_store_join(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UpdateCentralItemStoreJoinInput,
    ) -> Result<CentralItemStoreJoinResponse> {
        validate(ctx, Resource::MutateCentralItems, &store_id)?;
        let service_context = ctx.service_provider().basic_context()?;
        let UpdateCentralItemStoreJoinInput {
            id,
            default_sell_price_per_pack,
            margin,
            ignore_for_orders,
            default_location_id,
        } = input;
        join_response(service_join::update_item_store_join(
            &service_context,
            UpdateItemStoreJoin {
                id,
                default_sell_price_per_pack,
                margin,
                ignore_for_orders,
                default_location_id: default_location_id
                    .map(|input| NullableUpdate { value: input.value }),
            },
        ))
    }

    /// Deletes the store's settings for the item, on the store's site too.
    pub async fn delete_item_store_join(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        id: String,
    ) -> Result<DeleteCentralItemStoreJoinResponse> {
        validate(ctx, Resource::MutateCentralItems, &store_id)?;
        let service_context = ctx.service_provider().basic_context()?;
        match service_join::delete_item_store_join(&service_context, &id) {
            Ok(id) => Ok(DeleteCentralItemStoreJoinResponse::Response(
                DeleteResponse(id),
            )),
            Err(error) => Ok(DeleteCentralItemStoreJoinResponse::Error(map_error(error)?)),
        }
    }
}

fn join_response(
    result: Result<ItemStoreJoinRow, SaveItemStoreJoinError>,
) -> Result<CentralItemStoreJoinResponse> {
    match result {
        Ok(join) => Ok(CentralItemStoreJoinResponse::Response(
            CentralItemStoreJoinNode { join },
        )),
        Err(error) => Ok(CentralItemStoreJoinResponse::Error(map_error(error)?)),
    }
}

fn map_error(error: SaveItemStoreJoinError) -> Result<CentralItemStoreJoinError> {
    use CentralItemStoreJoinErrorInterface as Out;
    let formatted_error = format!("{error:#?}");
    let error = match error {
        SaveItemStoreJoinError::ItemStoreJoinAlreadyExists => {
            Out::ItemStoreJoinAlreadyExists(RecordAlreadyExist)
        }
        SaveItemStoreJoinError::ItemStoreJoinDoesNotExist => {
            Out::ItemStoreJoinDoesNotExist(RecordNotFound)
        }
        SaveItemStoreJoinError::ItemDoesNotExist => Out::ItemDoesNotExist(CentralItemDoesNotExist),
        SaveItemStoreJoinError::StoreDoesNotExist => {
            Out::StoreDoesNotExist(CentralItemStoreDoesNotExist)
        }
        SaveItemStoreJoinError::LocationDoesNotExist => {
            Out::LocationDoesNotExist(CentralLocationDoesNotExist)
        }
        SaveItemStoreJoinError::Rule(rule) => match rule {
            UpsertItemStoreJoinError::LocationInAnotherStore { .. } => {
                Out::LocationInAnotherStore(CentralItemStoreJoinLocationInAnotherStore)
            }
            UpsertItemStoreJoinError::NegativePrice => {
                Out::NegativePrice(CentralItemStoreJoinNegativePrice)
            }
            UpsertItemStoreJoinError::DuplicateJoin { .. } => {
                Out::DuplicateJoin(CentralItemStoreJoinDuplicate)
            }
        },
        SaveItemStoreJoinError::DatabaseError(_) => {
            return Err(StandardGraphqlError::InternalError(formatted_error).extend());
        }
    };
    Ok(CentralItemStoreJoinError { error })
}

#[cfg(test)]
mod tests;
