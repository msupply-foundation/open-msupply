use super::query_temperature_breach::get_temperature_breach;
use super::validate::{check_sensor_belongs_to_store, check_temperature_breach_does_not_exist};
use crate::{SingleRecordError, check_location_exists, service_provider::ServiceContext};
use chrono::NaiveDateTime;
use repository::{
    RepositoryError, StorageConnection, TemperatureBreach, TemperatureBreachRow,
    TemperatureBreachRowRepository, TemperatureBreachType,
};

#[derive(PartialEq, Debug)]
pub enum InsertTemperatureBreachError {
    TemperatureBreachAlreadyExists,
    SensorDoesNotExist,
    LocationDoesNotExist,
    CreatedRecordNotFound,
    DatabaseError(RepositoryError),
}

pub struct InsertTemperatureBreach {
    pub id: String,
    pub duration_milliseconds: i32,
    pub r#type: TemperatureBreachType,
    pub sensor_id: String,
    pub location_id: Option<String>,
    pub start_datetime: NaiveDateTime,
    pub end_datetime: Option<NaiveDateTime>,
    pub unacknowledged: bool,
    pub threshold_minimum: f64,
    pub threshold_maximum: f64,
    pub threshold_duration_milliseconds: i32,
    pub comment: Option<String>,
}

pub fn insert_temperature_breach(
    ctx: &ServiceContext,
    input: InsertTemperatureBreach,
) -> Result<TemperatureBreach, InsertTemperatureBreachError> {
    let temperature_breach = ctx
        .connection
        .transaction_sync(|connection| {
            validate(&input, &ctx.store_id, connection)?;
            let new_temperature_breach = generate(&ctx.store_id, input);
            TemperatureBreachRowRepository::new(connection).upsert_one(&new_temperature_breach)?;

            get_temperature_breach(ctx, new_temperature_breach.id)
                .map_err(InsertTemperatureBreachError::from)
        })
        .map_err(|error| error.to_inner_error())?;
    Ok(temperature_breach)
}

pub fn validate(
    input: &InsertTemperatureBreach,
    store_id: &str,
    connection: &StorageConnection,
) -> Result<(), InsertTemperatureBreachError> {
    if !check_temperature_breach_does_not_exist(&input.id, connection)? {
        return Err(InsertTemperatureBreachError::TemperatureBreachAlreadyExists);
    }
    // The sensor and location must be the store's own
    if !check_sensor_belongs_to_store(&input.sensor_id, store_id, connection)? {
        return Err(InsertTemperatureBreachError::SensorDoesNotExist);
    }
    if let Some(location_id) = &input.location_id
        && !check_location_exists(connection, store_id, location_id)?
    {
        return Err(InsertTemperatureBreachError::LocationDoesNotExist);
    }

    Ok(())
}

pub fn generate(
    store_id: &str,
    InsertTemperatureBreach {
        id,
        duration_milliseconds,
        r#type,
        sensor_id,
        location_id,
        start_datetime,
        end_datetime,
        unacknowledged,
        threshold_minimum,
        threshold_maximum,
        threshold_duration_milliseconds,
        comment,
    }: InsertTemperatureBreach,
) -> TemperatureBreachRow {
    TemperatureBreachRow {
        id,
        sensor_id,
        location_id,
        store_id: store_id.to_string(),
        duration_milliseconds,
        r#type,
        start_datetime,
        end_datetime,
        unacknowledged,
        threshold_minimum,
        threshold_maximum,
        threshold_duration_milliseconds,
        comment,
    }
}

impl From<RepositoryError> for InsertTemperatureBreachError {
    fn from(error: RepositoryError) -> Self {
        InsertTemperatureBreachError::DatabaseError(error)
    }
}

impl From<SingleRecordError> for InsertTemperatureBreachError {
    fn from(error: SingleRecordError) -> Self {
        use InsertTemperatureBreachError::*;
        match error {
            SingleRecordError::DatabaseError(error) => DatabaseError(error),
            SingleRecordError::NotFound(_) => CreatedRecordNotFound,
        }
    }
}
