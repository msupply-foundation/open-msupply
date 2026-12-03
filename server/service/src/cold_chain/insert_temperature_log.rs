use super::query_temperature_log::get_temperature_log;
use super::validate::check_temperature_log_does_not_exist;
use crate::{SingleRecordError, service_provider::ServiceContext};
use chrono::NaiveDateTime;
use repository::{
    LocationRow, LocationRowRepository, RepositoryError, SensorRow, SensorRowRepository,
    StorageConnection, TemperatureBreachRow, TemperatureBreachRowRepository, TemperatureLog,
    TemperatureLogRow, TemperatureLogRowRepository,
};

#[derive(PartialEq, Debug)]
pub enum InsertTemperatureLogError {
    TemperatureLogAlreadyExists,
    SensorDoesNotExist,
    LocationDoesNotExist,
    TemperatureBreachDoesNotExist,
    CreatedRecordNotFound,
    DatabaseError(RepositoryError),
}

pub struct InsertTemperatureLog {
    pub id: String,
    pub temperature: f64,
    pub sensor_id: String,
    pub location_id: Option<String>,
    pub datetime: NaiveDateTime,
    pub temperature_breach_id: Option<String>,
}

/// The records a new temperature log names, found in the request's store.
pub struct LogRecords {
    pub sensor: SensorRow,
    pub location: Option<LocationRow>,
    pub temperature_breach: Option<TemperatureBreachRow>,
}

pub fn insert_temperature_log(
    ctx: &ServiceContext,
    input: InsertTemperatureLog,
) -> Result<TemperatureLog, InsertTemperatureLogError> {
    let temperature_log = ctx
        .connection
        .transaction_sync(|connection| {
            let records = validate(&input, &ctx.store_id, connection)?;
            let new_temperature_log = generate(&ctx.store_id, input, records);
            TemperatureLogRowRepository::new(connection).upsert_one(&new_temperature_log)?;

            get_temperature_log(ctx, new_temperature_log.id)
                .map_err(InsertTemperatureLogError::from)
        })
        .map_err(|error| error.to_inner_error())?;
    Ok(temperature_log)
}

pub fn validate(
    input: &InsertTemperatureLog,
    store_id: &str,
    connection: &StorageConnection,
) -> Result<LogRecords, InsertTemperatureLogError> {
    if !check_temperature_log_does_not_exist(&input.id, connection)? {
        return Err(InsertTemperatureLogError::TemperatureLogAlreadyExists);
    }
    let sensor = SensorRowRepository::new(connection)
        .find_one_by_id(store_id, &input.sensor_id)?
        .ok_or(InsertTemperatureLogError::SensorDoesNotExist)?;
    let location = match &input.location_id {
        Some(location_id) => Some(
            LocationRowRepository::new(connection)
                .find_one_by_id(store_id, location_id)?
                .ok_or(InsertTemperatureLogError::LocationDoesNotExist)?,
        ),
        None => None,
    };
    let temperature_breach = match &input.temperature_breach_id {
        Some(temperature_breach_id) => Some(
            TemperatureBreachRowRepository::new(connection)
                .find_one_by_id(store_id, temperature_breach_id)?
                .ok_or(InsertTemperatureLogError::TemperatureBreachDoesNotExist)?,
        ),
        None => None,
    };

    Ok(LogRecords {
        sensor,
        location,
        temperature_breach,
    })
}

/// The sensor, location and breach ids come from the records [`validate`] found in the store,
/// not the input's ids.
pub fn generate(
    store_id: &str,
    InsertTemperatureLog {
        id,
        temperature,
        sensor_id: _,
        location_id: _,
        datetime,
        temperature_breach_id: _,
    }: InsertTemperatureLog,
    LogRecords {
        sensor,
        location,
        temperature_breach,
    }: LogRecords,
) -> TemperatureLogRow {
    TemperatureLogRow {
        id,
        temperature,
        sensor_id: sensor.id,
        location_id: location.map(|location| location.id),
        store_id: store_id.to_string(),
        datetime,
        temperature_breach_id: temperature_breach.map(|breach| breach.id),
    }
}

impl From<RepositoryError> for InsertTemperatureLogError {
    fn from(error: RepositoryError) -> Self {
        InsertTemperatureLogError::DatabaseError(error)
    }
}

impl From<SingleRecordError> for InsertTemperatureLogError {
    fn from(error: SingleRecordError) -> Self {
        use InsertTemperatureLogError::*;
        match error {
            SingleRecordError::DatabaseError(error) => DatabaseError(error),
            SingleRecordError::NotFound(_) => CreatedRecordNotFound,
        }
    }
}
