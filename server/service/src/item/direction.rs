//! The rules for an item's directions: the standard instructions a prescriber picks from.

use repository::{
    ItemDirectionRow, ItemDirectionRowRepository, ItemRowRepository, RepositoryError,
    StorageConnection,
};

#[derive(Debug, PartialEq)]
pub enum UpsertItemDirectionError {
    DirectionsRequired,
    ItemDoesNotExist,
}

/// Adds or updates one direction, which `item_direction_errors` has passed.
pub fn upsert_item_direction_unchecked(
    connection: &StorageConnection,
    row: &ItemDirectionRow,
) -> Result<(), RepositoryError> {
    ItemDirectionRowRepository::new(connection).upsert_one(row)
}

/// Remote sites apply the delete, so a direction is removed rather than hidden.
pub fn delete_item_direction(
    connection: &StorageConnection,
    id: &str,
) -> Result<(), RepositoryError> {
    ItemDirectionRowRepository::new(connection).delete(id)
}

/// Every rule `row` breaks. `saved` is the direction with `row.id`, if any.
pub fn item_direction_errors(
    connection: &StorageConnection,
    saved: Option<&ItemDirectionRow>,
    row: &ItemDirectionRow,
) -> Result<Vec<UpsertItemDirectionError>, RepositoryError> {
    let mut errors = Vec::new();
    if row.directions.trim().is_empty() {
        errors.push(UpsertItemDirectionError::DirectionsRequired);
    }
    if saved.is_none_or(|saved| saved.item_id != row.item_id)
        && !ItemRowRepository::new(connection).check_exists_by_id(&row.item_id)?
    {
        errors.push(UpsertItemDirectionError::ItemDoesNotExist);
    }
    Ok(errors)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_helpers::save_checked;
    use repository::{ItemRow, mock::MockDataInserts, test_db::setup_all};

    #[actix_rt::test]
    async fn a_direction_needs_text_and_an_item() {
        let (_, connection, _, _) =
            setup_all("upsert_item_direction", MockDataInserts::none()).await;
        ItemRowRepository::new(&connection)
            .upsert_one(&ItemRow {
                id: "para".to_string(),
                code: "PARA".to_string(),
                ..Default::default()
            })
            .unwrap();
        let save = |row: &ItemDirectionRow| {
            save_checked(item_direction_errors(&connection, None, row), || {
                upsert_item_direction_unchecked(&connection, row)
            })
        };
        let direction = |directions: &str, item_id: &str| ItemDirectionRow {
            id: "d".to_string(),
            directions: directions.to_string(),
            priority: 1,
            item_id: item_id.to_string(),
        };

        assert_eq!(
            save(&direction(" ", "para")),
            Err(vec![UpsertItemDirectionError::DirectionsRequired])
        );
        assert_eq!(
            save(&direction("Twice a day", "missing")),
            Err(vec![UpsertItemDirectionError::ItemDoesNotExist])
        );
        save(&direction("Twice a day", "para")).unwrap();
        delete_item_direction(&connection, "d").unwrap();
        assert_eq!(
            ItemDirectionRowRepository::new(&connection)
                .find_one_by_id("d")
                .unwrap(),
            None
        );
    }
}
