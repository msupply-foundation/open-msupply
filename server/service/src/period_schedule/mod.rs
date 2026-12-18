use crate::{ListResult, i64_to_u32};

use repository::{
    PeriodScheduleFilter, PeriodScheduleRepository, PeriodScheduleRow, PeriodScheduleSort,
    PeriodScheduleSortField, RepositoryError, StorageConnection,
};

pub mod upsert;
pub mod upsert_period;

#[cfg(test)]
mod tests;

pub fn get_period_schedules(
    connection: &StorageConnection,
    filter: Option<PeriodScheduleFilter>,
) -> Result<ListResult<PeriodScheduleRow>, RepositoryError> {
    let repository = PeriodScheduleRepository::new(connection);

    Ok(ListResult {
        rows: repository.query(
            filter.clone(),
            Some(PeriodScheduleSort {
                key: PeriodScheduleSortField::Name,
                desc: None,
            }),
        )?,
        count: i64_to_u32(repository.count(filter)?),
    })
}
