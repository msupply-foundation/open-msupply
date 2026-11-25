use repository::temperature_breach::{
    TemperatureBreach, TemperatureBreachFilter, TemperatureBreachRepository, TemperatureBreachSort,
};
use repository::{
    EqualFilter, PaginationOption, RepositoryError, StorageConnection, TemperatureBreachRow,
    TemperatureBreachRowRepository, TemperatureBreachType, TemperatureLog, TemperatureLogFilter,
    TemperatureLogRepository,
};

use crate::{
    ListError, ListResult, SingleRecordError, get_pagination_or_default, i64_to_u32,
    service_provider::ServiceContext,
};

pub fn temperature_breaches(
    connection: &StorageConnection,
    pagination: Option<PaginationOption>,
    filter: Option<TemperatureBreachFilter>,
    sort: Option<TemperatureBreachSort>,
) -> Result<ListResult<TemperatureBreach>, ListError> {
    let pagination = get_pagination_or_default(pagination)?;
    let repository = TemperatureBreachRepository::new(connection);

    Ok(ListResult {
        rows: repository.query(pagination, filter.clone(), sort)?,
        count: i64_to_u32(repository.count(filter)?),
    })
}

pub fn get_temperature_breach(
    ctx: &ServiceContext,
    id: String,
) -> Result<TemperatureBreach, SingleRecordError> {
    let repository = TemperatureBreachRepository::new(&ctx.connection);

    let mut result = repository.query_by_filter(
        TemperatureBreachFilter::new().id(EqualFilter::equal_to(id.to_string())),
    )?;

    if let Some(record) = result.pop() {
        Ok(record)
    } else {
        Err(SingleRecordError::NotFound(id))
    }
}

pub fn get_max_or_min_log_temperature(
    breach: &TemperatureBreachRow,
    logs: &Vec<TemperatureLog>,
) -> Option<f64> {
    let mut min_or_max_option = None;
    let mut min_or_max = 0.0;

    for log in logs {
        if min_or_max_option.is_none() {
            min_or_max = log.temperature_log_row.temperature;
        }

        if log.temperature_log_row.temperature < breach.threshold_minimum
            && log.temperature_log_row.temperature < min_or_max
        {
            min_or_max = log.temperature_log_row.temperature;
            min_or_max_option = Some(min_or_max);
        } else if log.temperature_log_row.temperature > breach.threshold_maximum
            && log.temperature_log_row.temperature > min_or_max
        {
            min_or_max = log.temperature_log_row.temperature;
            min_or_max_option = Some(min_or_max);
        }
    }

    min_or_max_option
}

pub fn get_max_or_min_breach_temperature(
    connection: &StorageConnection,
    id: &str,
) -> Result<Option<f64>, RepositoryError> {
    // Any store's read: called for a breach node, which a store-filtered query already returned
    let breach = TemperatureBreachRowRepository::new(connection)
        .find_one_by_id_any_store(id)?
        .ok_or(RepositoryError::NotFound)?;
    let logs = TemperatureLogRepository::new(connection).query_by_filter(
        TemperatureLogFilter::new().temperature_breach(
            TemperatureBreachFilter::new().id(EqualFilter::equal_to(id.to_string())),
        ),
    )?;

    let max_or_min_from_logs = match breach.r#type {
        TemperatureBreachType::HotConsecutive | TemperatureBreachType::HotCumulative => logs
            .iter()
            .map(|log| log.temperature_log_row.temperature)
            .max_by(|a, b| a.partial_cmp(b).unwrap()),
        TemperatureBreachType::ColdConsecutive | TemperatureBreachType::ColdCumulative => logs
            .iter()
            .map(|log| log.temperature_log_row.temperature)
            .min_by(|a, b| a.partial_cmp(b).unwrap()),
        TemperatureBreachType::Excursion => get_max_or_min_log_temperature(&breach, &logs),
    };

    match max_or_min_from_logs {
        Some(value) => Ok(Some(value)),
        None => Ok(None),
    }
}
