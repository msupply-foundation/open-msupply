//! An item's settings in one store: default sell price, margin, default location and whether
//! orders ignore it. Remote sites apply a delete for this table (as the import's `delete` column
//! does), so removing a store's settings deletes the row and the item takes the defaults again.

use crate::{
    NullableUpdate,
    item_store_join::{
        UpsertItemStoreJoinError, delete_item_store_join as delete, item_store_join_errors,
        upsert_item_store_join_unchecked,
    },
    nullable_update,
    service_provider::ServiceContext,
};
use repository::{
    ItemRowRepository, ItemStoreJoinRow, ItemStoreJoinRowRepository,
    ItemStoreJoinRowRepositoryTrait, LocationRowRepository, RepositoryError, StorageConnection,
    StoreRowRepository,
};

pub struct InsertItemStoreJoin {
    pub id: String,
    pub item_id: String,
    pub store_id: String,
    pub default_sell_price_per_pack: f64,
    pub margin: f64,
    pub ignore_for_orders: bool,
    pub default_location_id: Option<String>,
}

/// `None` keeps the saved value. The item and store can't change: that's another store's
/// settings.
#[derive(Default)]
pub struct UpdateItemStoreJoin {
    pub id: String,
    pub default_sell_price_per_pack: Option<f64>,
    pub margin: Option<f64>,
    pub ignore_for_orders: Option<bool>,
    pub default_location_id: Option<NullableUpdate<String>>,
}

#[derive(Debug, PartialEq)]
pub enum SaveItemStoreJoinError {
    ItemStoreJoinAlreadyExists,
    ItemStoreJoinDoesNotExist,
    ItemDoesNotExist,
    StoreDoesNotExist,
    LocationDoesNotExist,
    /// The first rule the join breaks, in the order `item_store_join_errors` checks them.
    Rule(UpsertItemStoreJoinError),
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for SaveItemStoreJoinError {
    fn from(error: RepositoryError) -> Self {
        SaveItemStoreJoinError::DatabaseError(error)
    }
}

/// The item's settings in every store that has any, in id order.
pub fn item_store_joins(
    ctx: &ServiceContext,
    item_id: &str,
) -> Result<Vec<ItemStoreJoinRow>, RepositoryError> {
    ItemStoreJoinRowRepository::new(&ctx.connection).find_by_item(item_id)
}

pub fn insert_item_store_join(
    ctx: &ServiceContext,
    input: InsertItemStoreJoin,
) -> Result<ItemStoreJoinRow, SaveItemStoreJoinError> {
    ctx.connection
        .transaction_sync(|connection| {
            if ItemStoreJoinRowRepository::new(connection)
                .find_one_by_id(&input.id)?
                .is_some()
            {
                return Err(SaveItemStoreJoinError::ItemStoreJoinAlreadyExists);
            }
            if !ItemRowRepository::new(connection).check_exists_by_id(&input.item_id)? {
                return Err(SaveItemStoreJoinError::ItemDoesNotExist);
            }
            if StoreRowRepository::new(connection)
                .find_one_by_id(&input.store_id)?
                .is_none()
            {
                return Err(SaveItemStoreJoinError::StoreDoesNotExist);
            }
            let InsertItemStoreJoin {
                id,
                item_id,
                store_id,
                default_sell_price_per_pack,
                margin,
                ignore_for_orders,
                default_location_id,
            } = input;
            let join = ItemStoreJoinRow {
                id,
                store_id,
                default_sell_price_per_pack,
                ignore_for_orders,
                margin,
                default_location_id,
                item_id,
            };
            save(connection, None, join)
        })
        .map_err(|error| error.to_inner_error())
}

pub fn update_item_store_join(
    ctx: &ServiceContext,
    input: UpdateItemStoreJoin,
) -> Result<ItemStoreJoinRow, SaveItemStoreJoinError> {
    ctx.connection
        .transaction_sync(|connection| {
            let Some(saved) =
                ItemStoreJoinRowRepository::new(connection).find_one_by_id(&input.id)?
            else {
                return Err(SaveItemStoreJoinError::ItemStoreJoinDoesNotExist);
            };
            let UpdateItemStoreJoin {
                id: _,
                default_sell_price_per_pack,
                margin,
                ignore_for_orders,
                default_location_id,
            } = input;
            let join = ItemStoreJoinRow {
                default_sell_price_per_pack: default_sell_price_per_pack
                    .unwrap_or(saved.default_sell_price_per_pack),
                margin: margin.unwrap_or(saved.margin),
                ignore_for_orders: ignore_for_orders.unwrap_or(saved.ignore_for_orders),
                default_location_id: nullable_update(
                    &default_location_id,
                    saved.default_location_id.clone(),
                ),
                ..saved.clone()
            };
            save(connection, Some(&saved), join)
        })
        .map_err(|error| error.to_inner_error())
}

/// Returns the id of the deleted join.
pub fn delete_item_store_join(
    ctx: &ServiceContext,
    id: &str,
) -> Result<String, SaveItemStoreJoinError> {
    ctx.connection
        .transaction_sync(|connection| {
            if ItemStoreJoinRowRepository::new(connection)
                .find_one_by_id(id)?
                .is_none()
            {
                return Err(SaveItemStoreJoinError::ItemStoreJoinDoesNotExist);
            }
            delete(connection, id)?;
            Ok(id.to_string())
        })
        .map_err(|error| error.to_inner_error())
}

/// The location is found here, as the import finds it; `item_store_join_errors` refuses one of
/// another store.
fn save(
    connection: &StorageConnection,
    saved: Option<&ItemStoreJoinRow>,
    join: ItemStoreJoinRow,
) -> Result<ItemStoreJoinRow, SaveItemStoreJoinError> {
    if let Some(location_id) = &join.default_location_id
        && saved.is_none_or(|saved| saved.default_location_id != join.default_location_id)
        && !LocationRowRepository::new(connection).check_exists_by_id(location_id)?
    {
        return Err(SaveItemStoreJoinError::LocationDoesNotExist);
    }
    if let Some(error) = item_store_join_errors(connection, saved, &join)?
        .into_iter()
        .next()
    {
        return Err(SaveItemStoreJoinError::Rule(error));
    }
    upsert_item_store_join_unchecked(connection, &join)?;
    Ok(join)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::central_records::test_helpers::{changelog_mark, context, logged_since};
    use repository::{
        ChangelogTableName, ItemRow, LocationRow, RowActionType,
        mock::{MockDataInserts, mock_store_a, mock_store_b},
    };

    async fn setup(db_name: &str) -> ServiceContext {
        let ctx = context(db_name, MockDataInserts::none().names().stores()).await;
        ItemRowRepository::new(&ctx.connection)
            .upsert_one(&ItemRow {
                id: "para".to_string(),
                code: "PARA".to_string(),
                ..Default::default()
            })
            .unwrap();
        for (id, store_id) in [
            ("shelf_a", mock_store_a().id),
            ("shelf_b", mock_store_b().id),
        ] {
            LocationRowRepository::new(&ctx.connection)
                .upsert_one(&LocationRow {
                    id: id.to_string(),
                    code: id.to_uppercase(),
                    store_id,
                    ..Default::default()
                })
                .unwrap();
        }
        ctx
    }

    fn in_store_a() -> InsertItemStoreJoin {
        InsertItemStoreJoin {
            id: "para_a".to_string(),
            item_id: "para".to_string(),
            store_id: mock_store_a().id,
            default_sell_price_per_pack: 2.5,
            margin: 10.0,
            ignore_for_orders: false,
            default_location_id: Some("shelf_a".to_string()),
        }
    }

    #[actix_rt::test]
    async fn a_stores_settings_are_added_changed_deleted_and_logged_for_sync() {
        let ctx = setup("central_records_item_store_join_save").await;
        let mark = changelog_mark(&ctx.connection);

        insert_item_store_join(&ctx, in_store_a()).unwrap();
        let changed = update_item_store_join(
            &ctx,
            UpdateItemStoreJoin {
                id: "para_a".to_string(),
                ignore_for_orders: Some(true),
                default_location_id: Some(NullableUpdate { value: None }),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(changed.default_sell_price_per_pack, 2.5);
        assert_eq!(changed.margin, 10.0);
        assert!(changed.ignore_for_orders);
        assert_eq!(changed.default_location_id, None);
        assert_eq!(item_store_joins(&ctx, "para").unwrap(), [changed]);

        assert_eq!(
            delete_item_store_join(&ctx, "para_a"),
            Ok("para_a".to_string())
        );
        assert_eq!(item_store_joins(&ctx, "para").unwrap(), []);
        let logged: Vec<_> = logged_since(&ctx.connection, mark)
            .into_iter()
            .map(|(table, id, action)| {
                assert_eq!(table, ChangelogTableName::ItemStoreJoin);
                assert_eq!(id, "para_a");
                action
            })
            .collect();
        assert_eq!(
            logged,
            [
                RowActionType::Upsert,
                RowActionType::Upsert,
                RowActionType::Delete
            ]
        );
    }

    #[actix_rt::test]
    async fn the_rules_apply_and_a_refused_save_changes_nothing() {
        let ctx = setup("central_records_item_store_join_rules").await;
        insert_item_store_join(&ctx, in_store_a()).unwrap();
        let mark = changelog_mark(&ctx.connection);

        for (input, error) in [
            (
                in_store_a(),
                SaveItemStoreJoinError::ItemStoreJoinAlreadyExists,
            ),
            (
                InsertItemStoreJoin {
                    id: "b".to_string(),
                    ..in_store_a()
                },
                SaveItemStoreJoinError::Rule(UpsertItemStoreJoinError::DuplicateJoin {
                    other_id: "para_a".to_string(),
                }),
            ),
            (
                InsertItemStoreJoin {
                    id: "b".to_string(),
                    item_id: "missing".to_string(),
                    ..in_store_a()
                },
                SaveItemStoreJoinError::ItemDoesNotExist,
            ),
            (
                InsertItemStoreJoin {
                    id: "b".to_string(),
                    store_id: "missing".to_string(),
                    ..in_store_a()
                },
                SaveItemStoreJoinError::StoreDoesNotExist,
            ),
            (
                InsertItemStoreJoin {
                    id: "b".to_string(),
                    store_id: mock_store_b().id,
                    default_location_id: Some("missing".to_string()),
                    ..in_store_a()
                },
                SaveItemStoreJoinError::LocationDoesNotExist,
            ),
            (
                InsertItemStoreJoin {
                    id: "b".to_string(),
                    store_id: mock_store_b().id,
                    ..in_store_a()
                },
                SaveItemStoreJoinError::Rule(UpsertItemStoreJoinError::LocationInAnotherStore {
                    location_code: "SHELF_A".to_string(),
                    location_store_id: mock_store_a().id,
                }),
            ),
        ] {
            assert_eq!(insert_item_store_join(&ctx, input), Err(error));
        }
        assert_eq!(
            update_item_store_join(
                &ctx,
                UpdateItemStoreJoin {
                    id: "para_a".to_string(),
                    default_sell_price_per_pack: Some(-1.0),
                    ..Default::default()
                }
            ),
            Err(SaveItemStoreJoinError::Rule(
                UpsertItemStoreJoinError::NegativePrice
            ))
        );
        assert_eq!(
            update_item_store_join(
                &ctx,
                UpdateItemStoreJoin {
                    id: "missing".to_string(),
                    ..Default::default()
                }
            ),
            Err(SaveItemStoreJoinError::ItemStoreJoinDoesNotExist)
        );
        assert_eq!(
            delete_item_store_join(&ctx, "missing"),
            Err(SaveItemStoreJoinError::ItemStoreJoinDoesNotExist)
        );
        assert_eq!(logged_since(&ctx.connection, mark), []);
    }
}
