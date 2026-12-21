use repository::{
    PaginationOption, RepositoryError, StorageConnection, StorageConnectionManager,
    reason_option::{ReasonOption, ReasonOptionFilter, ReasonOptionRepository, ReasonOptionSort},
    reason_option_row::{ReasonOptionRow, ReasonOptionRowRepository},
};

use crate::{
    ListError, ListResult, get_pagination_or_default, i64_to_u32,
    record_key::{KeyCase, other_active_with_key},
};

pub fn get_reason_options(
    connection_manager: &StorageConnectionManager,
    pagination: Option<PaginationOption>,
    filter: Option<ReasonOptionFilter>,
    sort: Option<ReasonOptionSort>,
) -> Result<ListResult<ReasonOption>, ListError> {
    let pagination = get_pagination_or_default(pagination)?;
    let connection = connection_manager.connection()?;
    let repository = ReasonOptionRepository::new(&connection);

    Ok(ListResult {
        rows: repository.query(pagination, filter.clone(), sort)?,
        count: i64_to_u32(repository.count(filter)?),
    })
}

#[derive(Debug, PartialEq)]
pub enum UpsertReasonOptionError {
    ReasonRequired,
    /// Another active reason of the same type has the text, so a list couldn't tell them apart.
    DuplicateReason {
        other_id: String,
    },
}

/// Adds or updates one reason, which `reason_option_errors` has passed. A reason is never
/// deleted, as remote sites can't apply a delete: it's made inactive.
pub fn upsert_reason_option_unchecked(
    connection: &StorageConnection,
    row: &ReasonOptionRow,
) -> Result<(), RepositoryError> {
    ReasonOptionRowRepository::new(connection).upsert_one(row)
}

/// Every rule `row` breaks. Only what the save brings in counts, so reasons that already share
/// a text stay editable.
pub fn reason_option_errors(
    connection: &StorageConnection,
    row: &ReasonOptionRow,
) -> Result<Vec<UpsertReasonOptionError>, RepositoryError> {
    let mut errors = Vec::new();
    if row.reason.trim().is_empty() {
        errors.push(UpsertReasonOptionError::ReasonRequired);
    }

    let repo = ReasonOptionRowRepository::new(connection);
    let saved = repo.find_one_by_id(&row.id)?;
    // A reason moved to another type brings its text into that type.
    let saved_in_type = saved.as_ref().filter(|saved| saved.r#type == row.r#type);
    if let Some(other_id) = other_active_with_key(
        saved_in_type,
        row,
        KeyCase::Any,
        |reason| repo.find_by_type_and_trimmed_reason_any_case(&row.r#type, reason),
        |row| &row.id,
        |row| &row.reason,
        |row| row.is_active,
    )? {
        errors.push(UpsertReasonOptionError::DuplicateReason { other_id });
    }
    Ok(errors)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_helpers::save_checked;
    use repository::{
        mock::MockDataInserts, reason_option_row::ReasonOptionType, test_db::setup_all,
    };

    fn save(
        connection: &StorageConnection,
        row: &ReasonOptionRow,
    ) -> Result<(), Vec<UpsertReasonOptionError>> {
        save_checked(reason_option_errors(connection, row), || {
            upsert_reason_option_unchecked(connection, row)
        })
    }

    fn reason(id: &str, r#type: ReasonOptionType, text: &str, is_active: bool) -> ReasonOptionRow {
        ReasonOptionRow {
            id: id.to_string(),
            r#type,
            is_active,
            reason: text.to_string(),
        }
    }

    #[actix_rt::test]
    async fn reason_text_is_required() {
        let (_, connection, _, _) =
            setup_all("upsert_reason_option_required", MockDataInserts::none()).await;

        assert_eq!(
            save(
                &connection,
                &reason("a", ReasonOptionType::ReturnReason, " ", true)
            ),
            Err(vec![UpsertReasonOptionError::ReasonRequired])
        );
    }

    #[actix_rt::test]
    async fn an_active_reason_cannot_take_another_active_reasons_text_in_its_type() {
        let (_, connection, _, _) =
            setup_all("upsert_reason_option_duplicate", MockDataInserts::none()).await;
        use ReasonOptionType::*;
        let duplicate = || {
            Err(vec![UpsertReasonOptionError::DuplicateReason {
                other_id: "damaged".to_string(),
            }])
        };
        save(
            &connection,
            &reason("damaged", ReturnReason, "Damaged", true),
        )
        .unwrap();
        save(
            &connection,
            &reason("expired", ReturnReason, "Expired", true),
        )
        .unwrap();

        // Added, renamed, moved into the type or made active with the text.
        assert_eq!(
            save(&connection, &reason("new", ReturnReason, " damaged ", true)),
            duplicate()
        );
        assert_eq!(
            save(
                &connection,
                &reason("expired", ReturnReason, "Damaged", true)
            ),
            duplicate()
        );
        save(
            &connection,
            &reason("other", OpenVialWastage, "Damaged", true),
        )
        .unwrap();
        assert_eq!(
            save(&connection, &reason("other", ReturnReason, "Damaged", true)),
            duplicate()
        );
        save(&connection, &reason("old", ReturnReason, "Damaged", false)).unwrap();
        assert_eq!(
            save(&connection, &reason("old", ReturnReason, "Damaged", true)),
            duplicate()
        );
        // A reason can change its own text's letter case.
        save(
            &connection,
            &reason("damaged", ReturnReason, "DAMAGED", true),
        )
        .unwrap();
    }
}
