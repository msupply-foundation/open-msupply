use repository::{
    EqualFilter, RepositoryError, SensorFilter, SensorRepository, StorageConnection,
    TemperatureBreachFilter, TemperatureBreachRepository, TemperatureBreachRow,
    TemperatureBreachRowRepository, TemperatureLogFilter, TemperatureLogRepository,
    TemperatureLogRow, TemperatureLogRowRepository,
};

use crate::check_location_exists;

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

pub fn check_temperature_breach_belongs_to_store(
    temperature_breach_id: &str,
    store_id: &str,
    connection: &StorageConnection,
) -> Result<bool, RepositoryError> {
    let count = TemperatureBreachRepository::new(connection).count(Some(
        TemperatureBreachFilter::new()
            .id(EqualFilter::equal_to(temperature_breach_id.to_string()))
            .store_id(EqualFilter::equal_to(store_id.to_string())),
    ))?;
    Ok(count > 0)
}

/// How a temperature log or breach mutation refuses a sensor or location its input refers
/// to that isn't the store's own. Another store's record is refused as if it didn't exist,
/// the same as one that doesn't, so its id tells the caller nothing about that store.
pub trait RefuseRecordNotInStore: From<RepositoryError> {
    const SENSOR_DOES_NOT_EXIST: Self;
    const LOCATION_DOES_NOT_EXIST: Self;
}

/// [`RefuseRecordNotInStore`] for a temperature log, which may also refer to a breach.
pub trait RefuseLogRecordNotInStore: RefuseRecordNotInStore {
    const TEMPERATURE_BREACH_DOES_NOT_EXIST: Self;
}

/// The sensor and location a temperature log or breach refers to must be the store's own.
pub fn check_sensor_and_location_belong_to_store<E: RefuseRecordNotInStore>(
    connection: &StorageConnection,
    store_id: &str,
    sensor_id: &str,
    location_id: Option<&str>,
) -> Result<(), E> {
    if !check_sensor_belongs_to_store(sensor_id, store_id, connection)? {
        return Err(E::SENSOR_DOES_NOT_EXIST);
    }
    if let Some(location_id) = location_id
        && !check_location_exists(connection, store_id, location_id)?
    {
        return Err(E::LOCATION_DOES_NOT_EXIST);
    }
    Ok(())
}

/// The sensor, location and breach a temperature log refers to must be the store's own.
pub fn check_log_records_belong_to_store<E: RefuseLogRecordNotInStore>(
    connection: &StorageConnection,
    store_id: &str,
    sensor_id: &str,
    location_id: Option<&str>,
    temperature_breach_id: Option<&str>,
) -> Result<(), E> {
    check_sensor_and_location_belong_to_store::<E>(connection, store_id, sensor_id, location_id)?;
    if let Some(temperature_breach_id) = temperature_breach_id
        && !check_temperature_breach_belongs_to_store(temperature_breach_id, store_id, connection)?
    {
        return Err(E::TEMPERATURE_BREACH_DOES_NOT_EXIST);
    }
    Ok(())
}
