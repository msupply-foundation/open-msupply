use std::convert::TryInto;

use actix_web::{
    HttpRequest, HttpResponse,
    web::{self, Data},
};
use chrono::DateTime;
use log::error;
use repository::{RepositoryError, TemperatureBreachType};
use service::{
    SingleRecordError,
    auth_data::AuthData,
    cold_chain::{
        insert_temperature_breach::InsertTemperatureBreach,
        update_temperature_breach::{UpdateTemperatureBreach, UpdateTemperatureBreachError},
    },
    service_provider::{ServiceContext, ServiceProvider},
};
use util::constants::SYSTEM_USER_ID;

use super::{UpsertError, get_error, insert_breach_error, upsert_response, validate_request};

#[derive(serde::Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TemperatureBreach {
    id: String,
    // acknowledged: bool,
    #[serde(rename = "endTimestamp")]
    end_unix_timestamp: Option<i64>,
    sensor_id: String,
    #[serde(rename = "startTimestamp")]
    start_unix_timestamp: i64,
    #[serde(rename = "thresholdDuration")]
    pub threshold_duration_milliseconds: i32,
    #[serde(rename = "thresholdMaximumTemperature")]
    pub threshold_maximum: f64,
    #[serde(rename = "thresholdMinimumTemperature")]
    pub threshold_minimum: f64,
    pub r#type: TemperatureBreachType,
    pub comment: Option<String>,
}

pub async fn put_breaches(
    request: HttpRequest,
    service_provider: Data<ServiceProvider>,
    auth_data: Data<AuthData>,
    breaches: web::Json<Vec<TemperatureBreach>>,
) -> HttpResponse {
    let store_id = match validate_request(request, &service_provider, &auth_data) {
        Ok((_user, store_id)) => store_id,
        Err(error) => {
            let formatted_error = format!("{error:#?}");
            return HttpResponse::Unauthorized().body(formatted_error);
        }
    };
    let breaches = breaches.into_inner();
    if !validate_input(&breaches) {
        return HttpResponse::BadRequest()
            .body("Expecting a body with the array of temperature breaches");
    };

    match upsert_temperature_breaches(service_provider, store_id, breaches).await {
        Ok(results) => upsert_response(results),
        Err(error) => HttpResponse::InternalServerError().body(format!("{error:#?}")),
    }
}

fn validate_input(breaches: &[TemperatureBreach]) -> bool {
    breaches.iter().all(validate_breach)
}

fn validate_breach(breach: &TemperatureBreach) -> bool {
    if let Some(end_unix_timestamp) = breach.end_unix_timestamp
        && end_unix_timestamp < 0
    {
        return false;
    }

    if breach.start_unix_timestamp < 0 {
        return false;
    }
    if breach.threshold_duration_milliseconds < 0 {
        return false;
    }
    true
}

async fn upsert_temperature_breaches(
    service_provider: Data<ServiceProvider>,
    store_id: String,
    breaches: Vec<TemperatureBreach>,
) -> Result<Vec<Result<repository::TemperatureBreach, UpsertError>>, RepositoryError> {
    let ctx = service_provider.context(store_id, SYSTEM_USER_ID.to_string())?;
    let results = breaches
        .into_iter()
        .map(|breach| {
            upsert_temperature_breach(&service_provider, &ctx, breach.clone()).inspect_err(|e| {
                error!("{e:#?} {breach:?}");
            })
        })
        .collect();

    Ok(results)
}

fn update_breach_error(error: UpdateTemperatureBreachError) -> UpsertError {
    use UpdateTemperatureBreachError::*;
    let message = format!("Unable to update temperature breach {error:?}");
    match error {
        TemperatureBreachDoesNotExist
        | TemperatureBreachDoesNotBelongToCurrentStore
        | SensorDoesNotExist
        | LocationDoesNotExist
        | LocationIsOnHold
        | CommentNotProvided => UpsertError::Refused(message),
        UpdatedRecordNotFound | DatabaseError(_) => UpsertError::Failed(message),
    }
}

fn upsert_temperature_breach(
    service_provider: &ServiceProvider,
    ctx: &ServiceContext,
    breach: TemperatureBreach,
) -> Result<repository::TemperatureBreach, UpsertError> {
    let id = breach.id.clone();
    let service = &service_provider.cold_chain_service;
    let sensor_service = &service_provider.sensor_service;

    let sensor = sensor_service
        .get_sensor(ctx, breach.sensor_id.clone())
        .map_err(|e| get_error("sensor", e))?;
    let start_datetime = DateTime::from_timestamp(breach.start_unix_timestamp, 0)
        .ok_or_else(|| {
            UpsertError::Refused(format!(
                "Unable to parse timestamp {}",
                breach.start_unix_timestamp
            ))
        })?
        .naive_utc();

    let duration_milliseconds: i32 = match breach.end_unix_timestamp {
        Some(end_unix_timestamp) => ((end_unix_timestamp - breach.start_unix_timestamp) * 1000)
            .try_into()
            .unwrap_or(0),
        None => 0,
    };

    let end_datetime = match breach.end_unix_timestamp {
        Some(end_unix_timestamp) => {
            DateTime::from_timestamp(end_unix_timestamp, 0).map(|dt| dt.naive_utc())
        }
        None => None,
    };

    // acknowledgement is the concern of open mSupply - to allow entry of comments
    // therefore ignore the acknowledgement status of the incoming breach
    let result = match service.get_temperature_breach(ctx, id.clone()) {
        Ok(existing_breach) => {
            let breach = UpdateTemperatureBreach {
                id: id.clone(),
                location_id: sensor.sensor_row.location_id,
                sensor_id: sensor.sensor_row.id,
                duration_milliseconds,
                r#type: breach.r#type,
                start_datetime,
                end_datetime,
                // ignore the acknowledgement status of the breach when updating
                unacknowledged: existing_breach.temperature_breach_row.unacknowledged,
                threshold_duration_milliseconds: breach.threshold_duration_milliseconds,
                threshold_maximum: breach.threshold_maximum,
                threshold_minimum: breach.threshold_minimum,
                // updating the comment is not supported by the API
                comment: existing_breach.temperature_breach_row.comment,
            };
            service
                .update_temperature_breach(ctx, breach)
                .map_err(update_breach_error)?
        }
        Err(SingleRecordError::NotFound(_)) => {
            let breach = InsertTemperatureBreach {
                id: id.clone(),
                location_id: sensor.sensor_row.location_id,
                sensor_id: sensor.sensor_row.id,
                duration_milliseconds,
                r#type: breach.r#type,
                start_datetime,
                end_datetime,
                unacknowledged: true, // new breaches are always unacknowledged
                threshold_duration_milliseconds: breach.threshold_duration_milliseconds,
                threshold_maximum: breach.threshold_maximum,
                threshold_minimum: breach.threshold_minimum,
                comment: breach.comment,
            };
            service
                .insert_temperature_breach(ctx, breach)
                .map_err(insert_breach_error)?
        }
        Err(e) => {
            return Err(UpsertError::Failed(format!(
                "Unable to get temperature breach for id '{}'. {:#?}",
                id.clone(),
                e
            )));
        }
    };

    Ok(result)
}
