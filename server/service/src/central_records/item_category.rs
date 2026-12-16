//! Item categories and the categories an item is in. Remote sites can't apply a hard delete for
//! either table, so a category is deleted, and an item taken out of one, through
//! `deleted_datetime`.

use crate::{
    NullableUpdate,
    item::category::{
        UpsertCategoryError, UpsertItemCategoryJoinError, category_errors,
        item_category_join_errors, upsert_category_unchecked, upsert_item_category_join_unchecked,
    },
    nullable_update,
    service_provider::ServiceContext,
};
use chrono::Utc;
use repository::{
    CategoryRow, CategoryRowRepository, EqualFilter, RepositoryError, StorageConnection,
    item_category::{ItemCategoryFilter, ItemCategoryRepository},
    item_category_row::{ItemCategoryJoinRow, ItemCategoryJoinRowRepository},
};
use std::collections::HashMap;

pub struct InsertCategory {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub parent_id: Option<String>,
}

/// `None` keeps the saved value.
#[derive(Default)]
pub struct UpdateCategory {
    pub id: String,
    pub name: Option<String>,
    pub description: Option<NullableUpdate<String>>,
    pub parent_id: Option<NullableUpdate<String>>,
    /// `true` deletes the category (it's kept, marked deleted); `false` brings it back.
    pub is_deleted: Option<bool>,
}

#[derive(Debug, PartialEq)]
pub enum SaveCategoryError {
    CategoryAlreadyExists,
    CategoryDoesNotExist,
    /// The first rule the category breaks, in the order `category_errors` checks them.
    Rule(UpsertCategoryError),
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for SaveCategoryError {
    fn from(error: RepositoryError) -> Self {
        SaveCategoryError::DatabaseError(error)
    }
}

/// Every category, deleted ones too, by name.
pub fn categories(ctx: &ServiceContext) -> Result<Vec<CategoryRow>, RepositoryError> {
    let mut categories = CategoryRowRepository::new(&ctx.connection).find_all()?;
    categories.sort_by(|a, b| (a.name.to_lowercase(), &a.id).cmp(&(b.name.to_lowercase(), &b.id)));
    Ok(categories)
}

pub fn insert_category(
    ctx: &ServiceContext,
    input: InsertCategory,
) -> Result<CategoryRow, SaveCategoryError> {
    ctx.connection
        .transaction_sync(|connection| {
            if CategoryRowRepository::new(connection).check_exists_by_id(&input.id)? {
                return Err(SaveCategoryError::CategoryAlreadyExists);
            }
            let InsertCategory {
                id,
                name,
                description,
                parent_id,
            } = input;
            let category = CategoryRow {
                id,
                name,
                description,
                parent_id,
                deleted_datetime: None,
            };
            save_category(connection, None, category)
        })
        .map_err(|error| error.to_inner_error())
}

pub fn update_category(
    ctx: &ServiceContext,
    input: UpdateCategory,
) -> Result<CategoryRow, SaveCategoryError> {
    ctx.connection
        .transaction_sync(|connection| {
            let Some(saved) = CategoryRowRepository::new(connection).find_one_by_id(&input.id)?
            else {
                return Err(SaveCategoryError::CategoryDoesNotExist);
            };
            let UpdateCategory {
                id: _,
                name,
                description,
                parent_id,
                is_deleted,
            } = input;
            let deleted_datetime = match is_deleted {
                None => saved.deleted_datetime,
                Some(false) => None,
                // Deleted again keeps when it first was.
                Some(true) => saved.deleted_datetime.or(Some(Utc::now().naive_utc())),
            };
            let category = CategoryRow {
                id: saved.id.clone(),
                name: name.unwrap_or_else(|| saved.name.clone()),
                description: nullable_update(&description, saved.description.clone()),
                parent_id: nullable_update(&parent_id, saved.parent_id.clone()),
                deleted_datetime,
            };
            save_category(connection, Some(&saved), category)
        })
        .map_err(|error| error.to_inner_error())
}

fn save_category(
    connection: &StorageConnection,
    saved: Option<&CategoryRow>,
    category: CategoryRow,
) -> Result<CategoryRow, SaveCategoryError> {
    if let Some(error) = category_errors(connection, saved, &category)?
        .into_iter()
        .next()
    {
        return Err(SaveCategoryError::Rule(error));
    }
    upsert_category_unchecked(connection, &category)?;
    Ok(category)
}

#[derive(Debug, PartialEq)]
pub enum SetItemCategoryError {
    /// The first rule the join breaks, in the order `item_category_join_errors` checks them.
    Rule(UpsertItemCategoryJoinError),
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for SetItemCategoryError {
    fn from(error: RepositoryError) -> Self {
        SetItemCategoryError::DatabaseError(error)
    }
}

/// The id of the join between an item and a category, as legacy mSupply's sync makes it, so an
/// item is put in a category, taken out and put back through one row.
fn join_id(item_id: &str, category_id: &str) -> String {
    format!("{item_id}-{category_id}")
}

/// Puts the item in the category, if it isn't already. Returns the join.
pub fn assign_item_category(
    ctx: &ServiceContext,
    item_id: &str,
    category_id: &str,
) -> Result<ItemCategoryJoinRow, SetItemCategoryError> {
    ctx.connection
        .transaction_sync(|connection| {
            let id = join_id(item_id, category_id);
            let saved = ItemCategoryJoinRowRepository::new(connection).find_one_by_id(&id)?;
            if let Some(saved) = saved.filter(|saved| saved.deleted_datetime.is_none()) {
                return Ok(saved);
            }
            let join = ItemCategoryJoinRow {
                id,
                category_id: category_id.to_string(),
                deleted_datetime: None,
                item_id: item_id.to_string(),
            };
            save_join(connection, join)
        })
        .map_err(|error| error.to_inner_error())
}

/// Takes the item out of the category, keeping the join marked deleted. Returns the join, or
/// `None` when the item wasn't in the category.
pub fn unassign_item_category(
    ctx: &ServiceContext,
    item_id: &str,
    category_id: &str,
) -> Result<Option<ItemCategoryJoinRow>, SetItemCategoryError> {
    ctx.connection
        .transaction_sync(|connection| {
            // Any join between the two, including ones legacy sync made under another id.
            let joins = ItemCategoryRepository::new(connection).query_by_filter(
                ItemCategoryFilter::new().item_id(EqualFilter::equal_to(item_id.to_string())),
            )?;
            let mut last = None;
            for join in joins
                .into_iter()
                .map(|join| join.item_category_join_row)
                .filter(|join| join.category_id == category_id)
            {
                last = Some(save_join(
                    connection,
                    ItemCategoryJoinRow {
                        deleted_datetime: Some(Utc::now().naive_utc()),
                        ..join
                    },
                )?);
            }
            Ok(last)
        })
        .map_err(|error| error.to_inner_error())
}

fn save_join(
    connection: &StorageConnection,
    join: ItemCategoryJoinRow,
) -> Result<ItemCategoryJoinRow, SetItemCategoryError> {
    if let Some(error) = item_category_join_errors(connection, &join)?
        .into_iter()
        .next()
    {
        return Err(SetItemCategoryError::Rule(error));
    }
    upsert_item_category_join_unchecked(connection, &join)?;
    Ok(join)
}

/// The categories each item is in, deleted categories too, by name. Read in one query per call,
/// for a page of items.
pub fn categories_of_items(
    ctx: &ServiceContext,
    item_ids: &[String],
) -> Result<HashMap<String, Vec<CategoryRow>>, RepositoryError> {
    let joins = ItemCategoryRepository::new(&ctx.connection).query_by_filter(
        ItemCategoryFilter::new().item_id(EqualFilter::equal_any(item_ids.to_vec())),
    )?;
    let category_ids: Vec<String> = joins
        .iter()
        .map(|join| join.item_category_join_row.category_id.clone())
        .collect();
    let categories: HashMap<String, CategoryRow> = CategoryRowRepository::new(&ctx.connection)
        .find_many_by_id(&category_ids)?
        .into_iter()
        .map(|category| (category.id.clone(), category))
        .collect();
    let mut result: HashMap<String, Vec<CategoryRow>> = HashMap::new();
    for join in joins {
        let join = join.item_category_join_row;
        if let Some(category) = categories.get(&join.category_id) {
            let list = result.entry(join.item_id).or_default();
            if !list.iter().any(|listed| listed.id == category.id) {
                list.push(category.clone());
            }
        }
    }
    for list in result.values_mut() {
        list.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::central_records::test_helpers::{changelog_mark, context, logged_since};
    use repository::{
        ChangelogTableName, ItemRow, ItemRowRepository, RowActionType, mock::MockDataInserts,
    };

    fn drugs() -> InsertCategory {
        InsertCategory {
            id: "drugs".to_string(),
            name: "Drugs".to_string(),
            description: Some("Medicines".to_string()),
            parent_id: None,
        }
    }

    fn add_item(ctx: &ServiceContext, id: &str) {
        ItemRowRepository::new(&ctx.connection)
            .upsert_one(&ItemRow {
                id: id.to_string(),
                code: id.to_uppercase(),
                name: id.to_string(),
                ..Default::default()
            })
            .unwrap();
    }

    #[actix_rt::test]
    async fn a_category_is_added_changed_deleted_and_logged_for_sync() {
        let ctx = context("central_records_category_save", MockDataInserts::none()).await;
        let mark = changelog_mark(&ctx.connection);

        let added = insert_category(&ctx, drugs()).unwrap();
        assert_eq!(added.deleted_datetime, None);
        assert_eq!(
            insert_category(&ctx, drugs()),
            Err(SaveCategoryError::CategoryAlreadyExists)
        );
        assert_eq!(
            logged_since(&ctx.connection, mark),
            [(
                ChangelogTableName::Category,
                "drugs".to_string(),
                RowActionType::Upsert
            )]
        );

        let deleted = update_category(
            &ctx,
            UpdateCategory {
                id: "drugs".to_string(),
                description: Some(NullableUpdate { value: None }),
                is_deleted: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(deleted.name, "Drugs");
        assert_eq!(deleted.description, None);
        assert!(deleted.deleted_datetime.is_some());
        // Still listed, as it's kept. Compared without the time, which Postgres stores to the
        // microsecond and the saved row holds to the nanosecond.
        let listed: Vec<(String, bool)> = categories(&ctx)
            .unwrap()
            .into_iter()
            .map(|category| (category.id, category.deleted_datetime.is_some()))
            .collect();
        assert_eq!(listed, [("drugs".to_string(), true)]);

        let restored = update_category(
            &ctx,
            UpdateCategory {
                id: "drugs".to_string(),
                is_deleted: Some(false),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(restored.deleted_datetime, None);
        assert_eq!(
            update_category(
                &ctx,
                UpdateCategory {
                    id: "missing".to_string(),
                    ..Default::default()
                }
            ),
            Err(SaveCategoryError::CategoryDoesNotExist)
        );
    }

    #[actix_rt::test]
    async fn the_category_rules_apply_and_a_refused_save_changes_nothing() {
        let ctx = context("central_records_category_rules", MockDataInserts::none()).await;
        insert_category(&ctx, drugs()).unwrap();
        let mark = changelog_mark(&ctx.connection);

        for (input, error) in [
            (
                InsertCategory {
                    id: "b".to_string(),
                    name: " ".to_string(),
                    ..drugs()
                },
                UpsertCategoryError::NameRequired,
            ),
            (
                InsertCategory {
                    id: "b".to_string(),
                    name: "DRUGS".to_string(),
                    ..drugs()
                },
                UpsertCategoryError::DuplicateName {
                    other_id: "drugs".to_string(),
                },
            ),
            (
                InsertCategory {
                    id: "b".to_string(),
                    name: "B".to_string(),
                    parent_id: Some("missing".to_string()),
                    ..drugs()
                },
                UpsertCategoryError::ParentDoesNotExist,
            ),
        ] {
            assert_eq!(
                insert_category(&ctx, input),
                Err(SaveCategoryError::Rule(error))
            );
        }
        assert_eq!(
            update_category(
                &ctx,
                UpdateCategory {
                    id: "drugs".to_string(),
                    parent_id: Some(NullableUpdate {
                        value: Some("drugs".to_string())
                    }),
                    ..Default::default()
                }
            ),
            Err(SaveCategoryError::Rule(UpsertCategoryError::ParentLoop))
        );
        assert_eq!(logged_since(&ctx.connection, mark), []);
    }

    #[actix_rt::test]
    async fn an_item_is_put_in_a_category_taken_out_and_put_back_through_one_join() {
        let ctx = context(
            "central_records_item_category_join",
            MockDataInserts::none(),
        )
        .await;
        add_item(&ctx, "para");
        insert_category(&ctx, drugs()).unwrap();
        let mark = changelog_mark(&ctx.connection);

        let join = assign_item_category(&ctx, "para", "drugs").unwrap();
        assert_eq!(join.id, "para-drugs");
        assert_eq!(join.deleted_datetime, None);
        assert_eq!(
            logged_since(&ctx.connection, mark),
            [(
                ChangelogTableName::ItemCategoryJoin,
                "para-drugs".to_string(),
                RowActionType::Upsert
            )]
        );
        let ids = |ctx: &ServiceContext| -> Vec<String> {
            categories_of_items(ctx, &["para".to_string()])
                .unwrap()
                .remove("para")
                .unwrap_or_default()
                .into_iter()
                .map(|category| category.id)
                .collect()
        };
        assert_eq!(ids(&ctx), ["drugs"]);

        // Taken out, the join is kept and marked deleted, and logged as an upsert.
        let mark = changelog_mark(&ctx.connection);
        let removed = unassign_item_category(&ctx, "para", "drugs")
            .unwrap()
            .unwrap();
        assert!(removed.deleted_datetime.is_some());
        assert_eq!(
            logged_since(&ctx.connection, mark),
            [(
                ChangelogTableName::ItemCategoryJoin,
                "para-drugs".to_string(),
                RowActionType::Upsert
            )]
        );
        assert!(ids(&ctx).is_empty());
        assert!(
            ItemCategoryJoinRowRepository::new(&ctx.connection)
                .find_one_by_id("para-drugs")
                .unwrap()
                .is_some()
        );
        assert_eq!(unassign_item_category(&ctx, "para", "drugs"), Ok(None));

        assign_item_category(&ctx, "para", "drugs").unwrap();
        assert_eq!(ids(&ctx), ["drugs"]);
    }

    #[actix_rt::test]
    async fn an_item_goes_only_in_a_category_that_exists() {
        let ctx = context(
            "central_records_item_category_rules",
            MockDataInserts::none(),
        )
        .await;
        add_item(&ctx, "para");
        insert_category(&ctx, drugs()).unwrap();
        update_category(
            &ctx,
            UpdateCategory {
                id: "drugs".to_string(),
                is_deleted: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        let mark = changelog_mark(&ctx.connection);

        assert_eq!(
            assign_item_category(&ctx, "missing", "drugs"),
            Err(SetItemCategoryError::Rule(
                UpsertItemCategoryJoinError::ItemDoesNotExist
            ))
        );
        assert_eq!(
            assign_item_category(&ctx, "para", "drugs"),
            Err(SetItemCategoryError::Rule(
                UpsertItemCategoryJoinError::CategoryDoesNotExist
            ))
        );
        assert_eq!(logged_since(&ctx.connection, mark), []);
    }
}
