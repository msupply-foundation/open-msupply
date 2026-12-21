use repository::{
    NameRowRepository, NameTagJoinRepository, NameTagJoinRow, RepositoryError, StorageConnection,
};

#[derive(Debug, PartialEq)]
pub enum UpsertNameTagJoinError {
    NameDeleted,
    /// Another join already gives the tag to the name.
    DuplicateJoin {
        other_id: String,
    },
}

/// Gives a tag to a name. `row` has passed `name_tag_join_errors`.
pub fn upsert_name_tag_join_unchecked(
    connection: &StorageConnection,
    row: &NameTagJoinRow,
) -> Result<(), RepositoryError> {
    NameTagJoinRepository::new(connection).upsert_one(row)
}

/// Takes the tag off the name.
pub fn delete_name_tag_join(
    connection: &StorageConnection,
    id: &str,
) -> Result<(), RepositoryError> {
    NameTagJoinRepository::new(connection).delete(id)
}

/// The joins that give the tag to the name, in id order: one, unless legacy mSupply sent more or
/// two merged names had the tag.
pub fn find_name_tag_joins(
    connection: &StorageConnection,
    name_tag_id: &str,
    name_id: &str,
) -> Result<Vec<NameTagJoinRow>, RepositoryError> {
    NameTagJoinRepository::new(connection).find_by_tag_and_name(name_tag_id, name_id)
}

/// Every rule `row` breaks. Only what the save changes is checked, so a saved join to a name
/// deleted later stays editable. The caller finds its tag and name, so a missing one isn't
/// checked here.
pub fn name_tag_join_errors(
    connection: &StorageConnection,
    saved: Option<&NameTagJoinRow>,
    row: &NameTagJoinRow,
) -> Result<Vec<UpsertNameTagJoinError>, RepositoryError> {
    let mut errors = Vec::new();
    let tag_changes = saved.is_none_or(|saved| saved.name_tag_id != row.name_tag_id);
    let name_changes = saved.is_none_or(|saved| saved.name_id != row.name_id);
    if name_changes
        && let Some(name) = NameRowRepository::new(connection).find_one_by_id(&row.name_id)?
        && name.deleted_datetime.is_some()
    {
        errors.push(UpsertNameTagJoinError::NameDeleted);
    }
    if (tag_changes || name_changes)
        && let Some(other) = find_name_tag_joins(connection, &row.name_tag_id, &row.name_id)?
            .into_iter()
            .find(|other| other.id != row.id)
    {
        errors.push(UpsertNameTagJoinError::DuplicateJoin { other_id: other.id });
    }
    Ok(errors)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_helpers::save_checked;
    use chrono::NaiveDate;
    use repository::{
        NameRow, NameTagRow, NameTagRowRepository, mock::MockDataInserts, test_db::setup_all,
    };

    fn save(
        connection: &StorageConnection,
        row: &NameTagJoinRow,
    ) -> Result<(), Vec<UpsertNameTagJoinError>> {
        let saved = NameTagJoinRepository::new(connection)
            .find_one_by_id(&row.id)
            .unwrap();
        save_checked(
            name_tag_join_errors(connection, saved.as_ref(), row),
            || upsert_name_tag_join_unchecked(connection, row),
        )
    }

    fn join(id: &str, name_id: &str) -> NameTagJoinRow {
        NameTagJoinRow {
            id: id.to_string(),
            name_tag_id: "district".to_string(),
            name_id: name_id.to_string(),
        }
    }

    // covers: OMS-REG-CDIO-01.232, .234

    #[actix_rt::test]
    async fn a_live_name_has_a_tag_through_one_join() {
        let (_, connection, _, _) =
            setup_all("upsert_name_tag_join", MockDataInserts::none()).await;
        NameTagRowRepository::new(&connection)
            .upsert_one(&NameTagRow {
                id: "district".to_string(),
                name: "District".to_string(),
            })
            .unwrap();
        let names = NameRowRepository::new(&connection);
        names
            .upsert_one(&NameRow {
                id: "clinic".to_string(),
                ..Default::default()
            })
            .unwrap();
        names
            .upsert_one(&NameRow {
                id: "closed".to_string(),
                deleted_datetime: NaiveDate::from_ymd_opt(2025, 1, 1)
                    .unwrap()
                    .and_hms_opt(0, 0, 0),
                ..Default::default()
            })
            .unwrap();

        save(&connection, &join("a", "clinic")).unwrap();
        assert_eq!(
            save(&connection, &join("b", "clinic")),
            Err(vec![UpsertNameTagJoinError::DuplicateJoin {
                other_id: "a".to_string()
            }])
        );
        assert_eq!(
            save(&connection, &join("c", "closed")),
            Err(vec![UpsertNameTagJoinError::NameDeleted])
        );
        // Saved before its name was deleted: stays editable.
        NameTagJoinRepository::new(&connection)
            .upsert_one(&join("c", "closed"))
            .unwrap();
        save(&connection, &join("c", "closed")).unwrap();
        delete_name_tag_join(&connection, "a").unwrap();
        assert_eq!(
            find_name_tag_joins(&connection, "district", "clinic").unwrap(),
            vec![]
        );
    }
}
