//! A program's settings let the stores whose name has a tag order by the program, for the periods
//! of one schedule. Its order types say how much and how often.
use repository::{
    ProgramRequisitionOrderTypeRowRepository, ProgramRequisitionSettingsRow,
    ProgramRequisitionSettingsRowRepository, RepositoryError, StorageConnection,
};
use util::constants::MISSING_PROGRAM;

#[derive(Debug, PartialEq)]
pub enum UpsertProgramSettingsError {
    /// The `MISSING_PROGRAM` placeholder, which the server needs as it is.
    Protected,
    /// The program already has settings for the tag.
    DuplicateSettings { other_id: String },
}

/// Adds or updates one setting, which `program_settings_errors` has passed.
pub fn upsert_program_settings_unchecked(
    connection: &StorageConnection,
    row: &ProgramRequisitionSettingsRow,
) -> Result<(), RepositoryError> {
    ProgramRequisitionSettingsRowRepository::new(connection).upsert_one(row)
}

/// Removes the setting and its order types, as sync from legacy mSupply does when a tag is taken
/// off a program.
pub fn delete_program_settings(
    connection: &StorageConnection,
    id: &str,
) -> Result<(), RepositoryError> {
    connection
        .transaction_sync(|connection| {
            let order_types = ProgramRequisitionOrderTypeRowRepository::new(connection);
            for order_type in
                order_types.find_many_by_program_requisition_settings_ids(&[id.to_string()])?
            {
                order_types.delete(&order_type.id)?;
            }
            ProgramRequisitionSettingsRowRepository::new(connection).delete(id)
        })
        .map_err(|error| error.to_inner_error())
}

/// The program's settings for the tag, in id order: one, unless legacy mSupply sent more.
pub fn find_program_settings(
    connection: &StorageConnection,
    program_id: &str,
    name_tag_id: &str,
) -> Result<Vec<ProgramRequisitionSettingsRow>, RepositoryError> {
    let mut settings: Vec<_> = ProgramRequisitionSettingsRowRepository::new(connection)
        .find_many_by_program_id(program_id)?
        .into_iter()
        .filter(|settings| settings.name_tag_id == name_tag_id)
        .collect();
    settings.sort_by(|a, b| a.id.cmp(&b.id));
    Ok(settings)
}

/// Every rule `row` breaks. Only what the save changes is checked. The caller finds its program,
/// tag and schedule, so a missing one isn't checked here.
pub fn program_settings_errors(
    connection: &StorageConnection,
    saved: Option<&ProgramRequisitionSettingsRow>,
    row: &ProgramRequisitionSettingsRow,
) -> Result<Vec<UpsertProgramSettingsError>, RepositoryError> {
    let mut errors = Vec::new();
    if row.program_id == MISSING_PROGRAM {
        errors.push(UpsertProgramSettingsError::Protected);
    }
    let key_changes = saved.is_none_or(|saved| {
        (&saved.program_id, &saved.name_tag_id) != (&row.program_id, &row.name_tag_id)
    });
    if key_changes
        && let Some(other) = find_program_settings(connection, &row.program_id, &row.name_tag_id)?
            .into_iter()
            .find(|other| other.id != row.id)
    {
        errors.push(UpsertProgramSettingsError::DuplicateSettings { other_id: other.id });
    }
    Ok(errors)
}

/// The Malaria program, the District tag, and the Monthly and Quarterly schedules, which a setting
/// refers to.
#[cfg(test)]
pub(crate) fn insert_program_fixture(connection: &StorageConnection) {
    use repository::{
        ContextRow, ContextRowRepository, MasterListRow, MasterListRowRepository, NameTagRow,
        NameTagRowRepository, PeriodScheduleRow, PeriodScheduleRowRepository, ProgramRow,
        ProgramRowRepository,
    };
    let id = "malaria".to_string();
    MasterListRowRepository::new(connection)
        .upsert_one(&MasterListRow {
            id: id.clone(),
            name: "Malaria".to_string(),
            is_active: true,
            ..Default::default()
        })
        .unwrap();
    ContextRowRepository::new(connection)
        .upsert_one(&ContextRow {
            id: id.clone(),
            name: "Malaria".to_string(),
        })
        .unwrap();
    ProgramRowRepository::new(connection)
        .upsert_one(&ProgramRow {
            id: id.clone(),
            master_list_id: Some(id.clone()),
            name: "Malaria".to_string(),
            context_id: id,
            is_immunisation: false,
            elmis_code: None,
            deleted_datetime: None,
        })
        .unwrap();
    NameTagRowRepository::new(connection)
        .upsert_one(&NameTagRow {
            id: "district".to_string(),
            name: "District".to_string(),
        })
        .unwrap();
    for (id, name) in [("monthly", "Monthly"), ("quarterly", "Quarterly")] {
        PeriodScheduleRowRepository::new(connection)
            .upsert_one(&PeriodScheduleRow {
                id: id.to_string(),
                name: name.to_string(),
            })
            .unwrap();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_helpers::save_checked;
    use repository::{ProgramRequisitionOrderTypeRow, mock::MockDataInserts, test_db::setup_all};

    fn save(
        connection: &StorageConnection,
        row: &ProgramRequisitionSettingsRow,
    ) -> Result<(), Vec<UpsertProgramSettingsError>> {
        let saved = ProgramRequisitionSettingsRowRepository::new(connection)
            .find_one_by_id(&row.id)
            .unwrap();
        save_checked(
            program_settings_errors(connection, saved.as_ref(), row),
            || upsert_program_settings_unchecked(connection, row),
        )
    }

    fn settings(
        id: &str,
        program_id: &str,
        period_schedule_id: &str,
    ) -> ProgramRequisitionSettingsRow {
        ProgramRequisitionSettingsRow {
            id: id.to_string(),
            name_tag_id: "district".to_string(),
            program_id: program_id.to_string(),
            period_schedule_id: period_schedule_id.to_string(),
        }
    }

    // covers: OMS-REG-CDIO-01.241, .242

    #[actix_rt::test]
    async fn a_program_has_one_setting_per_tag_and_deleting_it_takes_its_order_types() {
        let (_, connection, _, _) =
            setup_all("upsert_program_settings", MockDataInserts::none()).await;
        insert_program_fixture(&connection);
        save(&connection, &settings("a", "malaria", "monthly")).unwrap();
        // The schedule can change.
        save(&connection, &settings("a", "malaria", "quarterly")).unwrap();
        assert_eq!(
            save(&connection, &settings("b", "malaria", "monthly")),
            Err(vec![UpsertProgramSettingsError::DuplicateSettings {
                other_id: "a".to_string()
            }])
        );
        assert_eq!(
            save(&connection, &settings("c", MISSING_PROGRAM, "monthly")),
            Err(vec![UpsertProgramSettingsError::Protected])
        );

        let order_types = ProgramRequisitionOrderTypeRowRepository::new(&connection);
        order_types
            .upsert_one(&ProgramRequisitionOrderTypeRow {
                id: "normal".to_string(),
                program_requisition_settings_id: "a".to_string(),
                name: "Normal".to_string(),
                ..Default::default()
            })
            .unwrap();
        delete_program_settings(&connection, "a").unwrap();
        assert_eq!(
            find_program_settings(&connection, "malaria", "district").unwrap(),
            vec![]
        );
        assert_eq!(order_types.find_all().unwrap(), vec![]);
    }
}
