use crate::record_key::{KeyCase, other_with_key};
use repository::{
    PeriodScheduleRow, PeriodScheduleRowRepository, RepositoryError, StorageConnection,
};

#[derive(Debug, PartialEq)]
pub enum UpsertPeriodScheduleError {
    NameRequired,
    /// Another schedule has the name, which would make lookups by name ambiguous.
    DuplicateName {
        other_id: String,
    },
}

/// Adds or updates one schedule, which `period_schedule_errors` has passed.
pub fn upsert_period_schedule_unchecked(
    connection: &StorageConnection,
    row: &PeriodScheduleRow,
) -> Result<(), RepositoryError> {
    PeriodScheduleRowRepository::new(connection).upsert_one(row)
}

/// Every rule `row` breaks. Only a save that brings in a clash is checked, so schedules that
/// already share a name stay editable.
pub fn period_schedule_errors(
    connection: &StorageConnection,
    row: &PeriodScheduleRow,
) -> Result<Vec<UpsertPeriodScheduleError>, RepositoryError> {
    let mut errors = Vec::new();
    if row.name.trim().is_empty() {
        errors.push(UpsertPeriodScheduleError::NameRequired);
    }
    let repo = PeriodScheduleRowRepository::new(connection);
    let saved = repo.find_one_by_id(&row.id)?;
    if let Some(other) = other_with_key(
        saved.as_ref().map(|saved| saved.name.as_str()),
        &row.id,
        &row.name,
        KeyCase::Exact,
        |name| repo.find_by_trimmed_name(name),
        |other| &other.id,
    )? {
        errors.push(UpsertPeriodScheduleError::DuplicateName { other_id: other.id });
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
        row: &PeriodScheduleRow,
    ) -> Result<(), Vec<UpsertPeriodScheduleError>> {
        save_checked(period_schedule_errors(connection, row), || {
            upsert_period_schedule_unchecked(connection, row)
        })
    }

    fn schedule(id: &str, name: &str) -> PeriodScheduleRow {
        PeriodScheduleRow {
            id: id.to_string(),
            name: name.to_string(),
        }
    }

    // covers: OMS-REG-CDIO-01.236

    #[actix_rt::test]
    async fn a_schedule_cannot_take_another_schedules_name() {
        let (_, connection, _, _) =
            setup_all("upsert_period_schedule_duplicate", MockDataInserts::none()).await;
        save(&connection, &schedule("monthly", "Monthly")).unwrap();
        assert_eq!(
            save(&connection, &schedule("new", " Monthly ")),
            Err(vec![UpsertPeriodScheduleError::DuplicateName {
                other_id: "monthly".to_string()
            }])
        );
        assert_eq!(
            save(&connection, &schedule("new", "")),
            Err(vec![UpsertPeriodScheduleError::NameRequired])
        );
        // Letter case counts.
        save(&connection, &schedule("new", "monthly")).unwrap();
        save(&connection, &schedule("monthly", "Monthly orders")).unwrap();
    }
}
