use super::{
    CentralDataTable, Change, ExportFilter, ImportTable, RecordCount, RowFailure, RowOutcome,
    SheetImport, SheetStart, add_error,
    cells::{Row, RowError, collect},
    fail_if_any, field_changes,
    lookup::{
        InMemory, KeyPart, SavedCode, differs, find_by_id_or_composite_key, find_saved,
        key_conflict,
    },
    program_refs::{
        PERIOD_SCHEDULE_ID, PERIOD_SCHEDULE_NAME, find_period_schedule, read_period_schedules,
    },
    sheet::Value,
    sorted_by,
};
use crate::period_schedule::upsert_period::{
    UpsertPeriodError, period_errors_among, periods_named, schedule_periods,
    upsert_period_unchecked,
};
use chrono::NaiveDate;
use repository::{
    PeriodRow, PeriodRowRepository, PeriodScheduleRow, RepositoryError, StorageConnection,
    trim_spaces,
};
use std::collections::HashMap;
use util::uuid::uuid;

const ID: &str = "id";
const NAME: &str = "name";
const START_DATE: &str = "start_date";
const END_DATE: &str = "end_date";
const COLUMNS: &[&str] = &[
    ID,
    PERIOD_SCHEDULE_NAME,
    PERIOD_SCHEDULE_ID,
    NAME,
    START_DATE,
    END_DATE,
];
const DATE_FORMAT: &str = "%Y-%m-%d";

/// Matched by `id`, else by its schedule and name together, which never change; a row changes its
/// dates. Periods of one schedule don't overlap. Never removed, as requisitions refer to them.
pub(super) struct PeriodTable;

impl ImportTable for PeriodTable {
    fn table(&self) -> CentralDataTable {
        CentralDataTable::Period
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
        let schedules = read_period_schedules(connection)?;
        let rows = PeriodRowRepository::new(connection)
            .find_all()?
            .into_iter()
            .filter(|period| matches(filter, &schedules, period))
            .map(|period| {
                let order = (
                    schedules
                        .key_or_id(&period.period_schedule_id)
                        .to_lowercase(),
                    period.start_date,
                    period.id.clone(),
                );
                (order, cells(&period, &schedules))
            })
            .collect();
        Ok(sorted_by(rows))
    }

    fn count(
        &self,
        connection: &StorageConnection,
        filter: &ExportFilter,
    ) -> Result<RecordCount, RepositoryError> {
        let schedules = read_period_schedules(connection)?;
        let periods = PeriodRowRepository::new(connection).find_all()?;
        Ok(RecordCount::in_memory(&periods, |period| {
            matches(filter, &schedules, period)
        }))
    }

    fn start_sheet(
        &self,
        connection: &StorageConnection,
        _start: SheetStart,
    ) -> Result<Box<dyn SheetImport>, RepositoryError> {
        // Runs after the period schedule sheet, so its new schedules are found.
        Ok(Box::new(PeriodSheet {
            schedules: read_period_schedules(connection)?,
            periods: HashMap::new(),
        }))
    }
}

struct PeriodSheet {
    /// Read once: few, and unchanged while this sheet runs.
    schedules: InMemory<PeriodScheduleRow>,
    /// Each schedule's periods, read when a row first needs them and kept up to date as rows
    /// write, so a schedule isn't read again for every row.
    periods: HashMap<String, Vec<PeriodRow>>,
}

impl SheetImport for PeriodSheet {
    fn import_row(
        &mut self,
        connection: &StorageConnection,
        row: &Row,
    ) -> Result<RowOutcome, RowFailure> {
        let mut errors = Vec::new();
        let start_date = collect(&mut errors, row.date(START_DATE));
        let end_date = collect(&mut errors, row.date(END_DATE));
        let schedule_id = find_period_schedule(&self.schedules, row)?;
        let references_found = schedule_id.is_ok();
        let schedule_id = collect(&mut errors, schedule_id).flatten();
        let id = row.text(ID);
        let name = row.text(NAME);

        if let Some(schedule_id) = &schedule_id {
            self.load_periods(connection, schedule_id)?;
        }
        let repo = PeriodRowRepository::new(connection);
        let existing = find_saved(
            references_found,
            id.as_deref(),
            &mut errors,
            || {
                let by_key = || match (&schedule_id, &name) {
                    (Some(schedule_id), Some(name)) => {
                        Ok(periods_named(self.periods_of(schedule_id), name))
                    }
                    _ => Ok(Vec::new()),
                };
                find_by_id_or_composite_key(
                    row,
                    id.as_deref(),
                    by_key,
                    |period| &period.id,
                    |id| repo.find_one_by_id(id),
                    |saved, found, id| {
                        let parts = [
                            KeyPart::in_memory(
                                &self.schedules,
                                differs(schedule_id.as_deref(), &saved.period_schedule_id),
                                PERIOD_SCHEDULE_NAME,
                                PERIOD_SCHEDULE_ID,
                                &saved.period_schedule_id,
                            ),
                            KeyPart {
                                changed: differs(name.as_deref(), trim_spaces(&saved.name)),
                                code_column: NAME,
                                id_column: NAME,
                                saved_id: &saved.name,
                                saved_code: SavedCode::Known(&saved.name),
                            },
                        ];
                        key_conflict(row, found, &saved.id, id, &parts, || {
                            Ok((self.record(saved), ()))
                        })
                    },
                )
            },
            |id| repo.find_one_by_id(id),
        )?;
        let saved = existing.as_ref();

        let schedule_id = schedule_id.or(saved.map(|saved| saved.period_schedule_id.clone()));
        let name = saved.map(|saved| saved.name.clone()).or(name);
        let start_date = start_date.or(saved.map(|saved| saved.start_date));
        let end_date = end_date.or(saved.map(|saved| saved.end_date));
        if references_found {
            row.require_for_new(
                &mut errors,
                "period",
                &[
                    (PERIOD_SCHEDULE_NAME, schedule_id.is_none()),
                    (NAME, name.is_none()),
                    (START_DATE, start_date.is_none()),
                    (END_DATE, end_date.is_none()),
                ],
            );
        }
        fail_if_any(&mut errors)?;
        let (Some(schedule_id), Some(name), Some(start_date), Some(end_date)) =
            (schedule_id, name, start_date, end_date)
        else {
            // Unreachable: each missing value is an error above.
            return Err(RowFailure::Invalid(errors));
        };
        let period = PeriodRow {
            id: saved
                .map(|saved| saved.id.clone())
                .or(id)
                .unwrap_or_else(uuid),
            period_schedule_id: schedule_id,
            name,
            start_date,
            end_date,
        };

        let change = Change::between_upserts(saved, &period);
        if change != Change::Unchanged {
            // A row with only an id finds its schedule through its period.
            self.load_periods(connection, &period.period_schedule_id)?;
            let schedule_periods = self.periods_of(&period.period_schedule_id);
            for error in period_errors_among(schedule_periods, saved, &period) {
                add_error(&mut errors, self.upsert_failure(row, &period, error));
            }
        }
        fail_if_any(&mut errors)?;
        if change != Change::Unchanged {
            upsert_period_unchecked(connection, &period)?;
            let periods = self
                .periods
                .entry(period.period_schedule_id.clone())
                .or_default();
            periods.retain(|other| other.id != period.id);
            periods.push(period.clone());
        }
        Ok(RowOutcome {
            fields: existing
                .map(|saved| {
                    field_changes(
                        COLUMNS,
                        cells(&saved, &self.schedules),
                        cells(&period, &self.schedules),
                    )
                })
                .unwrap_or_default(),
            record: self.record(&period),
            record_id: period.id,
            change,
        })
    }
}

impl PeriodSheet {
    fn load_periods(
        &mut self,
        connection: &StorageConnection,
        schedule_id: &str,
    ) -> Result<(), RepositoryError> {
        if !self.periods.contains_key(schedule_id) {
            let periods = schedule_periods(connection, schedule_id)?;
            self.periods.insert(schedule_id.to_string(), periods);
        }
        Ok(())
    }

    /// Loaded by `load_periods`.
    fn periods_of(&self, schedule_id: &str) -> &[PeriodRow] {
        self.periods.get(schedule_id).map_or(&[], Vec::as_slice)
    }

    fn upsert_failure(&self, row: &Row, period: &PeriodRow, error: UpsertPeriodError) -> RowError {
        match error {
            UpsertPeriodError::NameRequired => row.error(NAME, "name is required"),
            UpsertPeriodError::EndBeforeStart => row.error(
                END_DATE,
                format!(
                    "end_date {} is before start_date {}",
                    format_date(period.end_date),
                    format_date(period.start_date)
                ),
            ),
            UpsertPeriodError::Overlaps { other } => row.error(
                START_DATE,
                format!(
                    "{} overlaps {}, from {} to {}. Periods of a schedule can't overlap",
                    self.record(period),
                    other.name,
                    format_date(other.start_date),
                    format_date(other.end_date)
                ),
            ),
        }
    }

    /// `Jan 2026 in Monthly`.
    fn record(&self, period: &PeriodRow) -> String {
        format!(
            "{} in {}",
            period.name,
            self.schedules.key_or_id(&period.period_schedule_id)
        )
    }
}

fn format_date(date: NaiveDate) -> String {
    date.format(DATE_FORMAT).to_string()
}

/// By schedule name or period name.
fn matches(
    filter: &ExportFilter,
    schedules: &InMemory<PeriodScheduleRow>,
    period: &PeriodRow,
) -> bool {
    filter.matches(
        &[
            schedules.key_or_id(&period.period_schedule_id),
            &period.name,
        ],
        None,
    )
}

/// One per column, as the export writes them and the preview shows them.
fn cells(period: &PeriodRow, schedules: &InMemory<PeriodScheduleRow>) -> Vec<Value> {
    vec![
        period.id.clone().into(),
        schedules
            .get(&period.period_schedule_id)
            .map(|schedule| schedule.name.clone())
            .into(),
        period.period_schedule_id.clone().into(),
        period.name.clone().into(),
        format_date(period.start_date).into(),
        format_date(period.end_date).into(),
    ]
}
