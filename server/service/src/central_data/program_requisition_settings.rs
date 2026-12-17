use super::{
    CentralDataTable, Change, ExportFilter, ImportTable, RecordCount, RowFailure, RowOutcome,
    SheetImport, SheetStart, add_error,
    cells::{Row, RowError, collect},
    delete::{DELETE_COLUMN, already_deleted_by, check_delete, is_delete},
    fail_if_any, field_changes,
    lookup::{InMemory, find_by_id_or_composite_key, find_saved, key_conflict},
    program_refs::{
        NAME_TAG_ID, NAME_TAG_NAME, PERIOD_SCHEDULE_ID, PERIOD_SCHEDULE_NAME, PROGRAM_ID,
        PROGRAM_NAME, find_name_tag, find_period_schedule, find_program, name_tag_part,
        program_part, protected_error, read_name_tags, read_period_schedules, read_programs,
    },
    sheet::Value,
    sorted_by,
};
use crate::program::upsert_settings::{
    UpsertProgramSettingsError, delete_program_settings, find_program_settings,
    program_settings_errors, upsert_program_settings_unchecked,
};
use repository::{
    NameTagRow, PeriodScheduleRow, ProgramRequisitionSettingsRow,
    ProgramRequisitionSettingsRowRepository, ProgramRow, RepositoryError, StorageConnection,
};
use util::{constants::MISSING_PROGRAM, uuid::uuid};

const ID: &str = "id";
const COLUMNS: &[&str] = &[
    ID,
    PROGRAM_NAME,
    PROGRAM_ID,
    NAME_TAG_NAME,
    NAME_TAG_ID,
    PERIOD_SCHEDULE_NAME,
    PERIOD_SCHEDULE_ID,
    DELETE_COLUMN,
];

/// Which stores order by a program: those whose name has the tag, for the schedule's periods.
/// Matched by `id`, else by its program and tag together, which never change; a row changes the
/// schedule. A deleted record takes its order types with it.
pub(super) struct ProgramRequisitionSettingsTable;

/// The tables a record's references are found in, read once.
pub(super) struct References {
    pub programs: InMemory<ProgramRow>,
    pub tags: InMemory<NameTagRow>,
    pub schedules: InMemory<PeriodScheduleRow>,
}

impl References {
    pub(super) fn read(connection: &StorageConnection) -> Result<Self, RepositoryError> {
        Ok(References {
            programs: read_programs(connection)?,
            tags: read_name_tags(connection)?,
            schedules: read_period_schedules(connection)?,
        })
    }

    /// `Malaria for District`.
    pub(super) fn record(&self, program_id: &str, tag_id: &str) -> String {
        format!(
            "{} for {}",
            self.programs.key_or_id(program_id),
            self.tags.key_or_id(tag_id)
        )
    }
}

impl ImportTable for ProgramRequisitionSettingsTable {
    fn table(&self) -> CentralDataTable {
        CentralDataTable::ProgramRequisitionSettings
    }

    fn columns(&self) -> &'static [&'static str] {
        COLUMNS
    }

    fn text_columns(&self) -> &'static [&'static str] {
        COLUMNS
    }

    fn export(
        &self,
        connection: &StorageConnection,
        filter: &ExportFilter,
    ) -> Result<Vec<Vec<Value>>, RepositoryError> {
        let references = References::read(connection)?;
        let rows = exportable(connection, &references)?
            .into_iter()
            .filter(|settings| matches(filter, &references, settings))
            .map(|settings| {
                let order = (
                    references
                        .programs
                        .key_or_id(&settings.program_id)
                        .to_lowercase(),
                    references
                        .tags
                        .key_or_id(&settings.name_tag_id)
                        .to_lowercase(),
                    settings.id.clone(),
                );
                (order, cells(&settings, &references))
            })
            .collect();
        Ok(sorted_by(rows))
    }

    fn count(
        &self,
        connection: &StorageConnection,
        filter: &ExportFilter,
    ) -> Result<RecordCount, RepositoryError> {
        let references = References::read(connection)?;
        let settings = exportable(connection, &references)?;
        Ok(RecordCount::in_memory(&settings, |settings| {
            matches(filter, &references, settings)
        }))
    }

    fn start_sheet(
        &self,
        connection: &StorageConnection,
        _start: SheetStart,
    ) -> Result<Box<dyn SheetImport>, RepositoryError> {
        // Runs after the master list, name tag and period schedule sheets, so their new records
        // are found.
        Ok(Box::new(ProgramRequisitionSettingsSheet {
            references: References::read(connection)?,
        }))
    }
}

struct ProgramRequisitionSettingsSheet {
    references: References,
}

impl SheetImport for ProgramRequisitionSettingsSheet {
    fn import_row(
        &mut self,
        connection: &StorageConnection,
        row: &Row,
    ) -> Result<RowOutcome, RowFailure> {
        let references = &self.references;
        let mut errors = Vec::new();
        let delete = collect(&mut errors, is_delete(row));
        // For a `DELETE` row too, so a missing reference stops the import.
        let program_id = find_program(&references.programs, row)?;
        let tag_id = find_name_tag(&references.tags, row)?;
        let schedule_id = find_period_schedule(&references.schedules, row)?;
        let key_found = program_id.is_ok() && tag_id.is_ok();
        let references_found = key_found && schedule_id.is_ok();
        let program_id = collect(&mut errors, program_id).flatten();
        let tag_id = collect(&mut errors, tag_id).flatten();
        let schedule_id = collect(&mut errors, schedule_id).flatten();

        let id = row.text(ID);
        let repo = ProgramRequisitionSettingsRowRepository::new(connection);
        let existing = find_saved(
            key_found,
            id.as_deref(),
            &mut errors,
            || {
                find_settings(
                    connection,
                    references,
                    row,
                    id.as_deref(),
                    program_id.as_deref(),
                    tag_id.as_deref(),
                )
            },
            |id| repo.find_one_by_id(id),
        )?;
        let saved = existing.as_ref();
        if saved.is_some_and(|saved| saved.program_id == MISSING_PROGRAM) {
            errors.push(protected_error(row));
            return Err(RowFailure::Invalid(errors));
        }

        if delete {
            fail_if_any(&mut errors)?;
            let Some(saved) = existing else {
                return already_deleted_by(
                    row,
                    program_id.as_ref().zip(tag_id.as_ref()),
                    |(program_id, tag_id)| references.record(program_id, tag_id),
                );
            };
            check_delete(
                row,
                COLUMNS,
                &[NAME_TAG_NAME],
                cells(&saved, references),
                Vec::new(),
            )?;
            delete_program_settings(connection, &saved.id)?;
            return Ok(RowOutcome {
                record: references.record(&saved.program_id, &saved.name_tag_id),
                record_id: saved.id,
                change: Change::Deleted,
                fields: Vec::new(),
            });
        }

        let program_id = program_id.or(saved.map(|saved| saved.program_id.clone()));
        let tag_id = tag_id.or(saved.map(|saved| saved.name_tag_id.clone()));
        let schedule_id = schedule_id.or(saved.map(|saved| saved.period_schedule_id.clone()));
        if references_found {
            row.require_for_new(
                &mut errors,
                "program setting",
                &[
                    (PROGRAM_NAME, program_id.is_none()),
                    (NAME_TAG_NAME, tag_id.is_none()),
                    (PERIOD_SCHEDULE_NAME, schedule_id.is_none()),
                ],
            );
        }
        fail_if_any(&mut errors)?;
        let settings = ProgramRequisitionSettingsRow {
            id: saved
                .map(|saved| saved.id.clone())
                .or(id)
                .unwrap_or_else(uuid),
            program_id: program_id.unwrap_or_default(),
            name_tag_id: tag_id.unwrap_or_default(),
            period_schedule_id: schedule_id.unwrap_or_default(),
        };
        let change = Change::between_upserts(saved, &settings);
        if change != Change::Unchanged {
            for error in program_settings_errors(connection, saved, &settings)? {
                add_error(
                    &mut errors,
                    match error {
                        UpsertProgramSettingsError::Protected => protected_error(row),
                        // Unreachable here: `find_settings` turns a saved program and tag into a
                        // match or a conflict.
                        UpsertProgramSettingsError::DuplicateSettings { other_id } => row.error(
                            row.reference_column(NAME_TAG_NAME, NAME_TAG_ID),
                            format!(
                                "{} already has settings for {}, through {other_id}",
                                references.programs.key_or_id(&settings.program_id),
                                references.tags.key_or_id(&settings.name_tag_id)
                            ),
                        ),
                    },
                );
            }
            fail_if_any(&mut errors)?;
            upsert_program_settings_unchecked(connection, &settings)?;
        }
        Ok(RowOutcome {
            fields: existing
                .map(|saved| {
                    field_changes(
                        COLUMNS,
                        cells(&saved, references),
                        cells(&settings, references),
                    )
                })
                .unwrap_or_default(),
            record: references.record(&settings.program_id, &settings.name_tag_id),
            record_id: settings.id,
            change,
        })
    }
}

/// The saved record a row changes: by id, else by its program and tag together. `Ok(None)` for a
/// row that adds one.
fn find_settings(
    connection: &StorageConnection,
    references: &References,
    row: &Row,
    id: Option<&str>,
    program_id: Option<&str>,
    tag_id: Option<&str>,
) -> Result<Result<Option<ProgramRequisitionSettingsRow>, RowError>, RepositoryError> {
    let repo = ProgramRequisitionSettingsRowRepository::new(connection);
    let by_key = || match (program_id, tag_id) {
        (Some(program_id), Some(tag_id)) => find_program_settings(connection, program_id, tag_id),
        _ => Ok(Vec::new()),
    };
    find_by_id_or_composite_key(
        row,
        id,
        by_key,
        |settings| &settings.id,
        |id| repo.find_one_by_id(id),
        |saved, found, id| {
            let parts = [
                program_part(&references.programs, program_id, &saved.program_id),
                name_tag_part(&references.tags, tag_id, &saved.name_tag_id),
            ];
            key_conflict(row, found, &saved.id, id, &parts, || {
                Ok((references.record(&saved.program_id, &saved.name_tag_id), ()))
            })
        },
    )
}

/// A program's, as a row finds them, but not the placeholder program's.
fn exportable(
    connection: &StorageConnection,
    references: &References,
) -> Result<Vec<ProgramRequisitionSettingsRow>, RepositoryError> {
    let mut settings = ProgramRequisitionSettingsRowRepository::new(connection).find_all()?;
    settings.retain(|settings| {
        settings.program_id != MISSING_PROGRAM
            && references.programs.get(&settings.program_id).is_some()
    });
    Ok(settings)
}

/// By program name or tag name.
fn matches(
    filter: &ExportFilter,
    references: &References,
    settings: &ProgramRequisitionSettingsRow,
) -> bool {
    filter.matches(
        &[
            references.programs.key_or_id(&settings.program_id),
            references.tags.key_or_id(&settings.name_tag_id),
        ],
        None,
    )
}

/// One per column, as the export writes them and the preview shows them.
fn cells(settings: &ProgramRequisitionSettingsRow, references: &References) -> Vec<Value> {
    vec![
        settings.id.clone().into(),
        references
            .programs
            .get(&settings.program_id)
            .map(|program| program.name.clone())
            .into(),
        settings.program_id.clone().into(),
        references
            .tags
            .get(&settings.name_tag_id)
            .map(|tag| tag.name.clone())
            .into(),
        settings.name_tag_id.clone().into(),
        references
            .schedules
            .get(&settings.period_schedule_id)
            .map(|schedule| schedule.name.clone())
            .into(),
        settings.period_schedule_id.clone().into(),
        Value::Empty,
    ]
}
