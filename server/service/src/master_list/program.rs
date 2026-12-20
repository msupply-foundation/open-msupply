//! A master list can be a program. Legacy mSupply keeps the two as one record; here the list's
//! program and the program's permission context are kept in step with the list: named after it,
//! deleted while it's inactive or not a program, and brought back with it. A program's
//! `deleted_datetime` can't say why it was deleted, so a list made not a program also clears its
//! program's `master_list_id`: an inactive list is a program only while its program is linked.
use repository::{
    ContextRow, ContextRowRepository, MasterListRow, MasterListRowRepository, ProgramRow,
    ProgramRowRepository, RepositoryError, StorageConnection,
};
use std::collections::HashMap;

/// Whether a master list is a program, and the program's own fields.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct MasterListProgram {
    pub is_program: bool,
    /// `false` for a list that isn't a program.
    pub is_immunisation: bool,
    /// `None` for a list that isn't a program.
    pub elmis_code: Option<String>,
}

impl MasterListProgram {
    /// `program` is the one linked to the list, a deleted one included. An inactive list's program
    /// is deleted with it, but the list is still a program, so making it active brings it back.
    pub fn of(master_list: &MasterListRow, program: Option<&ProgramRow>) -> Self {
        match program.filter(|program| program.deleted_datetime.is_none() || !master_list.is_active)
        {
            Some(program) => MasterListProgram {
                is_program: true,
                is_immunisation: program.is_immunisation,
                elmis_code: program.elmis_code.clone(),
            },
            None => MasterListProgram::default(),
        }
    }
}

#[derive(Debug, PartialEq)]
pub enum UpsertMasterListProgramError {
    ImmunisationNotProgram,
    ElmisCodeNotProgram,
}

/// The list's program, a deleted one included. Legacy mSupply gives a program its list's id.
pub fn find_master_list_program(
    connection: &StorageConnection,
    master_list_id: &str,
) -> Result<Option<ProgramRow>, RepositoryError> {
    Ok(ProgramRowRepository::new(connection)
        .find_many_by_id(&[master_list_id.to_string()])?
        .pop()
        .filter(|program| program.master_list_id.as_deref() == Some(master_list_id)))
}

/// Whether the program is a master list's, as `MasterListProgram::of` tells it. A program whose
/// list was made not a program isn't.
pub fn is_master_list_program(
    connection: &StorageConnection,
    program_id: &str,
) -> Result<bool, RepositoryError> {
    let Some(master_list) = MasterListRowRepository::new(connection).find_one_by_id(program_id)?
    else {
        return Ok(false);
    };
    let program = find_master_list_program(connection, program_id)?;
    Ok(MasterListProgram::of(&master_list, program.as_ref()).is_program)
}

/// Every master list's program, by list id, deleted ones included.
pub fn master_list_programs(
    connection: &StorageConnection,
) -> Result<HashMap<String, ProgramRow>, RepositoryError> {
    Ok(ProgramRowRepository::new(connection)
        .find_all_including_deleted()?
        .into_iter()
        .filter(|program| program.master_list_id.as_ref() == Some(&program.id))
        .map(|program| (program.id.clone(), program))
        .collect())
}

/// The programs of the lists that are programs, as `MasterListProgram::of` tells them: an
/// inactive list's program is one, deleted with it; a program whose list was made not a program
/// isn't.
pub fn programs_of_master_lists(
    connection: &StorageConnection,
) -> Result<Vec<ProgramRow>, RepositoryError> {
    let programs = master_list_programs(connection)?;
    Ok(MasterListRowRepository::new(connection)
        .find_all()?
        .into_iter()
        .filter_map(|master_list| {
            let program = programs.get(&master_list.id)?;
            MasterListProgram::of(&master_list, Some(program))
                .is_program
                .then(|| program.clone())
        })
        .collect())
}

/// Every rule `program` breaks. Whether a list is a program can change whether or not it's active.
pub fn master_list_program_errors(
    program: &MasterListProgram,
) -> Vec<UpsertMasterListProgramError> {
    let mut errors = Vec::new();
    if !program.is_program {
        if program.is_immunisation {
            errors.push(UpsertMasterListProgramError::ImmunisationNotProgram);
        }
        if program.elmis_code.is_some() {
            errors.push(UpsertMasterListProgramError::ElmisCodeNotProgram);
        }
    }
    errors
}

/// Writes the list's program and its context, after the list itself, which a new program refers
/// to. `program` has passed `master_list_program_errors`.
pub fn upsert_master_list_program_unchecked(
    connection: &StorageConnection,
    master_list: &MasterListRow,
    program: &MasterListProgram,
) -> Result<(), RepositoryError> {
    let repo = ProgramRowRepository::new(connection);
    // Linked or not, as a program made not one keeps its id, so it comes back as itself.
    let saved = repo
        .find_many_by_id(std::slice::from_ref(&master_list.id))?
        .pop();
    let linked = saved
        .as_ref()
        .filter(|saved| saved.master_list_id.as_deref() == Some(master_list.id.as_str()));
    if !program.is_program {
        if let Some(linked) = linked {
            repo.upsert_one(&ProgramRow {
                master_list_id: None,
                deleted_datetime: linked
                    .deleted_datetime
                    .or_else(|| Some(chrono::Utc::now().naive_utc())),
                ..linked.clone()
            })?;
        }
        return Ok(());
    }
    let context_id = saved
        .as_ref()
        .map_or_else(|| master_list.id.clone(), |saved| saved.context_id.clone());
    let deleted_datetime = match linked {
        _ if master_list.is_active => None,
        Some(linked) if linked.deleted_datetime.is_some() => linked.deleted_datetime,
        _ => Some(chrono::Utc::now().naive_utc()),
    };
    let new = ProgramRow {
        id: master_list.id.clone(),
        master_list_id: Some(master_list.id.clone()),
        name: master_list.name.clone(),
        context_id: context_id.clone(),
        is_immunisation: program.is_immunisation,
        elmis_code: program.elmis_code.clone(),
        deleted_datetime,
    };
    let contexts = ContextRowRepository::new(connection);
    let context = ContextRow {
        id: context_id,
        name: master_list.name.clone(),
    };
    if contexts.find_one_by_id(&context.id)?.as_ref() != Some(&context) {
        contexts.upsert_one(&context)?;
    }
    if saved.as_ref() != Some(&new) {
        repo.upsert_one(&new)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use repository::{mock::MockDataInserts, test_db::setup_all};

    fn list(is_active: bool) -> MasterListRow {
        MasterListRow {
            id: "malaria".to_string(),
            name: "Malaria".to_string(),
            is_active,
            ..Default::default()
        }
    }

    fn a_program(elmis_code: Option<&str>) -> MasterListProgram {
        MasterListProgram {
            is_program: true,
            is_immunisation: false,
            elmis_code: elmis_code.map(str::to_string),
        }
    }

    fn saved_view(
        connection: &StorageConnection,
        master_list: &MasterListRow,
    ) -> MasterListProgram {
        MasterListProgram::of(
            master_list,
            find_master_list_program(connection, &master_list.id)
                .unwrap()
                .as_ref(),
        )
    }

    // covers: OMS-REG-CDIO-01.225, .226

    #[actix_rt::test]
    async fn a_lists_program_follows_its_name_and_active_flag() {
        let (_, connection, _, _) =
            setup_all("upsert_master_list_program", MockDataInserts::none()).await;
        let save = |master_list: &MasterListRow, program: &MasterListProgram| {
            MasterListRowRepository::new(&connection)
                .upsert_one(master_list)
                .unwrap();
            upsert_master_list_program_unchecked(&connection, master_list, program).unwrap();
        };
        let is_a_program = |id: &str| {
            programs_of_master_lists(&connection)
                .unwrap()
                .iter()
                .any(|program| program.id == id)
        };
        let deleted = || {
            find_master_list_program(&connection, "malaria")
                .unwrap()
                .unwrap()
                .deleted_datetime
                .is_some()
        };

        save(&list(true), &a_program(Some("MAL")));
        let program = find_master_list_program(&connection, "malaria")
            .unwrap()
            .unwrap();
        assert_eq!(
            (program.name.as_str(), program.context_id.as_str()),
            ("Malaria", "malaria")
        );
        let renamed = MasterListRow {
            name: "Malaria control".to_string(),
            ..list(true)
        };
        save(&renamed, &a_program(Some("MAL")));
        assert_eq!(
            ContextRowRepository::new(&connection)
                .find_one_by_id("malaria")
                .unwrap()
                .map(|context| context.name),
            Some("Malaria control".to_string())
        );

        // Inactive: deleted, but still a program.
        save(&list(false), &a_program(Some("MAL")));
        assert!(deleted());
        assert_eq!(
            saved_view(&connection, &list(false)),
            a_program(Some("MAL"))
        );
        // Saved again while inactive, it keeps the time it was deleted, where legacy sync stamps
        // a new one.
        let deleted_at = || {
            find_master_list_program(&connection, "malaria")
                .unwrap()
                .unwrap()
                .deleted_datetime
        };
        let first = deleted_at();
        save(&list(false), &a_program(Some("MAL2")));
        assert_eq!(deleted_at(), first);
        save(&list(true), &a_program(Some("MAL")));
        assert!(!deleted());

        // Not a program: deleted and unlinked, so it stays not a program once the list is made
        // inactive, and active again.
        save(&list(true), &MasterListProgram::default());
        let unlinked = ProgramRowRepository::new(&connection)
            .find_many_by_id(&["malaria".to_string()])
            .unwrap()
            .pop()
            .unwrap();
        assert!(unlinked.deleted_datetime.is_some());
        assert_eq!(unlinked.master_list_id, None);
        for is_active in [false, true] {
            save(&list(is_active), &MasterListProgram::default());
            assert_eq!(
                saved_view(&connection, &list(is_active)),
                MasterListProgram::default()
            );
        }
        assert!(!is_a_program("malaria"));

        // A program again: the same record, linked and live.
        save(&list(true), &a_program(None));
        assert!(!deleted());
        assert!(is_a_program("malaria"));
    }

    // covers: OMS-REG-CDIO-01.227

    #[test]
    fn a_list_that_isnt_a_program_has_no_immunisation_flag_or_elmis_code() {
        assert_eq!(
            master_list_program_errors(&MasterListProgram {
                is_program: false,
                is_immunisation: true,
                elmis_code: Some("EML".to_string()),
            }),
            vec![
                UpsertMasterListProgramError::ImmunisationNotProgram,
                UpsertMasterListProgramError::ElmisCodeNotProgram,
            ]
        );
        assert_eq!(master_list_program_errors(&a_program(Some("MAL"))), vec![]);
    }

    // covers: OMS-REG-CDIO-01.226

    #[actix_rt::test]
    async fn a_list_stops_being_a_program_and_is_deleted_in_any_order() {
        let (_, connection, _, _) = setup_all(
            "upsert_master_list_program_any_order",
            MockDataInserts::none(),
        )
        .await;
        let save = |master_list: &MasterListRow, program: &MasterListProgram| {
            MasterListRowRepository::new(&connection)
                .upsert_one(master_list)
                .unwrap();
            upsert_master_list_program_unchecked(&connection, master_list, program).unwrap();
            saved_view(&connection, master_list)
        };
        let not_program = MasterListProgram::default();

        // In one save: a deleted plain master list.
        save(&list(true), &a_program(None));
        assert_eq!(save(&list(false), &not_program), not_program);
        // Active again, it's still a plain master list.
        assert_eq!(save(&list(true), &not_program), not_program);

        // Deleted first, then not a program, then active: plain.
        save(&list(true), &a_program(None));
        save(&list(false), &a_program(None));
        assert_eq!(save(&list(false), &not_program), not_program);
        assert_eq!(save(&list(true), &not_program), not_program);

        // Made a program while deleted: its program is deleted with it, and comes back with it.
        assert_eq!(save(&list(false), &a_program(None)), a_program(None));
        let program = || {
            find_master_list_program(&connection, "malaria")
                .unwrap()
                .unwrap()
        };
        assert!(program().deleted_datetime.is_some());
        save(&list(true), &a_program(None));
        assert_eq!(program().deleted_datetime, None);
    }
}
