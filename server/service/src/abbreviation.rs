use crate::record_key::{KeyCase, other_with_key};
use repository::{
    AbbreviationRow, AbbreviationRowRepository, RepositoryError, StorageConnection,
    StorageConnectionManager,
    abbreviation::{Abbreviation, AbbreviationFilter, AbbreviationRepository},
};

pub fn get_all_abbreviations(
    connection_manager: &StorageConnectionManager,
    filter: Option<AbbreviationFilter>,
) -> Result<Vec<Abbreviation>, RepositoryError> {
    let connection = connection_manager.connection()?;
    let repository = AbbreviationRepository::new(&connection);

    let rows = repository.query(filter.clone())?;

    Ok(rows)
}

#[derive(Debug, PartialEq)]
pub enum UpsertAbbreviationError {
    TextRequired,
    ExpansionRequired,
    /// Another abbreviation has the text, so directions couldn't tell which to expand it to.
    DuplicateText {
        other_id: String,
    },
}

/// Adds or updates one abbreviation, which `abbreviation_errors` has passed.
pub fn upsert_abbreviation_unchecked(
    connection: &StorageConnection,
    row: &AbbreviationRow,
) -> Result<(), RepositoryError> {
    AbbreviationRowRepository::new(connection).upsert_one(row)
}

/// Every rule `row` breaks. Directions match an abbreviation whatever its letter case, so the
/// text is unique whatever its letter case too. Abbreviations that already share a text stay
/// editable.
pub fn abbreviation_errors(
    connection: &StorageConnection,
    row: &AbbreviationRow,
) -> Result<Vec<UpsertAbbreviationError>, RepositoryError> {
    let mut errors = Vec::new();
    if row.text.trim().is_empty() {
        errors.push(UpsertAbbreviationError::TextRequired);
    }
    if row.expansion.trim().is_empty() {
        errors.push(UpsertAbbreviationError::ExpansionRequired);
    }

    let repo = AbbreviationRowRepository::new(connection);
    let saved = repo.find_one_by_id(&row.id)?;
    if let Some(other) = other_with_key(
        saved.as_ref().map(|saved| saved.text.as_str()),
        &row.id,
        &row.text,
        KeyCase::Any,
        |text| repo.find_by_trimmed_text_any_case(text),
        |other| &other.id,
    )? {
        errors.push(UpsertAbbreviationError::DuplicateText { other_id: other.id });
    }
    Ok(errors)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_helpers::save_checked;
    use repository::{mock::MockDataInserts, test_db::setup_all};

    fn save(
        connection: &StorageConnection,
        row: &AbbreviationRow,
    ) -> Result<(), Vec<UpsertAbbreviationError>> {
        save_checked(abbreviation_errors(connection, row), || {
            upsert_abbreviation_unchecked(connection, row)
        })
    }

    fn abbreviation(id: &str, text: &str, expansion: &str) -> AbbreviationRow {
        AbbreviationRow {
            id: id.to_string(),
            text: text.to_string(),
            expansion: expansion.to_string(),
        }
    }

    #[actix_rt::test]
    async fn text_and_expansion_are_required() {
        let (_, connection, _, _) =
            setup_all("upsert_abbreviation_required", MockDataInserts::none()).await;

        assert_eq!(
            save(&connection, &abbreviation("a", " ", "")),
            Err(vec![
                UpsertAbbreviationError::TextRequired,
                UpsertAbbreviationError::ExpansionRequired
            ])
        );
    }

    #[actix_rt::test]
    async fn an_abbreviation_cannot_take_another_ones_text() {
        let (_, connection, _, _) =
            setup_all("upsert_abbreviation_duplicate", MockDataInserts::none()).await;
        let duplicate = || {
            Err(vec![UpsertAbbreviationError::DuplicateText {
                other_id: "bd".to_string(),
            }])
        };
        save(&connection, &abbreviation("bd", "bd", "twice a day")).unwrap();
        save(
            &connection,
            &abbreviation("tds", "tds", "three times a day"),
        )
        .unwrap();

        // Whatever spaces or letter case, as directions match it.
        assert_eq!(
            save(&connection, &abbreviation("new", " BD ", "x")),
            duplicate()
        );
        assert_eq!(
            save(&connection, &abbreviation("tds", "bd", "x")),
            duplicate()
        );
        // An abbreviation can change its own text's letter case.
        save(&connection, &abbreviation("bd", "BD", "twice a day")).unwrap();
    }
}
