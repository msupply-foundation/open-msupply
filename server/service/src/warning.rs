use crate::{RepositoryError, SingleRecordError};
use repository::{
    EqualFilter, StorageConnectionManager, Warning, WarningFilter, WarningRepository,
};

pub fn get_warnings(
    connection_manager: &StorageConnectionManager,
    filter: Option<WarningFilter>,
) -> Result<Vec<Warning>, RepositoryError> {
    let connection = connection_manager.connection()?;
    let repository = WarningRepository::new(&connection);

    let rows = repository.query(filter.clone())?;

    Ok(rows)
}

pub fn get_warning(
    connection_manager: &StorageConnectionManager,
    id: String,
) -> Result<Warning, SingleRecordError> {
    let connection = connection_manager.connection()?;
    let mut result = WarningRepository::new(&connection).query(Some(
        WarningFilter::new().id(EqualFilter::equal_to(id.to_string())),
    ))?;

    if let Some(record) = result.pop() {
        Ok(record)
    } else {
        Err(SingleRecordError::NotFound(id))
    }
}

#[derive(Debug, PartialEq)]
pub enum UpsertWarningError {
    WarningTextRequired,
    /// Another warning has the code, which would make lookups by code ambiguous.
    DuplicateCode {
        other_id: String,
    },
}

/// Adds or updates one warning, which `warning_errors` has passed. There's no delete: remote
/// sites have no way to apply one and the table has no column to hide a warning with.
pub fn upsert_warning_unchecked(
    connection: &repository::StorageConnection,
    row: &repository::WarningRow,
) -> Result<(), RepositoryError> {
    repository::WarningRowRepository::new(connection).upsert_one(row)
}

/// Every rule `row` breaks. `saved` is the warning with `row.id`, if any. A blank code clashes
/// with none, as legacy mSupply's warnings may have none.
pub fn warning_errors(
    connection: &repository::StorageConnection,
    saved: Option<&repository::WarningRow>,
    row: &repository::WarningRow,
) -> Result<Vec<UpsertWarningError>, RepositoryError> {
    let mut errors = Vec::new();
    if row.warning_text.trim().is_empty() {
        errors.push(UpsertWarningError::WarningTextRequired);
    }
    let repo = repository::WarningRowRepository::new(connection);
    if let Some(other) = crate::record_key::other_with_key(
        saved.map(|saved| saved.code.as_str()),
        &row.id,
        &row.code,
        crate::record_key::KeyCase::Exact,
        |code| repo.find_by_trimmed_code(code),
        |other| &other.id,
    )? {
        errors.push(UpsertWarningError::DuplicateCode { other_id: other.id });
    }
    Ok(errors)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_helpers::save_checked;
    use repository::{
        StorageConnection, WarningRow, WarningRowRepository, mock::MockDataInserts,
        test_db::setup_all,
    };

    fn save(
        connection: &StorageConnection,
        row: &WarningRow,
    ) -> Result<(), Vec<UpsertWarningError>> {
        let saved = WarningRowRepository::new(connection)
            .find_one_by_id(&row.id)
            .unwrap();
        save_checked(warning_errors(connection, saved.as_ref(), row), || {
            upsert_warning_unchecked(connection, row)
        })
    }

    fn warning(id: &str, code: &str, text: &str) -> WarningRow {
        WarningRow {
            id: id.to_string(),
            code: code.to_string(),
            warning_text: text.to_string(),
        }
    }

    #[actix_rt::test]
    async fn a_warning_needs_text_and_its_own_code() {
        let (_, connection, _, _) = setup_all("upsert_warning", MockDataInserts::none()).await;
        save(&connection, &warning("a", "DROWSY", "May cause drowsiness")).unwrap();

        assert_eq!(
            save(&connection, &warning("b", "FOOD", " ")),
            Err(vec![UpsertWarningError::WarningTextRequired])
        );
        assert_eq!(
            save(&connection, &warning("b", " DROWSY", "Drowsy")),
            Err(vec![UpsertWarningError::DuplicateCode {
                other_id: "a".to_string()
            }])
        );
        // Letter case counts, and blank codes clash with none.
        save(&connection, &warning("b", "drowsy", "Drowsy")).unwrap();
        save(&connection, &warning("c", "", "One")).unwrap();
        save(&connection, &warning("d", "", "Two")).unwrap();
    }
}
