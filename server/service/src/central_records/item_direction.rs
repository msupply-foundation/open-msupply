//! An item's directions. Remote sites apply a delete for this table, so a direction is deleted
//! outright.

use crate::{
    item::direction::{
        UpsertItemDirectionError, delete_item_direction as delete, item_direction_errors,
        upsert_item_direction_unchecked,
    },
    service_provider::ServiceContext,
};
use repository::{
    EqualFilter, ItemDirectionRow, ItemDirectionRowRepository, RepositoryError, StorageConnection,
    item_direction::{ItemDirectionFilter, ItemDirectionRepository},
};
use std::collections::HashMap;

pub struct InsertItemDirection {
    pub id: String,
    pub item_id: String,
    pub directions: String,
    /// Where it sorts in the item's list, lowest first.
    pub priority: i64,
}

/// `None` keeps the saved value. The item can't change: a direction is added to the other item.
#[derive(Default)]
pub struct UpdateItemDirection {
    pub id: String,
    pub directions: Option<String>,
    pub priority: Option<i64>,
}

#[derive(Debug, PartialEq)]
pub enum SaveItemDirectionError {
    ItemDirectionAlreadyExists,
    ItemDirectionDoesNotExist,
    /// The first rule the direction breaks, in the order `item_direction_errors` checks them.
    Rule(UpsertItemDirectionError),
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for SaveItemDirectionError {
    fn from(error: RepositoryError) -> Self {
        SaveItemDirectionError::DatabaseError(error)
    }
}

/// Each item's directions, by priority then text. Read in one query, for a page of items.
pub fn directions_of_items(
    ctx: &ServiceContext,
    item_ids: &[String],
) -> Result<HashMap<String, Vec<ItemDirectionRow>>, RepositoryError> {
    let directions = ItemDirectionRepository::new(&ctx.connection).query_by_filter(
        ItemDirectionFilter::new().item_id(EqualFilter::equal_any(item_ids.to_vec())),
    )?;
    let mut result: HashMap<String, Vec<ItemDirectionRow>> = HashMap::new();
    for direction in directions {
        let row = direction.item_direction_row;
        result.entry(row.item_id.clone()).or_default().push(row);
    }
    for list in result.values_mut() {
        list.sort_by(|a, b| (a.priority, &a.directions).cmp(&(b.priority, &b.directions)));
    }
    Ok(result)
}

pub fn insert_item_direction(
    ctx: &ServiceContext,
    input: InsertItemDirection,
) -> Result<ItemDirectionRow, SaveItemDirectionError> {
    ctx.connection
        .transaction_sync(|connection| {
            if ItemDirectionRowRepository::new(connection)
                .find_one_by_id(&input.id)?
                .is_some()
            {
                return Err(SaveItemDirectionError::ItemDirectionAlreadyExists);
            }
            let InsertItemDirection {
                id,
                item_id,
                directions,
                priority,
            } = input;
            let direction = ItemDirectionRow {
                id,
                directions,
                priority,
                item_id,
            };
            save(connection, None, direction)
        })
        .map_err(|error| error.to_inner_error())
}

pub fn update_item_direction(
    ctx: &ServiceContext,
    input: UpdateItemDirection,
) -> Result<ItemDirectionRow, SaveItemDirectionError> {
    ctx.connection
        .transaction_sync(|connection| {
            let Some(saved) =
                ItemDirectionRowRepository::new(connection).find_one_by_id(&input.id)?
            else {
                return Err(SaveItemDirectionError::ItemDirectionDoesNotExist);
            };
            let direction = ItemDirectionRow {
                directions: input.directions.unwrap_or_else(|| saved.directions.clone()),
                priority: input.priority.unwrap_or(saved.priority),
                ..saved.clone()
            };
            save(connection, Some(&saved), direction)
        })
        .map_err(|error| error.to_inner_error())
}

/// Returns the id of the deleted direction.
pub fn delete_item_direction(
    ctx: &ServiceContext,
    id: &str,
) -> Result<String, SaveItemDirectionError> {
    ctx.connection
        .transaction_sync(|connection| {
            if ItemDirectionRowRepository::new(connection)
                .find_one_by_id(id)?
                .is_none()
            {
                return Err(SaveItemDirectionError::ItemDirectionDoesNotExist);
            }
            delete(connection, id)?;
            Ok(id.to_string())
        })
        .map_err(|error| error.to_inner_error())
}

fn save(
    connection: &StorageConnection,
    saved: Option<&ItemDirectionRow>,
    direction: ItemDirectionRow,
) -> Result<ItemDirectionRow, SaveItemDirectionError> {
    if let Some(error) = item_direction_errors(connection, saved, &direction)?
        .into_iter()
        .next()
    {
        return Err(SaveItemDirectionError::Rule(error));
    }
    upsert_item_direction_unchecked(connection, &direction)?;
    Ok(direction)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::central_records::test_helpers::{changelog_mark, context, logged_since};
    use repository::{
        ChangelogTableName, ItemRow, ItemRowRepository, RowActionType, mock::MockDataInserts,
    };

    fn twice_a_day() -> InsertItemDirection {
        InsertItemDirection {
            id: "twice".to_string(),
            item_id: "para".to_string(),
            directions: "Twice a day".to_string(),
            priority: 2,
        }
    }

    async fn setup(db_name: &str) -> ServiceContext {
        let ctx = context(db_name, MockDataInserts::none()).await;
        ItemRowRepository::new(&ctx.connection)
            .upsert_one(&ItemRow {
                id: "para".to_string(),
                code: "PARA".to_string(),
                ..Default::default()
            })
            .unwrap();
        ctx
    }

    #[actix_rt::test]
    async fn a_direction_is_added_changed_deleted_and_logged_for_sync() {
        let ctx = setup("central_records_item_direction_save").await;
        let mark = changelog_mark(&ctx.connection);

        insert_item_direction(&ctx, twice_a_day()).unwrap();
        insert_item_direction(
            &ctx,
            InsertItemDirection {
                id: "once".to_string(),
                directions: "Once a day".to_string(),
                priority: 1,
                ..twice_a_day()
            },
        )
        .unwrap();
        assert_eq!(
            insert_item_direction(&ctx, twice_a_day()),
            Err(SaveItemDirectionError::ItemDirectionAlreadyExists)
        );
        let ids = |ctx: &ServiceContext| -> Vec<String> {
            directions_of_items(ctx, &["para".to_string()])
                .unwrap()
                .remove("para")
                .unwrap_or_default()
                .into_iter()
                .map(|direction| direction.id)
                .collect()
        };
        assert_eq!(ids(&ctx), ["once", "twice"]);

        let changed = update_item_direction(
            &ctx,
            UpdateItemDirection {
                id: "twice".to_string(),
                priority: Some(0),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(changed.directions, "Twice a day");
        assert_eq!(ids(&ctx), ["twice", "once"]);

        assert_eq!(delete_item_direction(&ctx, "once"), Ok("once".to_string()));
        assert_eq!(ids(&ctx), ["twice"]);
        assert_eq!(
            logged_since(&ctx.connection, mark),
            [
                (
                    ChangelogTableName::ItemDirection,
                    "twice".to_string(),
                    RowActionType::Upsert
                ),
                (
                    ChangelogTableName::ItemDirection,
                    "once".to_string(),
                    RowActionType::Upsert
                ),
                (
                    ChangelogTableName::ItemDirection,
                    "twice".to_string(),
                    RowActionType::Upsert
                ),
                (
                    ChangelogTableName::ItemDirection,
                    "once".to_string(),
                    RowActionType::Delete
                ),
            ]
        );
    }

    #[actix_rt::test]
    async fn the_direction_rules_apply_and_a_refused_save_changes_nothing() {
        let ctx = setup("central_records_item_direction_rules").await;
        insert_item_direction(&ctx, twice_a_day()).unwrap();
        let mark = changelog_mark(&ctx.connection);

        assert_eq!(
            insert_item_direction(
                &ctx,
                InsertItemDirection {
                    id: "b".to_string(),
                    item_id: "missing".to_string(),
                    ..twice_a_day()
                }
            ),
            Err(SaveItemDirectionError::Rule(
                UpsertItemDirectionError::ItemDoesNotExist
            ))
        );
        assert_eq!(
            update_item_direction(
                &ctx,
                UpdateItemDirection {
                    id: "twice".to_string(),
                    directions: Some(" ".to_string()),
                    ..Default::default()
                }
            ),
            Err(SaveItemDirectionError::Rule(
                UpsertItemDirectionError::DirectionsRequired
            ))
        );
        assert_eq!(
            update_item_direction(
                &ctx,
                UpdateItemDirection {
                    id: "missing".to_string(),
                    ..Default::default()
                }
            ),
            Err(SaveItemDirectionError::ItemDirectionDoesNotExist)
        );
        assert_eq!(
            delete_item_direction(&ctx, "missing"),
            Err(SaveItemDirectionError::ItemDirectionDoesNotExist)
        );
        assert_eq!(logged_since(&ctx.connection, mark), []);
    }
}
