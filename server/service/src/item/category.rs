//! The rules for item categories and an item's place in one. Neither is ever hard deleted: remote
//! sites have no way to apply it, so both are soft deleted through `deleted_datetime`.

use crate::record_key::{KeyCase, other_active_with_key};
use repository::{
    CategoryRow, CategoryRowRepository, ItemRowRepository, RepositoryError, StorageConnection,
    item_category_row::{ItemCategoryJoinRow, ItemCategoryJoinRowRepository},
};
use std::collections::HashSet;

#[derive(Debug, PartialEq)]
pub enum UpsertCategoryError {
    NameRequired,
    /// Another category under the same parent has the name, which would make them hard to tell
    /// apart in a list.
    DuplicateName {
        other_id: String,
    },
    /// The parent is missing or deleted.
    ParentDoesNotExist,
    /// The category would be its own parent, or the parent of one of its parents.
    ParentLoop,
}

/// Adds or updates one category, which `category_errors` has passed.
pub fn upsert_category_unchecked(
    connection: &StorageConnection,
    row: &CategoryRow,
) -> Result<(), RepositoryError> {
    CategoryRowRepository::new(connection).upsert_one(row)
}

/// Every rule `row` breaks. `saved` is the category with `row.id`, if any. Only a parent the save
/// changes is checked, so a saved category whose parent was deleted stays editable.
pub fn category_errors(
    connection: &StorageConnection,
    saved: Option<&CategoryRow>,
    row: &CategoryRow,
) -> Result<Vec<UpsertCategoryError>, RepositoryError> {
    let mut errors = Vec::new();
    if row.name.trim().is_empty() {
        errors.push(UpsertCategoryError::NameRequired);
    }

    let repo = CategoryRowRepository::new(connection);
    let is_active = |category: &CategoryRow| category.deleted_datetime.is_none();
    // Names are unique per parent, so a saved category under another parent holds no name here.
    let saved_here = saved.filter(|saved| saved.parent_id == row.parent_id);
    if let Some(other_id) = other_active_with_key(
        saved_here,
        row,
        KeyCase::Any,
        |name| {
            Ok(repo
                .find_by_trimmed_name_any_case(name)?
                .into_iter()
                .filter(|other| other.parent_id == row.parent_id)
                .collect())
        },
        |category| &category.id,
        |category| &category.name,
        is_active,
    )? {
        errors.push(UpsertCategoryError::DuplicateName { other_id });
    }

    let parent_changes = saved.is_none_or(|saved| saved.parent_id != row.parent_id);
    if parent_changes && let Some(parent_id) = &row.parent_id {
        // Up the tree from the parent: reaching this category again would be a loop.
        let mut seen = HashSet::new();
        let mut next = Some(parent_id.clone());
        while let Some(id) = next {
            if id == row.id {
                errors.push(UpsertCategoryError::ParentLoop);
                break;
            }
            if !seen.insert(id.clone()) {
                // A loop above the parent, already saved: not this save's doing.
                break;
            }
            let found = repo.find_one_by_id(&id)?;
            if id == *parent_id && !found.as_ref().is_some_and(is_active) {
                errors.push(UpsertCategoryError::ParentDoesNotExist);
                break;
            }
            next = found.and_then(|category| category.parent_id);
        }
    }
    Ok(errors)
}

#[derive(Debug, PartialEq)]
pub enum UpsertItemCategoryJoinError {
    ItemDoesNotExist,
    /// The category is missing or deleted.
    CategoryDoesNotExist,
}

/// Puts an item in a category, or takes it out through `deleted_datetime`. `row` has passed
/// `item_category_join_errors`.
pub fn upsert_item_category_join_unchecked(
    connection: &StorageConnection,
    row: &ItemCategoryJoinRow,
) -> Result<(), RepositoryError> {
    ItemCategoryJoinRowRepository::new(connection).upsert_one(row)
}

/// Every rule `row` breaks. Taking an item out of a category (setting `deleted_datetime`) is
/// always allowed, so a join to a deleted category can be undone.
pub fn item_category_join_errors(
    connection: &StorageConnection,
    row: &ItemCategoryJoinRow,
) -> Result<Vec<UpsertItemCategoryJoinError>, RepositoryError> {
    let mut errors = Vec::new();
    if row.deleted_datetime.is_some() {
        return Ok(errors);
    }
    if !ItemRowRepository::new(connection).check_exists_by_id(&row.item_id)? {
        errors.push(UpsertItemCategoryJoinError::ItemDoesNotExist);
    }
    let category = CategoryRowRepository::new(connection).find_one_by_id(&row.category_id)?;
    if !category.is_some_and(|category| category.deleted_datetime.is_none()) {
        errors.push(UpsertItemCategoryJoinError::CategoryDoesNotExist);
    }
    Ok(errors)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_helpers::save_checked;
    use chrono::NaiveDate;
    use repository::{mock::MockDataInserts, test_db::setup_all};

    fn save(
        connection: &StorageConnection,
        row: &CategoryRow,
    ) -> Result<(), Vec<UpsertCategoryError>> {
        let saved = CategoryRowRepository::new(connection)
            .find_one_by_id(&row.id)
            .unwrap();
        save_checked(category_errors(connection, saved.as_ref(), row), || {
            upsert_category_unchecked(connection, row)
        })
    }

    fn category(id: &str, name: &str, parent_id: Option<&str>) -> CategoryRow {
        CategoryRow {
            id: id.to_string(),
            name: name.to_string(),
            description: None,
            parent_id: parent_id.map(str::to_string),
            deleted_datetime: None,
        }
    }

    #[actix_rt::test]
    async fn a_category_needs_a_name_unique_under_its_parent() {
        let (_, connection, _, _) =
            setup_all("upsert_category_name", MockDataInserts::none()).await;
        save(&connection, &category("drugs", "Drugs", None)).unwrap();
        save(&connection, &category("tabs", "Tablets", Some("drugs"))).unwrap();

        assert_eq!(
            save(&connection, &category("blank", " ", None)),
            Err(vec![UpsertCategoryError::NameRequired])
        );
        assert_eq!(
            save(&connection, &category("again", " drugs", None)),
            Err(vec![UpsertCategoryError::DuplicateName {
                other_id: "drugs".to_string()
            }])
        );
        // The same name under another parent is fine.
        save(&connection, &category("other", "Tablets", None)).unwrap();
        // Moving under a parent that has the name isn't.
        assert_eq!(
            save(&connection, &category("other", "Tablets", Some("drugs"))),
            Err(vec![UpsertCategoryError::DuplicateName {
                other_id: "tabs".to_string()
            }])
        );
        // A deleted category holds on to no name.
        let deleted = CategoryRow {
            deleted_datetime: NaiveDate::from_ymd_opt(2026, 1, 1)
                .unwrap()
                .and_hms_opt(0, 0, 0),
            ..category("tabs", "Tablets", Some("drugs"))
        };
        save(&connection, &deleted).unwrap();
        save(&connection, &category("other", "Tablets", Some("drugs"))).unwrap();
    }

    #[actix_rt::test]
    async fn a_parent_exists_and_makes_no_loop() {
        let (_, connection, _, _) =
            setup_all("upsert_category_parent", MockDataInserts::none()).await;
        save(&connection, &category("a", "A", None)).unwrap();
        save(&connection, &category("b", "B", Some("a"))).unwrap();

        assert_eq!(
            save(&connection, &category("c", "C", Some("missing"))),
            Err(vec![UpsertCategoryError::ParentDoesNotExist])
        );
        assert_eq!(
            save(&connection, &category("a", "A", Some("a"))),
            Err(vec![UpsertCategoryError::ParentLoop])
        );
        assert_eq!(
            save(&connection, &category("a", "A", Some("b"))),
            Err(vec![UpsertCategoryError::ParentLoop])
        );
    }
}
