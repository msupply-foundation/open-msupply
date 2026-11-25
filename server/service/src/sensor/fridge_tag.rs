use super::update::update_sensor_logs_for_breach;
use anyhow::Context;
use chrono::{DateTime, Local, LocalResult, NaiveDateTime, NaiveTime, TimeZone, Utc};
use repository::{DatetimeFilter, EqualFilter, StringFilter};
use repository::{
    RepositoryError, Sensor, SensorFilter, SensorRepository, SensorRow, SensorRowRepository,
    SensorType, StorageConnection, TemperatureBreach, TemperatureBreachConfig,
    TemperatureBreachConfigFilter, TemperatureBreachConfigRepository, TemperatureBreachConfigRow,
    TemperatureBreachConfigRowRepository, TemperatureBreachFilter, TemperatureBreachRepository,
    TemperatureBreachRow, TemperatureBreachRowRepository, TemperatureBreachType, TemperatureLog,
    TemperatureLogFilter, TemperatureLogRepository, TemperatureLogRow, TemperatureLogRowRepository,
    TemperatureSummaryPeriod, TemperatureSummaryRow, TemperatureSummaryRowRepository,
};
use serde::Serialize;
use std::path::PathBuf;
use thiserror::Error;
use util::uuid::uuid;

use temperature_sensor::*;

pub fn get_breach_row_type(breach_type: &BreachType) -> TemperatureBreachType {
    match breach_type {
        BreachType::ColdConsecutive => TemperatureBreachType::ColdConsecutive,
        BreachType::ColdCumulative => TemperatureBreachType::ColdCumulative,
        BreachType::HotConsecutive => TemperatureBreachType::HotConsecutive,
        BreachType::HotCumulative => TemperatureBreachType::HotCumulative,
    }
}

fn get_sensor_type(sensor_type: &temperature_sensor::SensorType) -> repository::SensorType {
    match sensor_type {
        temperature_sensor::SensorType::Berlinger => SensorType::Berlinger,
        temperature_sensor::SensorType::LogTag => SensorType::LogTag,
    }
}

// Only the store's own sensors: the same serial in another store is a different sensor
fn get_matching_sensor_serial(
    connection: &StorageConnection,
    store_id: &str,
    serial: &str,
) -> Result<Vec<Sensor>, RepositoryError> {
    SensorRepository::new(connection).query_by_filter(
        SensorFilter::new()
            .serial(StringFilter::equal_to(serial))
            .store_id(EqualFilter::equal_to(store_id.to_string())),
    )
}

fn get_matching_sensor_log(
    connection: &StorageConnection,
    sensor_id: &str,
    datetime: NaiveDateTime,
) -> Result<Vec<TemperatureLog>, RepositoryError> {
    let filter = TemperatureLogFilter::new()
        .sensor(SensorFilter::new().id(EqualFilter::equal_to(sensor_id.to_string())))
        .datetime(DatetimeFilter::equal_to(datetime));

    TemperatureLogRepository::new(connection).query_by_filter(filter)
}

fn get_matching_sensor_breach_config(
    connection: &StorageConnection,
    store_id: &str,
    temperature_breach_config: &temperature_sensor::TemperatureBreachConfig,
    breach_type: &TemperatureBreachType,
) -> Result<Vec<TemperatureBreachConfig>, RepositoryError> {
    let filter = TemperatureBreachConfigFilter::new()
        .store_id(EqualFilter::equal_to(store_id.to_string()))
        .duration_milliseconds(EqualFilter::equal_to(
            temperature_breach_config.duration.num_milliseconds() as i32,
        ))
        .minimum_temperature(EqualFilter::equal_to(
            temperature_breach_config.minimum_temperature,
        ))
        .maximum_temperature(EqualFilter::equal_to(
            temperature_breach_config.maximum_temperature,
        ))
        .r#type(breach_type.equal_to());

    TemperatureBreachConfigRepository::new(connection).query_by_filter(filter)
}

fn get_matching_sensor_breach(
    connection: &StorageConnection,
    sensor_id: &str,
    start_datetime: NaiveDateTime,
    breach_type: &TemperatureBreachType,
) -> Result<Option<TemperatureBreach>, RepositoryError> {
    let filter = TemperatureBreachFilter::new()
        .sensor(SensorFilter::new().id(EqualFilter::equal_to(sensor_id.to_string())))
        .r#type(breach_type.equal_to())
        .start_datetime(DatetimeFilter::equal_to(start_datetime));

    Ok(TemperatureBreachRepository::new(connection)
        .query_by_filter(filter)?
        .pop())
}

fn sensor_add_log_if_new(
    connection: &StorageConnection,
    sensor_row: &SensorRow,
    temperature_log: &temperature_sensor::TemperatureLog,
) -> Result<(), RepositoryError> {
    let result = get_matching_sensor_log(connection, &sensor_row.id, temperature_log.timestamp)?;

    if let Some(_record) = result.clone().pop() {
        Ok(())
    } else {
        let new_temperature_log = TemperatureLogRow {
            id: uuid(),
            store_id: sensor_row.store_id.clone(),
            sensor_id: sensor_row.id.clone(),
            location_id: sensor_row.location_id.clone(),
            temperature: temperature_log.temperature,
            datetime: temperature_log.timestamp,
            temperature_breach_id: None,
        };
        TemperatureLogRowRepository::new(connection).upsert_one(&new_temperature_log)?;
        log::info!("Added sensor log {new_temperature_log:?} ");
        Ok(())
    }
}

// Fridge-tag alarms were imported as cumulative breaches before being correctly typed as
// consecutive (they are single-event alarms)
fn previous_fridge_tag_breach_type(
    breach_type: &TemperatureBreachType,
) -> Option<TemperatureBreachType> {
    match breach_type {
        TemperatureBreachType::ColdConsecutive => Some(TemperatureBreachType::ColdCumulative),
        TemperatureBreachType::HotConsecutive => Some(TemperatureBreachType::HotCumulative),
        _ => None,
    }
}

fn sensor_add_breach_if_new(
    connection: &StorageConnection,
    sensor_row: &SensorRow,
    temperature_breach: &temperature_sensor::TemperatureBreach,
    breach_config: &temperature_sensor::TemperatureBreachConfig,
    is_fridge_tag: bool,
) -> Result<Option<TemperatureBreachRow>, RepositoryError> {
    let breach_row_type = get_breach_row_type(&temperature_breach.breach_type);
    let mut temperature_breach_option = get_matching_sensor_breach(
        connection,
        &sensor_row.id,
        temperature_breach.start_timestamp,
        &breach_row_type,
    )?;

    // A breach still ongoing at the last import is imported again, so pick it up if it was
    // imported under the previous type, rather than adding it again as a new breach
    if temperature_breach_option.is_none() && is_fridge_tag {
        if let Some(previous_type) = previous_fridge_tag_breach_type(&breach_row_type) {
            temperature_breach_option = get_matching_sensor_breach(
                connection,
                &sensor_row.id,
                temperature_breach.start_timestamp,
                &previous_type,
            )?;
        }
    }

    let temperature_breach_upsert = match temperature_breach_option {
        Some(existing_breach) => {
            let existing_breach_row = existing_breach.temperature_breach_row;
            if existing_breach_row.end_datetime == Some(temperature_breach.end_timestamp)
                && existing_breach_row.r#type == breach_row_type
            {
                return Ok(None);
            }
            let breach = TemperatureBreachRow {
                r#type: breach_row_type,
                end_datetime: Some(temperature_breach.end_timestamp),
                duration_milliseconds: temperature_breach.duration.num_milliseconds() as i32,
                ..existing_breach_row
            };
            log::info!("Updating breach {breach:?} ");
            breach
        }
        None => {
            let breach = TemperatureBreachRow {
                id: uuid(),
                store_id: sensor_row.store_id.clone(),
                sensor_id: sensor_row.id.clone(),
                location_id: sensor_row.location_id.clone(),
                start_datetime: temperature_breach.start_timestamp,
                end_datetime: Some(temperature_breach.end_timestamp),
                unacknowledged: true,
                duration_milliseconds: temperature_breach.duration.num_milliseconds() as i32,
                r#type: breach_row_type,
                threshold_duration_milliseconds: breach_config.duration.num_milliseconds() as i32,
                threshold_minimum: breach_config.minimum_temperature,
                threshold_maximum: breach_config.maximum_temperature,
                comment: None,
            };
            log::info!("Added breach {breach:?} ");
            breach
        }
    };

    TemperatureBreachRowRepository::new(connection).upsert_one(&temperature_breach_upsert)?;

    Ok(Some(temperature_breach_upsert))
}

fn sensor_add_daily_summary(
    connection: &StorageConnection,
    sensor_row: &SensorRow,
    daily_summary: &temperature_sensor::DailySummary,
    last_connected: Option<NaiveDateTime>,
) -> Result<(), RepositoryError> {
    let duration_milliseconds =
        |duration: Option<chrono::Duration>| duration.map(|d| d.num_milliseconds() as i32);
    let repository = TemperatureSummaryRowRepository::new(connection);

    // The day runs from the sensor's local midnight to the next, but the summary only covers it
    // up to when the sensor was read if the day was still in progress
    let local_midnight = |date: chrono::NaiveDate| {
        let midnight = date.and_time(NaiveTime::MIN);
        resolve_localtime(&midnight, "Daily summary").unwrap_or(midnight)
    };
    let start_datetime = local_midnight(daily_summary.date);
    let end_of_day = local_midnight(daily_summary.date + chrono::Duration::days(1));
    let end_datetime =
        last_connected.map_or(end_of_day, |last_connected| last_connected.min(end_of_day));

    let mut row = TemperatureSummaryRow {
        id: uuid(),
        store_id: sensor_row.store_id.clone(),
        sensor_id: sensor_row.id.clone(),
        location_id: sensor_row.location_id.clone(),
        period: TemperatureSummaryPeriod::Day,
        start_datetime,
        end_datetime,
        minimum_temperature: daily_summary.minimum_temperature,
        maximum_temperature: daily_summary.maximum_temperature,
        average_temperature: daily_summary.average_temperature,
        hot_duration_milliseconds: duration_milliseconds(daily_summary.hot_duration),
        cold_duration_milliseconds: duration_milliseconds(daily_summary.cold_duration),
        hot_threshold: daily_summary.hot_threshold,
        cold_threshold: daily_summary.cold_threshold,
    };

    // Update the day's existing summary if there is one, as it may have been in progress when the
    // sensor was last read. Unless it covers more of the day than this one: this is then from an
    // older read (e.g. an older file uploaded later), so would replace data with less of it.
    if let Some(existing) = repository.find_one_for_same_period(&row)? {
        if row.end_datetime < existing.end_datetime {
            return Ok(());
        }
        row.id = existing.id;
    }

    repository.upsert_one(&row)
}

fn sensor_add_breach_config_if_new(
    connection: &StorageConnection,
    sensor_row: &SensorRow,
    temperature_breach_config: &temperature_sensor::TemperatureBreachConfig,
) -> Result<(), RepositoryError> {
    let config_description = format!(
        "for {} minutes",
        temperature_breach_config.duration.num_minutes()
    );
    let breach_row_type = get_breach_row_type(&temperature_breach_config.breach_type);

    let config_description = match temperature_breach_config.breach_type {
        BreachType::ColdConsecutive => {
            format!(
                "Consecutive {config_description} colder than {}",
                temperature_breach_config.minimum_temperature
            )
        }
        BreachType::ColdCumulative => {
            format!(
                "Cumulative {config_description} colder than {}",
                temperature_breach_config.minimum_temperature
            )
        }
        BreachType::HotConsecutive => {
            format!(
                "Consecutive {config_description} hotter than {}",
                temperature_breach_config.maximum_temperature
            )
        }
        BreachType::HotCumulative => {
            format!(
                "Cumulative {config_description} hotter than {}",
                temperature_breach_config.maximum_temperature
            )
        }
    };

    let result = get_matching_sensor_breach_config(
        connection,
        &sensor_row.store_id,
        temperature_breach_config,
        &breach_row_type,
    )?;

    if !result.is_empty() {
        return Ok(());
    };

    let new_temperature_breach_config = TemperatureBreachConfigRow {
        id: uuid(),
        store_id: sensor_row.store_id.clone(),
        is_active: true,
        description: config_description.clone(),
        duration_milliseconds: temperature_breach_config.duration.num_milliseconds() as i32,
        r#type: breach_row_type,
        minimum_temperature: temperature_breach_config.minimum_temperature,
        maximum_temperature: temperature_breach_config.maximum_temperature,
    };

    TemperatureBreachConfigRowRepository::new(connection)
        .upsert_one(&new_temperature_breach_config)?;
    log::info!("Added sensor breach config {new_temperature_breach_config:?} ");
    Ok(())
}

fn sensor_add_if_new(
    connection: &StorageConnection,
    store_id: &str,
    temperature_sensor: &temperature_sensor::Sensor,
) -> Result<Option<String>, RepositoryError> {
    let result = get_matching_sensor_serial(connection, store_id, &temperature_sensor.serial)?;

    if !result.is_empty() {
        return Ok(None);
    };

    let mut interval_seconds = None;
    if let Some(interval_duration) = temperature_sensor.log_interval {
        interval_seconds = Some(interval_duration.num_seconds() as i32);
    }
    let new_sensor = SensorRow {
        id: uuid(),
        serial: temperature_sensor.serial.clone(),
        name: temperature_sensor.name.clone(),
        store_id: store_id.to_string(),
        location_id: None,
        last_connection_datetime: None,
        battery_level: None,
        is_active: true,
        log_interval: interval_seconds,
        r#type: get_sensor_type(&temperature_sensor.sensor_type),
    };
    SensorRowRepository::new(connection).upsert_one(&new_sensor)?;
    log::info!("Added sensor {new_sensor:?} ");
    Ok(Some(new_sensor.id))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadSensor {
    new_sensor_id: Option<String>,
    number_of_logs: u32,
    number_of_breaches: u32,
    start_datetime: Option<DateTime<Utc>>,
    end_datetime: Option<DateTime<Utc>>,
}

#[derive(Debug, Error)]
pub enum ReadSensorError {
    #[error(transparent)]
    DatabaseError(#[from] RepositoryError),
    #[error("Problem reading sensor data {0}")]
    StringError(String),
    #[error(transparent)]
    Other(#[from] anyhow::Error),
}

fn resolve_localtime(timestamp: &NaiveDateTime, context: &str) -> Option<NaiveDateTime> {
    // Local time conversion can fail if a time doesn't exist in the local timezone (e.g. due to Daylight Saving skipping an hour)
    // We also need to handle the case where the time is ambiguous e.g. there can be 2 different 2am times in the same day due to daylight saving
    match Local.from_local_datetime(timestamp) {
        LocalResult::None => {
            log::error!("Cannot convert to local timestamp ({context}) - {timestamp}");
            None
        }
        LocalResult::Single(r) => Some(r.naive_utc()),
        LocalResult::Ambiguous(r, _) => Some(r.naive_utc()),
    }
}

fn convert_from_localtime(
    sensor: &temperature_sensor::Sensor,
) -> Result<temperature_sensor::Sensor, ReadSensorError> {
    // map logs
    let logs_mapped: Option<Vec<temperature_sensor::TemperatureLog>> =
        sensor.clone().logs.map(|logs| {
            logs.into_iter()
                .filter(|log| resolve_localtime(&log.timestamp, "Temperature log").is_some())
                .map(
                    |temperature_sensor::TemperatureLog {
                         timestamp,
                         temperature,
                     }| {
                        let local =
                            resolve_localtime(&timestamp, "Temperature log").unwrap_or(timestamp);
                        temperature_sensor::TemperatureLog {
                            temperature,
                            timestamp: local,
                        }
                    },
                )
                .collect::<Vec<_>>()
        });
    // map temperature breaches
    let breaches_mapped: Option<Vec<temperature_sensor::TemperatureBreach>> =
        sensor.clone().breaches.map(|breaches| {
            breaches
                .into_iter()
                .map(
                    |temperature_sensor::TemperatureBreach {
                         breach_type,
                         start_timestamp,
                         end_timestamp,
                         duration,
                         acknowledged,
                     }| {
                        let local_start = resolve_localtime(&start_timestamp, "Breach start")
                            .unwrap_or(start_timestamp);
                        let local_end = resolve_localtime(&end_timestamp, "Breach end")
                            .unwrap_or(end_timestamp);
                        temperature_sensor::TemperatureBreach {
                            breach_type,
                            start_timestamp: local_start,
                            end_timestamp: local_end,
                            duration,
                            acknowledged,
                        }
                    },
                )
                .collect::<Vec<_>>()
        });
    // convert last connected timestamp
    let last_connected_timestamp_converted = match sensor.last_connected_timestamp {
        None => None,
        Some(last_connected_timestamp) => {
            resolve_localtime(&last_connected_timestamp, "Last connected timestamp")
        }
    };

    let mut sensor_mapped = sensor.clone();
    sensor_mapped.last_connected_timestamp = last_connected_timestamp_converted;
    sensor_mapped.breaches = breaches_mapped;
    sensor_mapped.logs = logs_mapped;

    Ok(sensor_mapped)
}

pub fn read_sensor(
    connection: &StorageConnection,
    store_id: &str,
    fridgetag_file: PathBuf,
) -> anyhow::Result<ReadSensor, ReadSensorError> {
    let filename = fridgetag_file.to_string_lossy();

    let temperature_sensor_unmapped =
        temperature_sensor::read_sensor_file(&filename).map_err(ReadSensorError::StringError)?;
    let temperature_sensor = convert_from_localtime(&temperature_sensor_unmapped)?;

    integrate_sensor_data(connection, store_id, temperature_sensor)
}

fn integrate_sensor_data(
    connection: &StorageConnection,
    store_id: &str,
    temperature_sensor: temperature_sensor::Sensor,
) -> anyhow::Result<ReadSensor, ReadSensorError> {
    let new_sensor_id = sensor_add_if_new(connection, store_id, &temperature_sensor)?;

    let result = get_matching_sensor_serial(connection, store_id, &temperature_sensor.serial)?;

    let sensor_row = result
        .clone()
        .pop()
        .context("Sensor could not be inserted or found in database")?
        .sensor_row;

    // Only Fridge-tags record daily summaries (checked before filtering, which may remove them all)
    let is_fridge_tag = temperature_sensor.daily_summaries.is_some();

    // Filter sensor data by previous last connected time
    let last_connected = sensor_row.last_connection_datetime;
    let temperature_sensor =
        temperature_sensor::filter_sensor(temperature_sensor, last_connected, None);

    let temperature_sensor_configs = temperature_sensor.configs.unwrap_or_default();
    for temperature_sensor_config in temperature_sensor_configs.iter() {
        sensor_add_breach_config_if_new(connection, &sensor_row, temperature_sensor_config)?;
    }

    let temperature_sensor_breaches = temperature_sensor.breaches.unwrap_or_default();
    let temperature_sensor_logs = temperature_sensor.logs.unwrap_or_default();

    let earliest_event_timestamp = temperature_sensor_logs
        .iter()
        .map(|log| log.timestamp)
        .chain(
            temperature_sensor_breaches
                .iter()
                .map(|breach| breach.start_timestamp),
        )
        .min();

    let latest_event_timestamp = temperature_sensor_logs
        .iter()
        .map(|log| log.timestamp)
        .chain(
            temperature_sensor_breaches
                .iter()
                .map(|breach| breach.end_timestamp),
        )
        .max();

    let temperature_sensor_daily_summaries = temperature_sensor.daily_summaries.unwrap_or_default();

    let result = ReadSensor {
        new_sensor_id,
        number_of_logs: temperature_sensor_logs.len() as u32,
        number_of_breaches: temperature_sensor_breaches.len() as u32,
        start_datetime: earliest_event_timestamp
            .map(|v| DateTime::<Utc>::from_naive_utc_and_offset(v, Utc)),
        end_datetime: latest_event_timestamp
            .map(|v| DateTime::<Utc>::from_naive_utc_and_offset(v, Utc)),
    };

    for temperature_sensor_log in temperature_sensor_logs {
        sensor_add_log_if_new(connection, &sensor_row, &temperature_sensor_log)?;
    }

    // Without a read time we can't tell how much of the latest day (which may have been in
    // progress) its summary covers, so leave it for a later read
    let last_connected = temperature_sensor.last_connected_timestamp;
    let latest_date = temperature_sensor_daily_summaries
        .iter()
        .map(|daily_summary| daily_summary.date)
        .max();
    for daily_summary in temperature_sensor_daily_summaries
        .iter()
        .filter(|daily_summary| last_connected.is_some() || Some(daily_summary.date) != latest_date)
    {
        sensor_add_daily_summary(connection, &sensor_row, daily_summary, last_connected)?;
    }

    // Add consecutive then cumulative breaches, order is important because breach and log association
    // is priorities for consecutive breach i.e. if log is in both cumulative and consecutive breach
    // the breach id would be from consecutive
    for temperature_sensor_breach in sort_breaches_by_type(temperature_sensor_breaches) {
        // Look up matching config from the USB data and snapshot it as part of the breach
        if let Some(temperature_sensor_config) = temperature_sensor_configs
            .iter()
            .find(|&t| t.breach_type == temperature_sensor_breach.breach_type)
        {
            let upserted_breach = sensor_add_breach_if_new(
                connection,
                &sensor_row,
                &temperature_sensor_breach,
                temperature_sensor_config,
                is_fridge_tag,
            )?;

            if let Some(upserted_breach) = upserted_breach {
                update_sensor_logs_for_breach(connection, &upserted_breach)?;
            }
        }
    }

    // Finally, update sensor's last connected time if this read is later (an older file uploaded
    // later mustn't move it back, or the next import would bring in data already imported).
    // None orders before any time, so a sensor's first read time is set, and a file without one
    // doesn't clear it.
    if temperature_sensor.last_connected_timestamp > sensor_row.last_connection_datetime {
        SensorRowRepository::new(connection).upsert_one(&SensorRow {
            last_connection_datetime: temperature_sensor.last_connected_timestamp,
            ..sensor_row
        })?;
    }

    Ok(result)
}

// First of all consecutive and then cumulative
fn breach_sort_weight(breach: &TemperatureBreachType) -> u8 {
    use TemperatureBreachType::*;
    match breach {
        ColdConsecutive => 1,
        HotConsecutive => 2,
        ColdCumulative => 3,
        HotCumulative => 4,
        Excursion => 5,
    }
}

fn sort_breaches_by_type(
    mut breaches: Vec<temperature_sensor::TemperatureBreach>,
) -> Vec<temperature_sensor::TemperatureBreach> {
    breaches.sort_by(|a, b| {
        breach_sort_weight(&get_breach_row_type(&a.breach_type))
            .cmp(&breach_sort_weight(&get_breach_row_type(&b.breach_type)))
    });

    breaches
}

#[cfg(test)]
mod test {

    use super::{integrate_sensor_data, resolve_localtime};
    use crate::{
        sensor::fridge_tag::breach_sort_weight,
        test_helpers::{ServiceTestContext, setup_all_and_service_provider},
    };
    use chrono::{Duration, NaiveDate, NaiveDateTime};
    use repository::{
        EqualFilter, Pagination, SensorFilter, SensorRepository, SensorRowRepository, Sort,
        TemperatureBreachFilter, TemperatureBreachRepository, TemperatureBreachRow,
        TemperatureBreachType, TemperatureLogFilter, TemperatureLogRepository,
        TemperatureLogSortField, TemperatureSummaryRowRepository,
        mock::{MockDataInserts, mock_store_a, mock_store_b},
    };
    use temperature_sensor as ts;

    #[actix_rt::test]
    async fn data_from_fridge_tag() {
        // util::init_logger(util::LogLevel::Warn);

        let ServiceTestContext { connection, .. } = setup_all_and_service_provider(
            "data_from_fridge_tag",
            MockDataInserts::none().names().stores(),
        )
        .await;

        let base_date = NaiveDate::from_ymd_opt(2024, 1, 1).unwrap();
        // This data is mapped to temperature log row insert and then to expected results
        // of temperature logs with associated breaches

        // MOCK DATA
        let log_data = vec![
            ((9, 1, 1), 3.0, "normal"),
            ((9, 15, 1), 9.0, "not captured by breach"),
            ((9, 30, 1), 3.0, "normal"),
            ((9, 45, 1), 3.0, "normal"),
            ((10, 1, 1), 3.0, "normal"),
            ((10, 15, 1), 10.0, "hotcumulative"),
            ((10, 30, 1), 8.1, "hotcumulative"),
            ((10, 45, 1), 3.0, "normal"),
            ((11, 1, 2), 8.5, "hotconsecutive"),
            ((11, 15, 1), 8.6, "hotconsecutive"),
            ((11, 30, 1), 8.2, "hotconsecutive"),
            ((11, 45, 1), 8.9, "hotconsecutive"),
            ((12, 1, 1), 8.1, "hotconsecutive"),
            ((12, 15, 1), 8.9, "hotconsecutive"),
            ((12, 30, 1), 10.0, "hotcumulative"),
            ((12, 45, 1), 11.0, "hotcumulative"),
            ((13, 1, 1), 9.0, "hotcumulative"),
            ((13, 15, 1), 8.6, "hotcumulative"),
            // s2 = step two
            ((13, 30, 1), 10.1, "s2-hotcumulative"),
            ((13, 45, 1), -1.0, "s2-coldcumulative"),
            ((14, 1, 1), 9.0, "s2-hotcumulative"),
        ];

        let s2_log_data = vec![
            ((14, 15, 1), 7.0, "normal"),
            ((14, 30, 1), 9.0, "s2-hotcumulative"),
            ((14, 45, 1), 1.5, "s2-coldcumulative"),
            ((15, 1, 1), 1.1, "s2-coldconsecutive"),
            ((15, 15, 1), 0.5, "s2-coldconsecutive"),
            ((15, 30, 1), -3.0, "s2-coldconsecutive"),
            ((15, 45, 1), 0.0, "s2-coldcumulative"),
            ((16, 1, 1), -2.5, "s2-coldcumulative"),
            ((16, 15, 1), 3.0, "normal"),
        ];

        let breach_data = vec![
            (
                ts::BreachType::HotCumulative,
                base_date.and_hms_opt(10, 1, 1).unwrap(), // Start
                base_date.and_hms_opt(13, 20, 1).unwrap(), // Finish
            ),
            (
                ts::BreachType::HotConsecutive,
                base_date.and_hms_opt(11, 1, 1).unwrap(), // Start
                base_date.and_hms_opt(12, 20, 1).unwrap(), // Finish
            ),
        ];

        let s2_breach_data = vec![
            (
                ts::BreachType::HotCumulative,
                base_date.and_hms_opt(10, 1, 1).unwrap(), // Start
                base_date.and_hms_opt(14, 30, 1).unwrap(), // Finish - Updated
            ),
            // Added
            (
                ts::BreachType::ColdConsecutive,
                base_date.and_hms_opt(15, 1, 1).unwrap(), // Start
                base_date.and_hms_opt(15, 30, 1).unwrap(), // Finish
            ),
            (
                ts::BreachType::ColdCumulative,
                base_date.and_hms_opt(13, 45, 1).unwrap(), // Start
                base_date.and_hms_opt(16, 1, 1).unwrap(),  // Finish
            ),
            // Previous
            (
                ts::BreachType::HotConsecutive,
                base_date.and_hms_opt(11, 1, 1).unwrap(), // Start
                base_date.and_hms_opt(12, 20, 1).unwrap(), // Finish
            ),
        ];

        let configs = Some(vec![
            ts::TemperatureBreachConfig {
                breach_type: ts::BreachType::HotCumulative,
                maximum_temperature: 8.0,
                minimum_temperature: -273.0,
                duration: Duration::minutes(60),
            },
            ts::TemperatureBreachConfig {
                breach_type: ts::BreachType::HotConsecutive,
                maximum_temperature: 8.0,
                minimum_temperature: -273.0,
                duration: Duration::minutes(5),
            },
            ts::TemperatureBreachConfig {
                breach_type: ts::BreachType::ColdConsecutive,
                maximum_temperature: 100.0,
                minimum_temperature: 2.0,
                duration: Duration::minutes(5),
            },
            ts::TemperatureBreachConfig {
                breach_type: ts::BreachType::ColdCumulative,
                maximum_temperature: 100.0,
                minimum_temperature: 2.0,
                duration: Duration::minutes(60),
            },
        ]);

        // STEP 1
        let data = ts::Sensor {
            sensor_type: ts::SensorType::Berlinger,
            breaches: Some(
                breach_data
                    .clone()
                    .into_iter()
                    .map(
                        |(breach_type, start_timestamp, end_timestamp)| ts::TemperatureBreach {
                            duration: end_timestamp - start_timestamp,
                            breach_type,
                            start_timestamp,
                            end_timestamp,
                            acknowledged: true,
                        },
                    )
                    .collect(),
            ),
            configs: configs.clone(),
            logs: Some(
                log_data
                    .iter()
                    .map(|((h, mi, s), t, _)| ts::TemperatureLog {
                        temperature: *t,
                        timestamp: base_date.and_hms_opt(*h, *mi, *s).unwrap(),
                    })
                    .collect(),
            ),
            // Required, but not used fields
            serial: "sensor1_serial".to_string(),
            name: "sensor1_name".to_string(),
            last_connected_timestamp: None,
            log_interval: None,
            daily_summaries: None,
        };

        // INTERGRATE MOCK DATA
        let read_sensor =
            integrate_sensor_data(&connection, &mock_store_a().id, data.clone()).unwrap();

        // The range is sent as UTC, so it can go straight into a DateTime filter
        let read_sensor = serde_json::to_value(&read_sensor).unwrap();
        assert_eq!(read_sensor["startDatetime"], "2024-01-01T09:01:01Z");
        assert_eq!(read_sensor["endDatetime"], "2024-01-01T14:01:01Z");

        // CHECK BREACHES
        let mut breaches = TemperatureBreachRepository::new(&connection)
            .query_by_filter(TemperatureBreachFilter::new())
            .unwrap();

        // Sort them
        breaches.sort_by(|a, b| {
            breach_sort_weight(&a.temperature_breach_row.r#type)
                .cmp(&breach_sort_weight(&b.temperature_breach_row.r#type))
        });

        assert_eq!(breaches.len(), 2);
        let s1_breaches = breaches
            .into_iter()
            .map(|b| b.temperature_breach_row)
            .collect::<Vec<TemperatureBreachRow>>();

        assert_eq!(
            s1_breaches,
            vec![
                TemperatureBreachRow {
                    duration_milliseconds: (60 + 19) * 60 * 1000,
                    r#type: TemperatureBreachType::HotConsecutive,
                    threshold_minimum: -273.0,
                    threshold_maximum: 8.0,
                    threshold_duration_milliseconds: 5 * 60 * 1000,
                    start_datetime: base_date.and_hms_opt(11, 1, 1).unwrap(),
                    end_datetime: base_date.and_hms_opt(12, 20, 1),
                    ..s1_breaches[0].clone()
                },
                TemperatureBreachRow {
                    duration_milliseconds: ((3 * 60) + 19) * 60 * 1000,
                    r#type: TemperatureBreachType::HotCumulative,
                    threshold_minimum: -273.0,
                    threshold_maximum: 8.0,
                    threshold_duration_milliseconds: 60 * 60 * 1000,
                    start_datetime: base_date.and_hms_opt(10, 1, 1).unwrap(),
                    end_datetime: base_date.and_hms_opt(13, 20, 1),
                    ..s1_breaches[1].clone()
                }
            ]
        );

        // CHECK LOGS
        type VecShape = Vec<(Option<NaiveDateTime>, f64, Option<String>)>;
        let logs = TemperatureLogRepository::new(&connection)
            .query(
                Pagination::all(),
                None,
                Some(Sort {
                    key: TemperatureLogSortField::Datetime,
                    desc: Some(false),
                }),
            )
            .unwrap()
            .into_iter()
            .map(|l| {
                // Map to (datetime, temperature, breach_id)
                (
                    Some(l.temperature_log_row.datetime),
                    l.temperature_log_row.temperature,
                    l.temperature_log_row.temperature_breach_id,
                )
            })
            .collect::<VecShape>();

        assert_eq!(
            logs,
            // Map to (datetime, temperature, breach_id)
            log_data
                .iter()
                .map(|((h, mi, s), t, desc)| (
                    base_date.and_hms_opt(*h, *mi, *s),
                    *t,
                    match *desc {
                        "hotconsecutive" => Some(s1_breaches[0].id.clone()),
                        "hotcumulative" => Some(s1_breaches[1].id.clone()),
                        _ => None,
                    }
                ))
                .collect::<VecShape>(),
        );

        // STEP 2
        // Use s2 data and add cold configs
        let s2_data = temperature_sensor::Sensor {
            breaches: Some(
                s2_breach_data
                    .into_iter()
                    .map(
                        |(breach_type, start_timestamp, end_timestamp)| ts::TemperatureBreach {
                            duration: end_timestamp - start_timestamp,
                            breach_type,
                            start_timestamp,
                            end_timestamp,
                            acknowledged: true,
                        },
                    )
                    .collect(),
            ),
            logs: Some(
                s2_log_data
                    .iter()
                    .map(|((h, mi, s), t, _)| ts::TemperatureLog {
                        temperature: *t,
                        timestamp: base_date.and_hms_opt(*h, *mi, *s).unwrap(),
                    })
                    .collect(),
            ),
            ..data.clone()
        };

        // INTERGRATE MOCK DATA
        integrate_sensor_data(&connection, &mock_store_a().id, s2_data).unwrap();

        // CHECK BREACHES
        let mut breaches = TemperatureBreachRepository::new(&connection)
            .query_by_filter(TemperatureBreachFilter::new())
            .unwrap();

        // Sort them
        breaches.sort_by(|a, b| {
            breach_sort_weight(&a.temperature_breach_row.r#type)
                .cmp(&breach_sort_weight(&b.temperature_breach_row.r#type))
        });

        assert_eq!(breaches.len(), 4); // Now 4
        let s2_breaches = breaches
            .into_iter()
            .map(|b| b.temperature_breach_row)
            .collect::<Vec<TemperatureBreachRow>>();

        assert_eq!(
            s2_breaches,
            vec![
                TemperatureBreachRow {
                    duration_milliseconds: (29) * 60 * 1000,
                    r#type: TemperatureBreachType::ColdConsecutive,
                    threshold_minimum: 2.0,
                    threshold_maximum: 100.0,
                    threshold_duration_milliseconds: 5 * 60 * 1000,
                    start_datetime: base_date.and_hms_opt(15, 1, 1).unwrap(),
                    end_datetime: base_date.and_hms_opt(15, 30, 1),
                    ..s2_breaches[0].clone()
                },
                s1_breaches[0].clone(), // Hot consecutive didn't change
                TemperatureBreachRow {
                    duration_milliseconds: ((2 * 60) + 15 + 1) * 60 * 1000,
                    r#type: TemperatureBreachType::ColdCumulative,
                    threshold_minimum: 2.0,
                    threshold_maximum: 100.0,
                    threshold_duration_milliseconds: 60 * 60 * 1000,
                    start_datetime: base_date.and_hms_opt(13, 45, 1).unwrap(),
                    end_datetime: base_date.and_hms_opt(16, 1, 1),
                    ..s2_breaches[2].clone()
                },
                TemperatureBreachRow {
                    // Only duration and end_datetime changed for Hot cumulative
                    duration_milliseconds: ((4 * 60) + 29) * 60 * 1000,
                    end_datetime: base_date.and_hms_opt(14, 30, 1),
                    ..s1_breaches[1].clone()
                }
            ]
        );

        // CHECK LOGS
        let logs = TemperatureLogRepository::new(&connection)
            .query(
                Pagination::all(),
                None,
                Some(Sort {
                    key: TemperatureLogSortField::Datetime,
                    desc: Some(false),
                }),
            )
            .unwrap()
            .into_iter()
            .map(|l| {
                // Map to (datetime, temperature, breach_id)
                (
                    Some(l.temperature_log_row.datetime),
                    l.temperature_log_row.temperature,
                    l.temperature_log_row.temperature_breach_id,
                )
            })
            .collect::<VecShape>();

        assert_eq!(
            logs,
            // Map to (datetime, temperature, breach_id)
            log_data
                .iter()
                .chain(s2_log_data.iter())
                .map(|((h, mi, s), t, desc)| (
                    base_date.and_hms_opt(*h, *mi, *s),
                    *t,
                    match *desc {
                        "hotconsecutive" => Some(s2_breaches[1].id.clone()),
                        "hotcumulative" | "s2-hotcumulative" => Some(s2_breaches[3].id.clone()),
                        "s2-coldconsecutive" => Some(s2_breaches[0].id.clone()),
                        "s2-coldcumulative" => Some(s2_breaches[2].id.clone()),
                        _ => None,
                    }
                ))
                .collect::<VecShape>(),
        );

        // --- Importing fridge tags with the same breach config - expected behaviour --
        // Sensor 1 is already imported above, into store_a

        // 1. Importing different sensor with same config into the same store: should pass
        let new_sensor = ts::Sensor {
            serial: "NEW_SENSOR".to_string(),
            ..data.clone()
        };
        integrate_sensor_data(&connection, &mock_store_a().id, new_sensor).unwrap();

        // 2. Importing different sensor into a different store: should pass
        // Resolved by the removal of the description unique constraint
        let new_sensor_2 = ts::Sensor {
            serial: "NEW_SENSOR_2".to_string(),
            ..data.clone()
        };
        integrate_sensor_data(&connection, &mock_store_b().id, new_sensor_2).unwrap();

        // 3. Importing the same sensor into a different store: see
        // fridge_tag_same_serial_in_another_store
    }

    #[actix_rt::test]
    async fn fridge_tag_same_serial_in_another_store() {
        let ServiceTestContext { connection, .. } = setup_all_and_service_provider(
            "fridge_tag_same_serial_in_another_store",
            MockDataInserts::none().names().stores(),
        )
        .await;

        let base_date = NaiveDate::from_ymd_opt(2024, 1, 1).unwrap();
        let sensor = |hour: u32| ts::Sensor {
            sensor_type: ts::SensorType::Berlinger,
            serial: "shared_serial".to_string(),
            name: "shared_name".to_string(),
            last_connected_timestamp: base_date.and_hms_opt(hour, 30, 0),
            log_interval: None,
            configs: Some(vec![ts::TemperatureBreachConfig {
                breach_type: ts::BreachType::HotConsecutive,
                maximum_temperature: 8.0,
                minimum_temperature: -273.0,
                duration: Duration::minutes(5),
            }]),
            breaches: Some(vec![ts::TemperatureBreach {
                breach_type: ts::BreachType::HotConsecutive,
                start_timestamp: base_date.and_hms_opt(hour, 0, 0).unwrap(),
                end_timestamp: base_date.and_hms_opt(hour, 20, 0).unwrap(),
                duration: Duration::minutes(20),
                acknowledged: true,
            }]),
            logs: Some(vec![ts::TemperatureLog {
                temperature: 9.0,
                timestamp: base_date.and_hms_opt(hour, 10, 0).unwrap(),
            }]),
            daily_summaries: None,
        };
        let store_sensors = |store_id: String| {
            SensorRepository::new(&connection)
                .query_by_filter(SensorFilter::new().store_id(EqualFilter::equal_to(store_id)))
                .unwrap()
        };
        let sensor_logs =
            |sensor_id: &str| {
                TemperatureLogRepository::new(&connection)
                    .query_by_filter(TemperatureLogFilter::new().sensor(
                        SensorFilter::new().id(EqualFilter::equal_to(sensor_id.to_string())),
                    ))
                    .unwrap()
            };
        let sensor_breaches =
            |sensor_id: &str| {
                TemperatureBreachRepository::new(&connection)
                    .query_by_filter(TemperatureBreachFilter::new().sensor(
                        SensorFilter::new().id(EqualFilter::equal_to(sensor_id.to_string())),
                    ))
                    .unwrap()
            };

        // Store B's sensor
        integrate_sensor_data(&connection, &mock_store_b().id, sensor(9)).unwrap();
        let store_b_sensors = store_sensors(mock_store_b().id);
        let store_b_sensor_id = store_b_sensors[0].sensor_row.id.clone();
        let store_b_logs = sensor_logs(&store_b_sensor_id);
        let store_b_breaches = sensor_breaches(&store_b_sensor_id);

        // A later read of the same serial, uploaded into store A
        let read_sensor =
            integrate_sensor_data(&connection, &mock_store_a().id, sensor(11)).unwrap();

        // Store B's sensor, logs and breaches are untouched
        assert_eq!(store_sensors(mock_store_b().id), store_b_sensors);
        assert_eq!(sensor_logs(&store_b_sensor_id), store_b_logs);
        assert_eq!(sensor_breaches(&store_b_sensor_id), store_b_breaches);

        // The data went into a new sensor of store A's, as for a new serial
        let store_a_sensors = store_sensors(mock_store_a().id);
        assert_eq!(store_a_sensors.len(), 1);
        let store_a_sensor = &store_a_sensors[0].sensor_row;
        assert_eq!(store_a_sensor.serial, "shared_serial");
        assert_eq!(
            serde_json::to_value(&read_sensor).unwrap()["newSensorId"],
            store_a_sensor.id
        );
        let store_a_logs = sensor_logs(&store_a_sensor.id);
        assert_eq!(store_a_logs.len(), 1);
        assert_eq!(
            store_a_logs[0].temperature_log_row.store_id,
            mock_store_a().id
        );
        let store_a_breaches = sensor_breaches(&store_a_sensor.id);
        assert_eq!(store_a_breaches.len(), 1);
        assert_eq!(
            store_a_breaches[0].temperature_breach_row.store_id,
            mock_store_a().id
        );
    }

    #[actix_rt::test]
    async fn fridge_tag_daily_summaries_and_previous_breach_type() {
        let ServiceTestContext { connection, .. } = setup_all_and_service_provider(
            "fridge_tag_daily_summaries_and_previous_breach_type",
            MockDataInserts::none().names().stores(),
        )
        .await;

        let day_1 = NaiveDate::from_ymd_opt(2024, 1, 1).unwrap();
        let day_2 = NaiveDate::from_ymd_opt(2024, 1, 2).unwrap();
        let day_3 = NaiveDate::from_ymd_opt(2024, 1, 3).unwrap();
        // Times are passed in as they would be after reading the file: the sensor's local time
        // converted to UTC (the server's time zone is taken to be the sensor's)
        let utc = |date: NaiveDate, hour| {
            resolve_localtime(&date.and_hms_opt(hour, 0, 0).unwrap(), "test").unwrap()
        };
        let breach_start = utc(day_2, 2);
        let first_read = utc(day_2, 18);
        let second_read = utc(day_3, 4);

        let daily_summary = |date, average_temperature, hot_minutes| ts::DailySummary {
            date,
            minimum_temperature: Some(2.0),
            maximum_temperature: Some(12.0),
            average_temperature: Some(average_temperature),
            hot_duration: Some(Duration::minutes(hot_minutes)),
            cold_duration: Some(Duration::zero()),
            hot_threshold: Some(8.0),
            cold_threshold: Some(-0.5),
        };
        let breach = |breach_type, end_timestamp: NaiveDateTime| ts::TemperatureBreach {
            breach_type,
            start_timestamp: breach_start,
            end_timestamp,
            duration: end_timestamp - breach_start,
            acknowledged: false,
        };
        let config = |breach_type| ts::TemperatureBreachConfig {
            breach_type,
            maximum_temperature: 8.0,
            minimum_temperature: -273.0,
            duration: Duration::minutes(600),
        };
        let sensor = |last_connected_timestamp, breaches, configs, daily_summaries| ts::Sensor {
            sensor_type: ts::SensorType::Berlinger,
            serial: "fridge_tag_serial".to_string(),
            name: "Fridge-tag 2".to_string(),
            last_connected_timestamp,
            log_interval: None,
            breaches: Some(breaches),
            configs: Some(configs),
            logs: None,
            daily_summaries: Some(daily_summaries),
        };
        // An import from before alarms were typed as consecutive, read on the evening of day 2
        // with the breach ongoing
        let first_file = sensor(
            Some(first_read),
            vec![breach(ts::BreachType::HotCumulative, first_read)],
            vec![config(ts::BreachType::HotCumulative)],
            vec![daily_summary(day_1, 4.5, 0), daily_summary(day_2, 6.0, 300)],
        );
        let sensor_id = integrate_sensor_data(&connection, &mock_store_a().id, first_file.clone())
            .unwrap()
            .new_sensor_id
            .unwrap();

        // Day 2 was in progress at the first read
        let summaries = TemperatureSummaryRowRepository::new(&connection)
            .find_many_by_sensor_id(&sensor_id)
            .unwrap();
        assert_eq!(summaries.len(), 2);
        assert_eq!(summaries[1].start_datetime, utc(day_2, 0));
        assert_eq!(summaries[1].end_datetime, first_read);

        // The next import has the breach as consecutive, day 2 complete and day 3 in progress
        integrate_sensor_data(
            &connection,
            &mock_store_a().id,
            sensor(
                Some(second_read),
                vec![breach(ts::BreachType::HotConsecutive, utc(day_3, 3))],
                vec![config(ts::BreachType::HotConsecutive)],
                vec![
                    daily_summary(day_1, 4.5, 0),
                    daily_summary(day_2, 7.5, 720),
                    daily_summary(day_3, 5.0, 0),
                ],
            ),
        )
        .unwrap();

        // The first file uploaded again later changes nothing: its day 2 is from an older read
        integrate_sensor_data(&connection, &mock_store_a().id, first_file).unwrap();

        // The breach is updated & retyped, not added again
        let breaches = TemperatureBreachRepository::new(&connection)
            .query_by_filter(TemperatureBreachFilter::new())
            .unwrap();
        assert_eq!(breaches.len(), 1);
        let breach_row = &breaches[0].temperature_breach_row;
        assert_eq!(breach_row.r#type, TemperatureBreachType::HotConsecutive);
        assert_eq!(breach_row.end_datetime, Some(utc(day_3, 3)));

        // The older read didn't move the sensor's last connected time back
        let sensor_row = SensorRowRepository::new(&connection)
            .find_one_by_id_any_store(&breach_row.sensor_id)
            .unwrap()
            .unwrap();
        assert_eq!(sensor_row.last_connection_datetime, Some(second_read));

        // One summary per day: day 2 completed by the second read, day 3 in progress at it
        let summaries = TemperatureSummaryRowRepository::new(&connection)
            .find_many_by_sensor_id(&breach_row.sensor_id)
            .unwrap();
        assert_eq!(summaries.len(), 3);
        assert_eq!(summaries[0].start_datetime, utc(day_1, 0));
        assert_eq!(summaries[0].end_datetime, utc(day_2, 0));
        assert_eq!(summaries[0].average_temperature, Some(4.5));
        assert_eq!(summaries[1].start_datetime, utc(day_2, 0));
        assert_eq!(summaries[1].end_datetime, utc(day_3, 0));
        assert_eq!(summaries[1].average_temperature, Some(7.5));
        assert_eq!(
            summaries[1].hot_duration_milliseconds,
            Some(720 * 60 * 1000)
        );
        assert_eq!(summaries[1].store_id, mock_store_a().id);
        assert_eq!(summaries[2].start_datetime, utc(day_3, 0));
        assert_eq!(summaries[2].end_datetime, second_read);

        // A later read's summary of day 2 covers as much of it, so still applies
        let third_read = utc(day_3, 10);
        integrate_sensor_data(
            &connection,
            &mock_store_a().id,
            sensor(
                Some(third_read),
                vec![],
                vec![],
                vec![daily_summary(day_2, 8.0, 720), daily_summary(day_3, 5.5, 0)],
            ),
        )
        .unwrap();
        let summaries = TemperatureSummaryRowRepository::new(&connection)
            .find_many_by_sensor_id(&breach_row.sensor_id)
            .unwrap();
        assert_eq!(summaries.len(), 3);
        assert_eq!(summaries[1].end_datetime, utc(day_3, 0));
        assert_eq!(summaries[1].average_temperature, Some(8.0));
        assert_eq!(summaries[2].end_datetime, third_read);
        assert_eq!(summaries[2].average_temperature, Some(5.5));
    }

    #[actix_rt::test]
    async fn fridge_tag_daily_summaries_without_read_time() {
        let ServiceTestContext { connection, .. } = setup_all_and_service_provider(
            "fridge_tag_daily_summaries_without_read_time",
            MockDataInserts::none().names().stores(),
        )
        .await;

        let day_1 = NaiveDate::from_ymd_opt(2024, 1, 1).unwrap();
        let day_2 = NaiveDate::from_ymd_opt(2024, 1, 2).unwrap();
        let utc = |date: NaiveDate| {
            resolve_localtime(&date.and_hms_opt(0, 0, 0).unwrap(), "test").unwrap()
        };
        let daily_summary = |date| ts::DailySummary {
            date,
            minimum_temperature: Some(2.0),
            maximum_temperature: Some(6.0),
            average_temperature: Some(4.0),
            hot_duration: None,
            cold_duration: None,
            hot_threshold: None,
            cold_threshold: None,
        };

        let sensor_id = integrate_sensor_data(
            &connection,
            &mock_store_a().id,
            ts::Sensor {
                sensor_type: ts::SensorType::Berlinger,
                serial: "fridge_tag_serial".to_string(),
                name: "Fridge-tag 2".to_string(),
                last_connected_timestamp: None,
                log_interval: None,
                breaches: None,
                configs: None,
                logs: None,
                daily_summaries: Some(vec![daily_summary(day_1), daily_summary(day_2)]),
            },
        )
        .unwrap()
        .new_sensor_id
        .unwrap();

        // Day 2 may have been in progress, so only the complete day 1 is added
        let summaries = TemperatureSummaryRowRepository::new(&connection)
            .find_many_by_sensor_id(&sensor_id)
            .unwrap();
        assert_eq!(summaries.len(), 1);
        assert_eq!(summaries[0].start_datetime, utc(day_1));
        assert_eq!(summaries[0].end_datetime, utc(day_2));
    }
}
