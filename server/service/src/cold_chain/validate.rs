use repository::{
    EqualFilter, RepositoryError, SensorFilter, SensorRepository, StorageConnection,
    TemperatureBreachFilter, TemperatureBreachRepository, TemperatureBreachRow,
    TemperatureBreachRowRepository, TemperatureLogFilter, TemperatureLogRepository,
    TemperatureLogRow, TemperatureLogRowRepository,
};

pub fn check_temperature_log_does_not_exist(
    id: &str,
    connection: &StorageConnection,
) -> Result<bool, RepositoryError> {
    let temperature_logs = TemperatureLogRepository::new(connection)
        .query_by_filter(TemperatureLogFilter::new().id(EqualFilter::equal_to(id.to_string())))?;

    Ok(temperature_logs.is_empty())
}

pub fn check_temperature_log_exists(
    id: &str,
    connection: &StorageConnection,
) -> Result<Option<TemperatureLogRow>, RepositoryError> {
    TemperatureLogRowRepository::new(connection).find_one_by_id(id)
}

pub fn check_temperature_breach_does_not_exist(
    id: &str,
    connection: &StorageConnection,
) -> Result<bool, RepositoryError> {
    let temperature_breaches = TemperatureBreachRepository::new(connection).query_by_filter(
        TemperatureBreachFilter::new().id(EqualFilter::equal_to(id.to_string())),
    )?;

    Ok(temperature_breaches.is_empty())
}

pub fn check_temperature_breach_exists(
    id: &str,
    connection: &StorageConnection,
) -> Result<Option<TemperatureBreachRow>, RepositoryError> {
    TemperatureBreachRowRepository::new(connection).find_one_by_id(id)
}

pub fn check_sensor_belongs_to_store(
    sensor_id: &str,
    store_id: &str,
    connection: &StorageConnection,
) -> Result<bool, RepositoryError> {
    let count = SensorRepository::new(connection).count(Some(
        SensorFilter::new()
            .id(EqualFilter::equal_to(sensor_id.to_string()))
            .store_id(EqualFilter::equal_to(store_id.to_string())),
    ))?;
    Ok(count > 0)
}
