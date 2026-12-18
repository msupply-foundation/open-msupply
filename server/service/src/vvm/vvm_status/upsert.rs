use crate::record_key::{KeyCase, other_active_with_key};
use repository::{
    RepositoryError, StorageConnection,
    reason_option_row::ReasonOptionRowRepository,
    vvm_status::vvm_status_row::{VVMStatusRow, VVMStatusRowRepository},
};

#[derive(Debug, PartialEq)]
pub enum UpsertVVMStatusError {
    DescriptionRequired,
    CodeRequired,
    /// The reason it links to isn't saved.
    ReasonDoesNotExist,
    /// Another active status has the code, which would make lookups by code ambiguous.
    DuplicateCode {
        other_id: String,
    },
}

/// Adds or updates one VVM status, which `vvm_status_errors` has passed. A status is never
/// deleted, as stock and its history refer to it: it's made inactive.
pub fn upsert_vvm_status_unchecked(
    connection: &StorageConnection,
    row: &VVMStatusRow,
) -> Result<(), RepositoryError> {
    VVMStatusRowRepository::new(connection).upsert_one(row)
}

/// Every rule `row` breaks. Only what the save brings in counts, so a saved status that already
/// breaks one stays editable.
///
/// `priority` orders statuses when stock is picked (with expiry breaking ties), so two statuses
/// may share it.
pub fn vvm_status_errors(
    connection: &StorageConnection,
    row: &VVMStatusRow,
) -> Result<Vec<UpsertVVMStatusError>, RepositoryError> {
    let mut errors = Vec::new();
    if row.description.trim().is_empty() {
        errors.push(UpsertVVMStatusError::DescriptionRequired);
    }
    if row.code.trim().is_empty() {
        errors.push(UpsertVVMStatusError::CodeRequired);
    }

    let repo = VVMStatusRowRepository::new(connection);
    let saved = repo.find_one_by_id(&row.id)?;
    let reason_changed = saved
        .as_ref()
        .is_none_or(|saved| saved.reason_id != row.reason_id);
    if let Some(reason_id) = &row.reason_id
        && reason_changed
        && !ReasonOptionRowRepository::new(connection).check_exists_by_id(reason_id)?
    {
        errors.push(UpsertVVMStatusError::ReasonDoesNotExist);
    }
    if let Some(other_id) = other_active_with_key(
        saved.as_ref(),
        row,
        KeyCase::Exact,
        |code| repo.find_by_trimmed_code(code),
        |row| &row.id,
        |row| &row.code,
        |row| row.is_active,
    )? {
        errors.push(UpsertVVMStatusError::DuplicateCode { other_id });
    }
    Ok(errors)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_helpers::save_checked;
    use repository::{
        mock::MockDataInserts,
        reason_option_row::{ReasonOptionRow, ReasonOptionType},
        test_db::setup_all,
    };

    fn save(
        connection: &StorageConnection,
        row: &VVMStatusRow,
    ) -> Result<(), Vec<UpsertVVMStatusError>> {
        save_checked(vvm_status_errors(connection, row), || {
            upsert_vvm_status_unchecked(connection, row)
        })
    }

    fn status(id: &str, code: &str, is_active: bool) -> VVMStatusRow {
        VVMStatusRow {
            id: id.to_string(),
            description: "Stage 1".to_string(),
            code: code.to_string(),
            priority: 1,
            is_active,
            unusable: false,
            reason_id: None,
        }
    }

    #[actix_rt::test]
    async fn description_and_code_are_required() {
        let (_, connection, _, _) =
            setup_all("upsert_vvm_status_required", MockDataInserts::none()).await;

        assert_eq!(
            save(
                &connection,
                &VVMStatusRow {
                    description: " ".to_string(),
                    ..status("a", "", true)
                }
            ),
            Err(vec![
                UpsertVVMStatusError::DescriptionRequired,
                UpsertVVMStatusError::CodeRequired
            ])
        );
    }

    #[actix_rt::test]
    async fn a_linked_reason_must_be_saved() {
        let (_, connection, _, _) =
            setup_all("upsert_vvm_status_reason", MockDataInserts::none()).await;
        let linked = |reason_id: &str| VVMStatusRow {
            reason_id: Some(reason_id.to_string()),
            ..status("a", "VVM1", true)
        };

        assert_eq!(
            save(&connection, &linked("missing")),
            Err(vec![UpsertVVMStatusError::ReasonDoesNotExist])
        );
        ReasonOptionRowRepository::new(&connection)
            .upsert_one(&ReasonOptionRow {
                id: "expired".to_string(),
                r#type: ReasonOptionType::ClosedVialWastage,
                is_active: true,
                reason: "VVM expired".to_string(),
            })
            .unwrap();
        save(&connection, &linked("expired")).unwrap();
    }

    #[actix_rt::test]
    async fn an_active_status_cannot_take_another_active_statuss_code() {
        let (_, connection, _, _) =
            setup_all("upsert_vvm_status_duplicate_code", MockDataInserts::none()).await;
        let duplicate = || {
            Err(vec![UpsertVVMStatusError::DuplicateCode {
                other_id: "one".to_string(),
            }])
        };
        save(&connection, &status("one", "VVM1", true)).unwrap();
        save(&connection, &status("two", "VVM2", true)).unwrap();

        assert_eq!(
            save(&connection, &status("new", " VVM1 ", true)),
            duplicate()
        );
        assert_eq!(save(&connection, &status("two", "VVM1", true)), duplicate());
        save(&connection, &status("old", "VVM1", false)).unwrap();
        assert_eq!(save(&connection, &status("old", "VVM1", true)), duplicate());
        // Letter case counts, as codes are matched exactly.
        save(&connection, &status("new", "vvm1", true)).unwrap();
        // Priority may be shared.
        save(&connection, &status("three", "VVM3", true)).unwrap();
    }
}
