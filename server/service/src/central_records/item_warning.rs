//! Warnings, and the warnings an item carries. Neither can be removed yet: remote sites have no
//! way to apply a delete for either table, and neither has a column to hide a row with.

use crate::{
    item_warning_join::{
        UpsertItemWarningJoinError, item_warning_join_errors, upsert_item_warning_join_unchecked,
    },
    service_provider::ServiceContext,
    warning::{UpsertWarningError, upsert_warning_unchecked, warning_errors},
};
use repository::{
    EqualFilter, ItemWarningJoinFilter, ItemWarningJoinRepository, ItemWarningJoinRow,
    ItemWarningJoinRowRepository, RepositoryError, StorageConnection, WarningRepository,
    WarningRow, WarningRowRepository,
};
use std::collections::HashMap;

pub struct InsertWarning {
    pub id: String,
    pub code: String,
    pub warning_text: String,
}

/// `None` keeps the saved value.
#[derive(Default)]
pub struct UpdateWarning {
    pub id: String,
    pub code: Option<String>,
    pub warning_text: Option<String>,
}

#[derive(Debug, PartialEq)]
pub enum SaveWarningError {
    WarningAlreadyExists,
    WarningDoesNotExist,
    /// The first rule the warning breaks, in the order `warning_errors` checks them.
    Rule(UpsertWarningError),
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for SaveWarningError {
    fn from(error: RepositoryError) -> Self {
        SaveWarningError::DatabaseError(error)
    }
}

/// Every warning, by code then text.
pub fn warnings(ctx: &ServiceContext) -> Result<Vec<WarningRow>, RepositoryError> {
    let mut warnings = WarningRepository::new(&ctx.connection).query(None)?;
    warnings.sort_by(|a, b| {
        (a.code.to_lowercase(), a.warning_text.to_lowercase())
            .cmp(&(b.code.to_lowercase(), b.warning_text.to_lowercase()))
    });
    Ok(warnings)
}

pub fn insert_warning(
    ctx: &ServiceContext,
    input: InsertWarning,
) -> Result<WarningRow, SaveWarningError> {
    ctx.connection
        .transaction_sync(|connection| {
            if WarningRowRepository::new(connection).check_exists_by_id(&input.id)? {
                return Err(SaveWarningError::WarningAlreadyExists);
            }
            let InsertWarning {
                id,
                code,
                warning_text,
            } = input;
            save_warning(
                connection,
                None,
                WarningRow {
                    id,
                    warning_text,
                    code,
                },
            )
        })
        .map_err(|error| error.to_inner_error())
}

pub fn update_warning(
    ctx: &ServiceContext,
    input: UpdateWarning,
) -> Result<WarningRow, SaveWarningError> {
    ctx.connection
        .transaction_sync(|connection| {
            let Some(saved) = WarningRowRepository::new(connection).find_one_by_id(&input.id)?
            else {
                return Err(SaveWarningError::WarningDoesNotExist);
            };
            let warning = WarningRow {
                id: saved.id.clone(),
                warning_text: input
                    .warning_text
                    .unwrap_or_else(|| saved.warning_text.clone()),
                code: input.code.unwrap_or_else(|| saved.code.clone()),
            };
            save_warning(connection, Some(&saved), warning)
        })
        .map_err(|error| error.to_inner_error())
}

fn save_warning(
    connection: &StorageConnection,
    saved: Option<&WarningRow>,
    warning: WarningRow,
) -> Result<WarningRow, SaveWarningError> {
    if let Some(error) = warning_errors(connection, saved, &warning)?
        .into_iter()
        .next()
    {
        return Err(SaveWarningError::Rule(error));
    }
    upsert_warning_unchecked(connection, &warning)?;
    Ok(warning)
}

pub struct InsertItemWarningJoin {
    pub id: String,
    pub item_id: String,
    pub warning_id: String,
    pub priority: bool,
}

/// `None` keeps the saved value. The item and warning can't change: that's another join.
#[derive(Default)]
pub struct UpdateItemWarningJoin {
    pub id: String,
    pub priority: Option<bool>,
}

#[derive(Debug, PartialEq)]
pub enum SaveItemWarningJoinError {
    ItemWarningJoinAlreadyExists,
    ItemWarningJoinDoesNotExist,
    /// The first rule the join breaks, in the order `item_warning_join_errors` checks them.
    Rule(UpsertItemWarningJoinError),
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for SaveItemWarningJoinError {
    fn from(error: RepositoryError) -> Self {
        SaveItemWarningJoinError::DatabaseError(error)
    }
}

/// The warnings each item carries, with the join (for its id and priority), priority ones first
/// then by code. Read in one query, for a page of items.
pub fn warnings_of_items(
    ctx: &ServiceContext,
    item_ids: &[String],
) -> Result<HashMap<String, Vec<(ItemWarningJoinRow, WarningRow)>>, RepositoryError> {
    let joins = ItemWarningJoinRepository::new(&ctx.connection).query(Some(
        ItemWarningJoinFilter::new().item_id(EqualFilter::equal_any(item_ids.to_vec())),
    ))?;
    let mut result: HashMap<String, Vec<(ItemWarningJoinRow, WarningRow)>> = HashMap::new();
    for join in joins {
        result
            .entry(join.item_row.id)
            .or_default()
            .push((join.item_warning_join_row, join.warning_row));
    }
    for list in result.values_mut() {
        list.sort_by(|(a_join, a), (b_join, b)| {
            (!a_join.priority, &a.code).cmp(&(!b_join.priority, &b.code))
        });
    }
    Ok(result)
}

pub fn insert_item_warning_join(
    ctx: &ServiceContext,
    input: InsertItemWarningJoin,
) -> Result<ItemWarningJoinRow, SaveItemWarningJoinError> {
    ctx.connection
        .transaction_sync(|connection| {
            if ItemWarningJoinRowRepository::new(connection)
                .find_one_by_id(&input.id)?
                .is_some()
            {
                return Err(SaveItemWarningJoinError::ItemWarningJoinAlreadyExists);
            }
            let InsertItemWarningJoin {
                id,
                item_id,
                warning_id,
                priority,
            } = input;
            save_join(
                connection,
                None,
                ItemWarningJoinRow {
                    id,
                    warning_id,
                    priority,
                    item_id,
                },
            )
        })
        .map_err(|error| error.to_inner_error())
}

pub fn update_item_warning_join(
    ctx: &ServiceContext,
    input: UpdateItemWarningJoin,
) -> Result<ItemWarningJoinRow, SaveItemWarningJoinError> {
    ctx.connection
        .transaction_sync(|connection| {
            let Some(saved) =
                ItemWarningJoinRowRepository::new(connection).find_one_by_id(&input.id)?
            else {
                return Err(SaveItemWarningJoinError::ItemWarningJoinDoesNotExist);
            };
            let join = ItemWarningJoinRow {
                priority: input.priority.unwrap_or(saved.priority),
                ..saved.clone()
            };
            save_join(connection, Some(&saved), join)
        })
        .map_err(|error| error.to_inner_error())
}

fn save_join(
    connection: &StorageConnection,
    saved: Option<&ItemWarningJoinRow>,
    join: ItemWarningJoinRow,
) -> Result<ItemWarningJoinRow, SaveItemWarningJoinError> {
    if let Some(error) = item_warning_join_errors(connection, saved, &join)?
        .into_iter()
        .next()
    {
        return Err(SaveItemWarningJoinError::Rule(error));
    }
    upsert_item_warning_join_unchecked(connection, &join)?;
    Ok(join)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::central_records::test_helpers::{changelog_mark, context, logged_since};
    use repository::{
        ChangelogTableName, ItemRow, ItemRowRepository, RowActionType, mock::MockDataInserts,
    };

    fn drowsy() -> InsertWarning {
        InsertWarning {
            id: "drowsy".to_string(),
            code: "DROWSY".to_string(),
            warning_text: "May cause drowsiness".to_string(),
        }
    }

    #[actix_rt::test]
    async fn a_warning_is_added_changed_listed_and_logged_for_sync() {
        let ctx = context("central_records_warning_save", MockDataInserts::none()).await;
        let mark = changelog_mark(&ctx.connection);

        insert_warning(&ctx, drowsy()).unwrap();
        assert_eq!(
            logged_since(&ctx.connection, mark),
            [(
                ChangelogTableName::Warning,
                "drowsy".to_string(),
                RowActionType::Upsert
            )]
        );
        assert_eq!(
            insert_warning(&ctx, drowsy()),
            Err(SaveWarningError::WarningAlreadyExists)
        );
        insert_warning(
            &ctx,
            InsertWarning {
                id: "alcohol".to_string(),
                code: "ALCOHOL".to_string(),
                warning_text: "Avoid alcohol".to_string(),
            },
        )
        .unwrap();

        let changed = update_warning(
            &ctx,
            UpdateWarning {
                id: "drowsy".to_string(),
                warning_text: Some("Drowsy".to_string()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(changed.code, "DROWSY");
        assert_eq!(changed.warning_text, "Drowsy");
        let ids: Vec<String> = warnings(&ctx)
            .unwrap()
            .into_iter()
            .map(|warning| warning.id)
            .collect();
        assert_eq!(ids, ["alcohol", "drowsy"]);
    }

    #[actix_rt::test]
    async fn the_warning_rules_apply_and_a_refused_save_changes_nothing() {
        let ctx = context("central_records_warning_rules", MockDataInserts::none()).await;
        insert_warning(&ctx, drowsy()).unwrap();
        let mark = changelog_mark(&ctx.connection);

        assert_eq!(
            insert_warning(
                &ctx,
                InsertWarning {
                    id: "b".to_string(),
                    ..drowsy()
                }
            ),
            Err(SaveWarningError::Rule(UpsertWarningError::DuplicateCode {
                other_id: "drowsy".to_string()
            }))
        );
        assert_eq!(
            update_warning(
                &ctx,
                UpdateWarning {
                    id: "drowsy".to_string(),
                    warning_text: Some("".to_string()),
                    ..Default::default()
                }
            ),
            Err(SaveWarningError::Rule(
                UpsertWarningError::WarningTextRequired
            ))
        );
        assert_eq!(
            update_warning(
                &ctx,
                UpdateWarning {
                    id: "missing".to_string(),
                    ..Default::default()
                }
            ),
            Err(SaveWarningError::WarningDoesNotExist)
        );
        assert_eq!(logged_since(&ctx.connection, mark), []);
    }

    #[actix_rt::test]
    async fn an_item_is_given_a_warning_once_and_its_priority_changed() {
        let ctx = context("central_records_item_warning_join", MockDataInserts::none()).await;
        ItemRowRepository::new(&ctx.connection)
            .upsert_one(&ItemRow {
                id: "para".to_string(),
                code: "PARA".to_string(),
                ..Default::default()
            })
            .unwrap();
        insert_warning(&ctx, drowsy()).unwrap();
        let mark = changelog_mark(&ctx.connection);
        let join = InsertItemWarningJoin {
            id: "para_drowsy".to_string(),
            item_id: "para".to_string(),
            warning_id: "drowsy".to_string(),
            priority: false,
        };

        insert_item_warning_join(
            &ctx,
            InsertItemWarningJoin {
                id: join.id.clone(),
                item_id: join.item_id.clone(),
                warning_id: join.warning_id.clone(),
                priority: false,
            },
        )
        .unwrap();
        let changed = update_item_warning_join(
            &ctx,
            UpdateItemWarningJoin {
                id: "para_drowsy".to_string(),
                priority: Some(true),
            },
        )
        .unwrap();
        assert!(changed.priority);
        assert_eq!(
            logged_since(&ctx.connection, mark),
            [
                (
                    ChangelogTableName::ItemWarningJoin,
                    "para_drowsy".to_string(),
                    RowActionType::Upsert
                ),
                (
                    ChangelogTableName::ItemWarningJoin,
                    "para_drowsy".to_string(),
                    RowActionType::Upsert
                ),
            ]
        );
        let listed = warnings_of_items(&ctx, &["para".to_string()])
            .unwrap()
            .remove("para")
            .unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].0, changed);
        assert_eq!(listed[0].1.id, "drowsy");

        let mark = changelog_mark(&ctx.connection);
        assert_eq!(
            insert_item_warning_join(&ctx, join),
            Err(SaveItemWarningJoinError::ItemWarningJoinAlreadyExists)
        );
        for (input, error) in [
            (
                InsertItemWarningJoin {
                    id: "again".to_string(),
                    item_id: "para".to_string(),
                    warning_id: "drowsy".to_string(),
                    priority: true,
                },
                UpsertItemWarningJoinError::DuplicateJoin {
                    other_id: "para_drowsy".to_string(),
                },
            ),
            (
                InsertItemWarningJoin {
                    id: "b".to_string(),
                    item_id: "missing".to_string(),
                    warning_id: "drowsy".to_string(),
                    priority: true,
                },
                UpsertItemWarningJoinError::ItemDoesNotExist,
            ),
            (
                InsertItemWarningJoin {
                    id: "b".to_string(),
                    item_id: "para".to_string(),
                    warning_id: "missing".to_string(),
                    priority: true,
                },
                UpsertItemWarningJoinError::WarningDoesNotExist,
            ),
        ] {
            assert_eq!(
                insert_item_warning_join(&ctx, input),
                Err(SaveItemWarningJoinError::Rule(error))
            );
        }
        assert_eq!(
            update_item_warning_join(
                &ctx,
                UpdateItemWarningJoin {
                    id: "missing".to_string(),
                    ..Default::default()
                }
            ),
            Err(SaveItemWarningJoinError::ItemWarningJoinDoesNotExist)
        );
        assert_eq!(logged_since(&ctx.connection, mark), []);
    }
}
