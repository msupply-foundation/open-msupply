use crate::{
    master_list::program::is_master_list_program,
    program::upsert_settings::delete_program_settings,
    record_key::{KeyCase, other_with_key},
};
use repository::{
    NameTagJoinRepository, NameTagRow, NameTagRowRepository,
    ProgramRequisitionSettingsRowRepository, RepositoryError, StorageConnection,
};

#[derive(Debug, PartialEq)]
pub enum UpsertNameTagError {
    NameRequired,
    /// Another tag has the name, in any letter case, as sync from legacy mSupply finds a
    /// program's tags by name.
    DuplicateName {
        other_id: String,
    },
}

#[derive(Debug, PartialEq)]
pub enum DeleteNameTagError {
    /// A program's settings use the tag: the first found. A list made not a program isn't one.
    InUse {
        program_id: String,
    },
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for DeleteNameTagError {
    fn from(error: RepositoryError) -> Self {
        DeleteNameTagError::DatabaseError(error)
    }
}

/// Adds or updates one tag, which `name_tag_errors` has passed.
pub fn upsert_name_tag_unchecked(
    connection: &StorageConnection,
    row: &NameTagRow,
) -> Result<(), RepositoryError> {
    NameTagRowRepository::new(connection).upsert_one(row)
}

/// Every rule `row` breaks. Only a save that brings in a clash is checked, so tags that already
/// share a name stay editable.
pub fn name_tag_errors(
    connection: &StorageConnection,
    row: &NameTagRow,
) -> Result<Vec<UpsertNameTagError>, RepositoryError> {
    let mut errors = Vec::new();
    if row.name.trim().is_empty() {
        errors.push(UpsertNameTagError::NameRequired);
    }
    let repo = NameTagRowRepository::new(connection);
    let saved = repo.find_one_by_id(&row.id)?;
    if let Some(other) = other_with_key(
        saved.as_ref().map(|saved| saved.name.as_str()),
        &row.id,
        &row.name,
        KeyCase::Any,
        |name| repo.find_by_trimmed_name_any_case(name),
        |other| &other.id,
    )? {
        errors.push(UpsertNameTagError::DuplicateName { other_id: other.id });
    }
    Ok(errors)
}

/// Removes the tag and takes it off every name that has it, unless a program's settings use it.
/// The settings a list made not a program kept go with it, as nothing else can delete them.
pub fn delete_name_tag(connection: &StorageConnection, id: &str) -> Result<(), DeleteNameTagError> {
    connection
        .transaction_sync(|connection| -> Result<(), DeleteNameTagError> {
            let mut kept = Vec::new();
            for settings in ProgramRequisitionSettingsRowRepository::new(connection)
                .find_many_by_name_tag_id(id)?
            {
                // The placeholder's list is always a program, so a tag only its settings use, as
                // legacy sync can leave, is never deleted: its settings can't be either.
                if is_master_list_program(connection, &settings.program_id)? {
                    return Err(DeleteNameTagError::InUse {
                        program_id: settings.program_id,
                    });
                }
                kept.push(settings.id);
            }
            for settings_id in kept {
                delete_program_settings(connection, &settings_id)?;
            }
            let joins = NameTagJoinRepository::new(connection);
            for join in joins.find_many_by_name_tag_id(id)? {
                joins.delete(&join.id)?;
            }
            NameTagRowRepository::new(connection).delete(id)?;
            Ok(())
        })
        .map_err(|error| error.to_inner_error())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        master_list::program::{MasterListProgram, upsert_master_list_program_unchecked},
        test_helpers::save_checked,
    };
    use repository::{
        MasterListRowRepository, NameRow, NameRowRepository, NameTagJoinRow,
        ProgramRequisitionOrderTypeRow, ProgramRequisitionOrderTypeRowRepository,
        ProgramRequisitionSettingsRow, mock::MockDataInserts, test_db::setup_all,
    };

    fn save(
        connection: &StorageConnection,
        row: &NameTagRow,
    ) -> Result<(), Vec<UpsertNameTagError>> {
        save_checked(name_tag_errors(connection, row), || {
            upsert_name_tag_unchecked(connection, row)
        })
    }

    fn tag(id: &str, name: &str) -> NameTagRow {
        NameTagRow {
            id: id.to_string(),
            name: name.to_string(),
        }
    }

    // covers: OMS-REG-CDIO-01.229

    #[actix_rt::test]
    async fn a_tag_cannot_take_another_tags_name_in_any_letter_case() {
        let (_, connection, _, _) =
            setup_all("upsert_name_tag_duplicate", MockDataInserts::none()).await;
        let duplicate = || {
            Err(vec![UpsertNameTagError::DuplicateName {
                other_id: "district".to_string(),
            }])
        };
        save(&connection, &tag("district", "District")).unwrap();
        save(&connection, &tag("region", "Region")).unwrap();

        assert_eq!(save(&connection, &tag("new", " district ")), duplicate());
        assert_eq!(save(&connection, &tag("region", "DISTRICT")), duplicate());
        assert_eq!(
            save(&connection, &tag("new", " ")),
            Err(vec![UpsertNameTagError::NameRequired])
        );
        // A tag can change its own name's letter case.
        save(&connection, &tag("district", "DISTRICT")).unwrap();
    }

    // covers: OMS-REG-CDIO-01.230

    #[actix_rt::test]
    async fn a_deleted_tag_leaves_its_names_unless_a_programs_settings_use_it() {
        let (_, connection, _, _) = setup_all("delete_name_tag", MockDataInserts::none()).await;
        // Adds the District tag.
        crate::program::upsert_settings::insert_program_fixture(&connection);
        NameRowRepository::new(&connection)
            .upsert_one(&NameRow {
                id: "clinic".to_string(),
                ..Default::default()
            })
            .unwrap();
        NameTagJoinRepository::new(&connection)
            .upsert_one(&NameTagJoinRow {
                id: "clinic_district".to_string(),
                name_tag_id: "district".to_string(),
                name_id: "clinic".to_string(),
            })
            .unwrap();
        let settings = ProgramRequisitionSettingsRowRepository::new(&connection);
        settings
            .upsert_one(&ProgramRequisitionSettingsRow {
                id: "malaria_district".to_string(),
                name_tag_id: "district".to_string(),
                program_id: "malaria".to_string(),
                period_schedule_id: "monthly".to_string(),
            })
            .unwrap();

        assert_eq!(
            delete_name_tag(&connection, "district"),
            Err(DeleteNameTagError::InUse {
                program_id: "malaria".to_string()
            })
        );
        let order_types = ProgramRequisitionOrderTypeRowRepository::new(&connection);
        order_types
            .upsert_one(&ProgramRequisitionOrderTypeRow {
                id: "normal".to_string(),
                program_requisition_settings_id: "malaria_district".to_string(),
                name: "Normal".to_string(),
                ..Default::default()
            })
            .unwrap();
        // Once Malaria isn't a program, its kept settings and their order types go with the tag.
        let malaria = MasterListRowRepository::new(&connection)
            .find_one_by_id("malaria")
            .unwrap()
            .unwrap();
        upsert_master_list_program_unchecked(&connection, &malaria, &MasterListProgram::default())
            .unwrap();
        delete_name_tag(&connection, "district").unwrap();
        assert_eq!(settings.find_all().unwrap(), vec![]);
        assert_eq!(order_types.find_all().unwrap(), vec![]);
        assert_eq!(
            NameTagRowRepository::new(&connection).find_all().unwrap(),
            vec![]
        );
        assert_eq!(
            NameTagJoinRepository::new(&connection).find_all().unwrap(),
            vec![]
        );
    }
}
