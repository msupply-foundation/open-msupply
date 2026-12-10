use repository::{PeriodRow, PeriodRowRepository, RepositoryError, StorageConnection, trim_spaces};

#[derive(Debug, PartialEq)]
pub enum UpsertPeriodError {
    NameRequired,
    EndBeforeStart,
    /// Another period of the schedule has some of its dates: the first by start date.
    Overlaps {
        other: PeriodRow,
    },
}

/// Adds or updates one period, which `period_errors` has passed.
pub fn upsert_period_unchecked(
    connection: &StorageConnection,
    row: &PeriodRow,
) -> Result<(), RepositoryError> {
    PeriodRowRepository::new(connection).upsert_one(row)
}

/// The schedule's periods.
pub fn schedule_periods(
    connection: &StorageConnection,
    period_schedule_id: &str,
) -> Result<Vec<PeriodRow>, RepositoryError> {
    PeriodRowRepository::new(connection).find_many_by_program_schedule_ids(vec![period_schedule_id])
}

/// The schedule's periods with the name, spaces around it not counting, in id order.
pub fn find_periods(
    connection: &StorageConnection,
    period_schedule_id: &str,
    name: &str,
) -> Result<Vec<PeriodRow>, RepositoryError> {
    Ok(periods_named(
        &schedule_periods(connection, period_schedule_id)?,
        name,
    ))
}

/// As `find_periods`, among `periods`, one schedule's, for a caller that already has them.
pub fn periods_named(periods: &[PeriodRow], name: &str) -> Vec<PeriodRow> {
    let mut named: Vec<PeriodRow> = periods
        .iter()
        .filter(|period| trim_spaces(&period.name) == trim_spaces(name))
        .cloned()
        .collect();
    named.sort_by(|a, b| a.id.cmp(&b.id));
    named
}

/// Every rule `row` breaks. The dates are checked only when they change, so a saved period that
/// already overlaps another stays editable. The caller finds its schedule.
pub fn period_errors(
    connection: &StorageConnection,
    saved: Option<&PeriodRow>,
    row: &PeriodRow,
) -> Result<Vec<UpsertPeriodError>, RepositoryError> {
    Ok(period_errors_among(
        &schedule_periods(connection, &row.period_schedule_id)?,
        saved,
        row,
    ))
}

/// As `period_errors`, against `schedule_periods`, the periods of `row`'s schedule as saved.
pub fn period_errors_among(
    schedule_periods: &[PeriodRow],
    saved: Option<&PeriodRow>,
    row: &PeriodRow,
) -> Vec<UpsertPeriodError> {
    let mut errors = Vec::new();
    if row.name.trim().is_empty() {
        errors.push(UpsertPeriodError::NameRequired);
    }
    let dates_change = saved.is_none_or(|saved| {
        (saved.start_date, saved.end_date) != (row.start_date, row.end_date)
            || saved.period_schedule_id != row.period_schedule_id
    });
    if !dates_change {
        return errors;
    }
    if row.end_date < row.start_date {
        errors.push(UpsertPeriodError::EndBeforeStart);
        return errors;
    }
    if let Some(other) = schedule_periods
        .iter()
        .filter(|other| {
            other.id != row.id
                && other.start_date <= row.end_date
                && row.start_date <= other.end_date
        })
        .min_by_key(|other| other.start_date)
    {
        errors.push(UpsertPeriodError::Overlaps {
            other: other.clone(),
        });
    }
    errors
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_helpers::save_checked;
    use chrono::NaiveDate;
    use repository::{
        PeriodScheduleRow, PeriodScheduleRowRepository, mock::MockDataInserts, test_db::setup_all,
    };

    fn save(connection: &StorageConnection, row: &PeriodRow) -> Result<(), Vec<UpsertPeriodError>> {
        let saved = PeriodRowRepository::new(connection)
            .find_one_by_id(&row.id)
            .unwrap();
        save_checked(period_errors(connection, saved.as_ref(), row), || {
            upsert_period_unchecked(connection, row)
        })
    }

    fn period(id: &str, start: (u32, u32), end: (u32, u32)) -> PeriodRow {
        let date = |(month, day)| NaiveDate::from_ymd_opt(2026, month, day).unwrap();
        PeriodRow {
            id: id.to_string(),
            period_schedule_id: "monthly".to_string(),
            name: id.to_string(),
            start_date: date(start),
            end_date: date(end),
        }
    }

    // covers: OMS-REG-CDIO-01.239

    #[actix_rt::test]
    async fn a_schedules_periods_are_in_order_and_dont_overlap() {
        let (_, connection, _, _) = setup_all("upsert_period", MockDataInserts::none()).await;
        PeriodScheduleRowRepository::new(&connection)
            .upsert_one(&PeriodScheduleRow {
                id: "monthly".to_string(),
                name: "Monthly".to_string(),
            })
            .unwrap();
        save(&connection, &period("jan", (1, 1), (1, 31))).unwrap();
        save(&connection, &period("feb", (2, 1), (2, 28))).unwrap();

        assert_eq!(
            save(&connection, &period("mar", (3, 31), (3, 1))),
            Err(vec![UpsertPeriodError::EndBeforeStart])
        );
        assert_eq!(
            save(&connection, &period("mid", (1, 15), (2, 15))),
            Err(vec![UpsertPeriodError::Overlaps {
                other: period("jan", (1, 1), (1, 31))
            }])
        );
        // A period can change its own dates, and one day apart is no overlap.
        save(&connection, &period("jan", (1, 1), (1, 30))).unwrap();
        save(&connection, &period("mar", (3, 1), (3, 31))).unwrap();

        // Saved overlapping: editable while its dates stay as they are.
        let overlapping = PeriodRow {
            name: "Overlap".to_string(),
            ..period("overlap", (1, 15), (2, 15))
        };
        PeriodRowRepository::new(&connection)
            .upsert_one(&overlapping)
            .unwrap();
        save(
            &connection,
            &PeriodRow {
                name: "Renamed".to_string(),
                ..overlapping
            },
        )
        .unwrap();
        assert_eq!(
            find_periods(&connection, "monthly", " jan ").unwrap().len(),
            1
        );
    }
}
