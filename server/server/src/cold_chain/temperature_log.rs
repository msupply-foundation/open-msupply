use actix_web::{
    HttpRequest, HttpResponse,
    web::{self, Data},
};
use chrono::DateTime;
use log::error;
use repository::RepositoryError;
use service::{
    SingleRecordError,
    auth_data::AuthData,
    cold_chain::{
        insert_temperature_breach::InsertTemperatureBreach,
        insert_temperature_log::{InsertTemperatureLog, InsertTemperatureLogError},
        update_temperature_log::{UpdateTemperatureLog, UpdateTemperatureLogError},
    },
    service_provider::{ServiceContext, ServiceProvider},
};
use util::constants::SYSTEM_USER_ID;

use super::{UpsertError, get_error, insert_breach_error, upsert_response, validate_request};

#[derive(serde::Deserialize, Debug, Clone)]
pub struct TemperatureLog {
    id: String,
    temperature: f64,
    #[serde(rename = "timestamp")]
    unix_timestamp: i64,
    #[serde(rename = "sensorId")]
    sensor_id: String,
    #[serde(rename = "temperatureBreachId")]
    pub temperature_breach_id: Option<String>,
}

pub async fn put_logs(
    request: HttpRequest,
    service_provider: Data<ServiceProvider>,
    auth_data: Data<AuthData>,
    logs: web::Json<Vec<TemperatureLog>>,
) -> HttpResponse {
    let store_id = match validate_request(request, &service_provider, &auth_data) {
        Ok((_user, store_id)) => store_id,
        Err(error) => {
            let formatted_error = format!("{error:#?}");
            return HttpResponse::Unauthorized().body(formatted_error);
        }
    };
    let logs = logs.into_inner();
    if !validate_input(&logs) {
        return HttpResponse::BadRequest()
            .body("Expecting a body with the array of temperature logs");
    };

    match upsert_temperature_logs(service_provider, store_id, logs).await {
        Ok(results) => upsert_response(results),
        Err(error) => {
            error!("Error inserting temperature logs {error:#?}");
            HttpResponse::InternalServerError().body(format!("{error:#?}"))
        }
    }
}

fn validate_input(logs: &[TemperatureLog]) -> bool {
    logs.iter().all(validate_log)
}

fn validate_log(log: &TemperatureLog) -> bool {
    if log.unix_timestamp < 1 {
        return false;
    }
    true
}

async fn upsert_temperature_logs(
    service_provider: Data<ServiceProvider>,
    store_id: String,
    logs: Vec<TemperatureLog>,
) -> Result<Vec<Result<repository::TemperatureLog, UpsertError>>, RepositoryError> {
    let ctx = service_provider.context(store_id, SYSTEM_USER_ID.to_string())?;
    let results = logs
        .into_iter()
        .map(|log| {
            upsert_temperature_log(&service_provider, &ctx, log.clone()).inspect_err(|e| {
                error!("{e:#?} {log:?}");
            })
        })
        .collect();

    Ok(results)
}

fn insert_log_error(error: InsertTemperatureLogError) -> UpsertError {
    use InsertTemperatureLogError::*;
    let message = format!("Unable to insert temperature log {error:?}");
    match error {
        TemperatureLogAlreadyExists
        | SensorDoesNotExist
        | LocationDoesNotExist
        | TemperatureBreachDoesNotExist => UpsertError::Refused(message),
        CreatedRecordNotFound | DatabaseError(_) => UpsertError::Failed(message),
    }
}

fn update_log_error(error: UpdateTemperatureLogError) -> UpsertError {
    use UpdateTemperatureLogError::*;
    let message = format!("Unable to update temperature log {error:?}");
    match error {
        TemperatureLogDoesNotExist
        | TemperatureLogDoesNotBelongToCurrentStore
        | SensorDoesNotExist
        | LocationDoesNotExist
        | TemperatureBreachDoesNotExist
        | LocationIsOnHold => UpsertError::Refused(message),
        UpdatedRecordNotFound | DatabaseError(_) => UpsertError::Failed(message),
    }
}

fn upsert_temperature_log(
    service_provider: &ServiceProvider,
    ctx: &ServiceContext,
    log: TemperatureLog,
) -> Result<repository::TemperatureLog, UpsertError> {
    let id = log.id.clone();
    let service = &service_provider.cold_chain_service;
    let sensor_service = &service_provider.sensor_service;
    let sensor = sensor_service
        .get_sensor(ctx, log.sensor_id.clone())
        .map_err(|e| get_error("sensor", e))?;
    let datetime = DateTime::from_timestamp(log.unix_timestamp, 0)
        .ok_or_else(|| {
            UpsertError::Refused(format!("Unable to parse timestamp {}", log.unix_timestamp))
        })?
        .naive_utc();

    // If we have a temperature log with a breachid, we need to make sure the breach exists first, if it doesn't we create a temporary record so we don't loose data.
    if let Some(breach_id) = &log.temperature_breach_id {
        let breach = service_provider
            .cold_chain_service
            .get_temperature_breach(ctx, breach_id.clone());

        match breach {
            Ok(_) => {}
            Err(SingleRecordError::NotFound(_)) => {
                // Create a temperature breach record as it doesn't exist yet
                let breach = InsertTemperatureBreach {
                    id: breach_id.clone(),
                    sensor_id: log.sensor_id.clone(),
                    threshold_duration_milliseconds: 0,
                    duration_milliseconds: 0,
                    r#type: repository::TemperatureBreachType::HotConsecutive,
                    start_datetime: DateTime::from_timestamp_millis(log.unix_timestamp)
                        .unwrap_or_default()
                        .naive_utc(),
                    end_datetime: None,
                    unacknowledged: true,
                    threshold_minimum: 0.0,
                    threshold_maximum: 0.0,
                    comment: None,
                    location_id: None,
                };
                service_provider
                    .cold_chain_service
                    .insert_temperature_breach(ctx, breach)
                    .map_err(insert_breach_error)?;
            }
            Err(e) => {
                return Err(UpsertError::Failed(format!(
                    "Unable to get temperature breach for id '{}'. {:#?}",
                    breach_id.clone(),
                    e
                )));
            }
        }
    };

    let result = match service.get_temperature_log(ctx, id.clone()) {
        Ok(_) => {
            let log = UpdateTemperatureLog {
                id: id.clone(),
                datetime,
                location_id: sensor.sensor_row.location_id,
                sensor_id: sensor.sensor_row.id,
                temperature: log.temperature,
                temperature_breach_id: log.temperature_breach_id.clone(),
            };
            service
                .update_temperature_log(ctx, log)
                .map_err(update_log_error)?
        }
        Err(SingleRecordError::NotFound(_)) => {
            let log = InsertTemperatureLog {
                id: id.clone(),
                datetime,
                location_id: sensor.sensor_row.location_id,
                sensor_id: sensor.sensor_row.id,
                temperature: log.temperature,
                temperature_breach_id: log.temperature_breach_id.clone(),
            };
            service
                .insert_temperature_log(ctx, log)
                .map_err(insert_log_error)?
        }
        Err(e) => {
            return Err(UpsertError::Failed(format!(
                "Unable to get temperature log for id '{}'. {:#?}",
                id.clone(),
                e
            )));
        }
    };

    Ok(result)
}
