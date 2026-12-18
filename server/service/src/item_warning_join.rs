use crate::RepositoryError;
use repository::{
    ItemWarning, ItemWarningJoinFilter, ItemWarningJoinRepository, StorageConnectionManager,
};

pub fn get_item_warning_joins(
    connection_manager: &StorageConnectionManager,
    filter: Option<ItemWarningJoinFilter>,
) -> Result<Vec<ItemWarning>, RepositoryError> {
    let connection = connection_manager.connection()?;
    let repository = ItemWarningJoinRepository::new(&connection);

    let rows = repository.query(filter.clone())?;

    Ok(rows)
}

#[derive(Debug, PartialEq)]
pub enum UpsertItemWarningJoinError {
    ItemDoesNotExist,
    WarningDoesNotExist,
    /// The item already has the warning, through another join.
    DuplicateJoin {
        other_id: String,
    },
}

/// Gives an item a warning, or changes its priority. `row` has passed
/// `item_warning_join_errors`. There's no delete: remote sites have no way to apply one and the
/// table has no column to hide a join with.
pub fn upsert_item_warning_join_unchecked(
    connection: &repository::StorageConnection,
    row: &repository::ItemWarningJoinRow,
) -> Result<(), RepositoryError> {
    repository::ItemWarningJoinRowRepository::new(connection).upsert_one(row)
}

/// Every rule `row` breaks. `saved` is the join with `row.id`, if any. Only what the save
/// changes is checked.
pub fn item_warning_join_errors(
    connection: &repository::StorageConnection,
    saved: Option<&repository::ItemWarningJoinRow>,
    row: &repository::ItemWarningJoinRow,
) -> Result<Vec<UpsertItemWarningJoinError>, RepositoryError> {
    let mut errors = Vec::new();
    let item_changes = saved.is_none_or(|saved| saved.item_id != row.item_id);
    let warning_changes = saved.is_none_or(|saved| saved.warning_id != row.warning_id);
    if item_changes
        && !repository::ItemRowRepository::new(connection).check_exists_by_id(&row.item_id)?
    {
        errors.push(UpsertItemWarningJoinError::ItemDoesNotExist);
    }
    if warning_changes
        && !repository::WarningRowRepository::new(connection).check_exists_by_id(&row.warning_id)?
    {
        errors.push(UpsertItemWarningJoinError::WarningDoesNotExist);
    }
    if (item_changes || warning_changes)
        && let Some(other) = ItemWarningJoinRepository::new(connection)
            .query(Some(ItemWarningJoinFilter::new().item_id(
                repository::EqualFilter::equal_to(row.item_id.clone()),
            )))?
            .into_iter()
            .find(|other| {
                other.item_warning_join_row.warning_id == row.warning_id
                    && other.item_warning_join_row.id != row.id
            })
    {
        errors.push(UpsertItemWarningJoinError::DuplicateJoin {
            other_id: other.item_warning_join_row.id,
        });
    }
    Ok(errors)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_helpers::save_checked;
    use repository::{
        ItemRow, ItemRowRepository, ItemWarningJoinRow, StorageConnection, WarningRow,
        WarningRowRepository, mock::MockDataInserts, test_db::setup_all,
    };

    fn save(
        connection: &StorageConnection,
        row: &ItemWarningJoinRow,
    ) -> Result<(), Vec<UpsertItemWarningJoinError>> {
        save_checked(item_warning_join_errors(connection, None, row), || {
            upsert_item_warning_join_unchecked(connection, row)
        })
    }

    fn join(id: &str, item_id: &str, warning_id: &str) -> ItemWarningJoinRow {
        ItemWarningJoinRow {
            id: id.to_string(),
            item_id: item_id.to_string(),
            warning_id: warning_id.to_string(),
            priority: false,
        }
    }

    #[actix_rt::test]
    async fn an_item_has_a_warning_once() {
        let (_, connection, _, _) =
            setup_all("upsert_item_warning_join", MockDataInserts::none()).await;
        ItemRowRepository::new(&connection)
            .upsert_one(&ItemRow {
                id: "para".to_string(),
                code: "PARA".to_string(),
                ..Default::default()
            })
            .unwrap();
        WarningRowRepository::new(&connection)
            .upsert_one(&WarningRow {
                id: "drowsy".to_string(),
                code: "DROWSY".to_string(),
                warning_text: "May cause drowsiness".to_string(),
            })
            .unwrap();

        assert_eq!(
            save(&connection, &join("a", "missing", "drowsy")),
            Err(vec![UpsertItemWarningJoinError::ItemDoesNotExist])
        );
        assert_eq!(
            save(&connection, &join("a", "para", "missing")),
            Err(vec![UpsertItemWarningJoinError::WarningDoesNotExist])
        );
        save(&connection, &join("a", "para", "drowsy")).unwrap();
        assert_eq!(
            save(&connection, &join("b", "para", "drowsy")),
            Err(vec![UpsertItemWarningJoinError::DuplicateJoin {
                other_id: "a".to_string()
            }])
        );
    }
}
