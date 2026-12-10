use super::{
    CentralDataTable, Change, ExportFilter, ImportTable, RecordCount, RowFailure, RowOutcome,
    SheetImport, SheetStart, add_error,
    cells::{Row, keep_or_saved},
    fail_if_any, field_changes,
    lookup::{duplicate_name_error, find_by_id_or_name},
    sheet::Value,
    sorted_by,
};
use crate::period_schedule::upsert::{
    UpsertPeriodScheduleError, period_schedule_errors, upsert_period_schedule_unchecked,
};
use repository::{
    PeriodScheduleRow, PeriodScheduleRowRepository, RepositoryError, StorageConnection,
};
use util::uuid::uuid;

const ID: &str = "id";
const NAME: &str = "name";
const COLUMNS: &[&str] = &[ID, NAME];

/// Matched by `id`, else `name`; with an id, a different name renames the schedule. Never removed,
/// as requisitions refer to its periods.
pub(super) struct PeriodScheduleTable;

impl ImportTable for PeriodScheduleTable {
    fn table(&self) -> CentralDataTable {
        CentralDataTable::PeriodSchedule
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
        let rows = PeriodScheduleRowRepository::new(connection)
            .find_all()?
            .into_iter()
            .filter(|schedule| matches(filter, schedule))
            .map(|schedule| {
                (
                    (schedule.name.to_lowercase(), schedule.id.clone()),
                    cells(&schedule),
                )
            })
            .collect();
        Ok(sorted_by(rows))
    }

    fn count(
        &self,
        connection: &StorageConnection,
        filter: &ExportFilter,
    ) -> Result<RecordCount, RepositoryError> {
        let schedules = PeriodScheduleRowRepository::new(connection).find_all()?;
        Ok(RecordCount::in_memory(&schedules, |schedule| {
            matches(filter, schedule)
        }))
    }

    fn start_sheet(
        &self,
        _connection: &StorageConnection,
        _start: SheetStart,
    ) -> Result<Box<dyn SheetImport>, RepositoryError> {
        Ok(Box::new(PeriodScheduleSheet))
    }
}

struct PeriodScheduleSheet;

impl SheetImport for PeriodScheduleSheet {
    fn import_row(
        &mut self,
        connection: &StorageConnection,
        row: &Row,
    ) -> Result<RowOutcome, RowFailure> {
        let mut errors = Vec::new();
        let id = row.text(ID);
        let name = row.text(NAME);

        let repo = PeriodScheduleRowRepository::new(connection);
        let existing =
            match find_by_id_or_name(&repo, row, NAME, id.as_deref(), name.as_deref(), |_| true)? {
                Ok(existing) => existing,
                // Without it, the row's other checks would treat it as a new schedule.
                Err(e) => {
                    errors.push(e);
                    return Err(RowFailure::Invalid(errors));
                }
            };

        let name = keep_or_saved(name, existing.as_ref().map(|saved| saved.name.as_str()));
        row.require_for_new(&mut errors, "period schedule", &[(NAME, name.is_none())]);
        let schedule = PeriodScheduleRow {
            id: existing
                .as_ref()
                .map(|saved| saved.id.clone())
                .or(id)
                .unwrap_or_else(uuid),
            name: name.unwrap_or_default(),
        };
        let change = Change::between_upserts(existing.as_ref(), &schedule);
        if change != Change::Unchanged {
            for error in period_schedule_errors(connection, &schedule)? {
                add_error(
                    &mut errors,
                    match error {
                        UpsertPeriodScheduleError::NameRequired => {
                            row.error(NAME, "name is required")
                        }
                        UpsertPeriodScheduleError::DuplicateName { other_id } => {
                            duplicate_name_error(
                                row,
                                "period schedule",
                                &other_id,
                                &schedule.name,
                                false,
                            )
                        }
                    },
                );
            }
        }
        fail_if_any(&mut errors)?;
        if change != Change::Unchanged {
            upsert_period_schedule_unchecked(connection, &schedule)?;
        }
        Ok(RowOutcome {
            fields: existing
                .map(|saved| field_changes(COLUMNS, cells(&saved), cells(&schedule)))
                .unwrap_or_default(),
            record: schedule.name,
            record_id: schedule.id,
            change,
        })
    }
}

/// Schedules are few, so they're filtered in memory.
fn matches(filter: &ExportFilter, schedule: &PeriodScheduleRow) -> bool {
    filter.matches(&[&schedule.name], None)
}

/// One per column, as the export writes them and the preview shows them.
fn cells(schedule: &PeriodScheduleRow) -> Vec<Value> {
    vec![schedule.id.clone().into(), schedule.name.clone().into()]
}
