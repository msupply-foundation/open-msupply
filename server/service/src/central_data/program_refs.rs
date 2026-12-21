//! What the program settings sheets share: references to a program, a name tag and a period
//! schedule, each read once per sheet as they're few. A program is a master list's, so the
//! placeholder program the server needs is refused as its master list is.
use super::{
    cells::{Row, RowError},
    lookup::{FoundReference, InMemory, KeyPart, active_first, differs, find_reference},
};
use crate::master_list::program::programs_of_master_lists;
use repository::{
    NameTagRow, NameTagRowRepository, PeriodScheduleRow, PeriodScheduleRowRepository, ProgramRow,
    RepositoryError, StorageConnection,
};
use util::constants::MISSING_PROGRAM;

pub(super) const PROGRAM_NAME: &str = "program_name";
pub(super) const PROGRAM_ID: &str = "program_id";
pub(super) const NAME_TAG_NAME: &str = "name_tag_name";
pub(super) const NAME_TAG_ID: &str = "name_tag_id";
pub(super) const PERIOD_SCHEDULE_NAME: &str = "period_schedule_name";
pub(super) const PERIOD_SCHEDULE_ID: &str = "period_schedule_id";

/// The programs of lists that are programs, an inactive list's deleted one included. A list made
/// not a program keeps its settings, but isn't found or exported until it's a program again.
pub(super) fn read_programs(
    connection: &StorageConnection,
) -> Result<InMemory<ProgramRow>, RepositoryError> {
    Ok(InMemory::new(programs_of_master_lists(connection)?))
}

pub(super) fn read_name_tags(
    connection: &StorageConnection,
) -> Result<InMemory<NameTagRow>, RepositoryError> {
    Ok(InMemory::new(
        NameTagRowRepository::new(connection).find_all()?,
    ))
}

pub(super) fn read_period_schedules(
    connection: &StorageConnection,
) -> Result<InMemory<PeriodScheduleRow>, RepositoryError> {
    Ok(InMemory::new(
        PeriodScheduleRowRepository::new(connection).find_all()?,
    ))
}

/// By name, among programs that aren't deleted first, or by id. The placeholder is a row error.
pub(super) fn find_program(programs: &InMemory<ProgramRow>, row: &Row) -> FoundReference<String> {
    let found = find_reference(programs, row, PROGRAM_NAME, PROGRAM_ID, |programs| {
        active_first(programs, |program| program.deleted_datetime.is_none())
    })?;
    Ok(match found {
        Ok(Some(Some(id))) if id == MISSING_PROGRAM => Err(protected_error(row)),
        found => found,
    })
}

pub(super) fn find_name_tag(tags: &InMemory<NameTagRow>, row: &Row) -> FoundReference<String> {
    find_reference(tags, row, NAME_TAG_NAME, NAME_TAG_ID, |tags| tags)
}

pub(super) fn find_period_schedule(
    schedules: &InMemory<PeriodScheduleRow>,
    row: &Row,
) -> FoundReference<String> {
    find_reference(
        schedules,
        row,
        PERIOD_SCHEDULE_NAME,
        PERIOD_SCHEDULE_ID,
        |schedules| schedules,
    )
}

/// On the column the row found the program by.
pub(super) fn protected_error(row: &Row) -> RowError {
    row.error(
        row.reference_column(PROGRAM_NAME, PROGRAM_ID),
        format!("{MISSING_PROGRAM} is protected, as the server needs it, so import can't change its settings"),
    )
}

/// The program in a record's lookup key, for `key_conflict`. `given` is the row's.
pub(super) fn program_part<'a, D>(
    programs: &'a InMemory<ProgramRow>,
    given: Option<&str>,
    saved_id: &'a str,
) -> KeyPart<'a, D> {
    KeyPart::in_memory(
        programs,
        differs(given, saved_id),
        PROGRAM_NAME,
        PROGRAM_ID,
        saved_id,
    )
}

/// The name tag in a record's lookup key, for `key_conflict`. `given` is the row's.
pub(super) fn name_tag_part<'a, D>(
    tags: &'a InMemory<NameTagRow>,
    given: Option<&str>,
    saved_id: &'a str,
) -> KeyPart<'a, D> {
    KeyPart::in_memory(
        tags,
        differs(given, saved_id),
        NAME_TAG_NAME,
        NAME_TAG_ID,
        saved_id,
    )
}
