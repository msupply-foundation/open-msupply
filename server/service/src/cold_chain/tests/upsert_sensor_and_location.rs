// Temperature logs and breaches written through the cold chain API take the request's store,
// so their sensor and location must be that store's own
mod test {
    use chrono::NaiveDateTime;
    use repository::{
        TemperatureBreachRowRepository, TemperatureBreachType, TemperatureLogRowRepository,
        mock::{
            MockDataInserts, mock_location_1, mock_location_in_another_store, mock_sensor_1,
            mock_sensor_in_another_store, mock_store_a, mock_temperature_breach_1,
            mock_temperature_breach_2, mock_temperature_log_1a,
        },
        temperature_breach::{TemperatureBreachFilter, TemperatureBreachRepository},
        temperature_log::{TemperatureLogFilter, TemperatureLogRepository},
        test_db::setup_all,
    };

    use crate::{
        cold_chain::{
            insert_temperature_breach::{InsertTemperatureBreach, InsertTemperatureBreachError},
            insert_temperature_log::{InsertTemperatureLog, InsertTemperatureLogError},
            update_temperature_breach::{UpdateTemperatureBreach, UpdateTemperatureBreachError},
            update_temperature_log::{UpdateTemperatureLog, UpdateTemperatureLogError},
        },
        service_provider::ServiceProvider,
    };

    /// (sensor, location) pairs a store A request may not use
    fn not_store_a() -> Vec<(String, Option<String>)> {
        vec![
            (mock_sensor_in_another_store().id, None),
            ("invalid".to_string(), None),
            (
                mock_sensor_1().id,
                Some(mock_location_in_another_store().id),
            ),
            (mock_sensor_1().id, Some("invalid".to_string())),
        ]
    }

    fn datetime() -> NaiveDateTime {
        NaiveDateTime::parse_from_str("2024-01-01T10:00:00", "%Y-%m-%dT%H:%M:%S").unwrap()
    }

    #[actix_rt::test]
    async fn temperature_log_sensor_and_location_belong_to_store() {
        let (_, connection, connection_manager, _) = setup_all(
            "temperature_log_sensor_and_location_belong_to_store",
            MockDataInserts::all(),
        )
        .await;
        let service_provider = ServiceProvider::new(connection_manager);
        let ctx = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = &service_provider.cold_chain_service;
        let all_logs = || {
            TemperatureLogRepository::new(&connection)
                .query_by_filter(TemperatureLogFilter::new())
                .unwrap()
        };
        let logs_before = all_logs();

        for (sensor_id, location_id) in not_store_a() {
            let expected_insert_error = if location_id.is_some() {
                InsertTemperatureLogError::LocationDoesNotExist
            } else {
                InsertTemperatureLogError::SensorDoesNotExist
            };
            assert_eq!(
                service.insert_temperature_log(
                    &ctx,
                    InsertTemperatureLog {
                        id: "new_log".to_string(),
                        temperature: 5.0,
                        sensor_id: sensor_id.clone(),
                        location_id: location_id.clone(),
                        datetime: datetime(),
                        temperature_breach_id: None,
                    },
                ),
                Err(expected_insert_error)
            );

            let expected_update_error = if location_id.is_some() {
                UpdateTemperatureLogError::LocationDoesNotExist
            } else {
                UpdateTemperatureLogError::SensorDoesNotExist
            };
            assert_eq!(
                service.update_temperature_log(
                    &ctx,
                    UpdateTemperatureLog {
                        id: mock_temperature_log_1a().id,
                        temperature: 5.0,
                        sensor_id,
                        location_id,
                        datetime: datetime(),
                        temperature_breach_id: None,
                    },
                ),
                Err(expected_update_error)
            );
        }

        // Nothing added or changed
        assert_eq!(all_logs(), logs_before);

        // The store's own sensor and location, or no location, are fine
        for location_id in [Some(mock_location_1().id), None] {
            service
                .insert_temperature_log(
                    &ctx,
                    InsertTemperatureLog {
                        id: format!("new_log_{}", location_id.is_some()),
                        temperature: 5.0,
                        sensor_id: mock_sensor_1().id,
                        location_id: location_id.clone(),
                        datetime: datetime(),
                        temperature_breach_id: None,
                    },
                )
                .unwrap();
            service
                .update_temperature_log(
                    &ctx,
                    UpdateTemperatureLog {
                        id: mock_temperature_log_1a().id,
                        temperature: 5.0,
                        sensor_id: mock_sensor_1().id,
                        location_id: location_id.clone(),
                        datetime: datetime(),
                        temperature_breach_id: None,
                    },
                )
                .unwrap();
            assert_eq!(
                TemperatureLogRowRepository::new(&connection)
                    .find_one_by_id(&mock_temperature_log_1a().id)
                    .unwrap()
                    .unwrap()
                    .location_id,
                location_id
            );
        }
    }

    #[actix_rt::test]
    async fn temperature_log_breach_belongs_to_store() {
        let (_, connection, connection_manager, _) = setup_all(
            "temperature_log_breach_belongs_to_store",
            MockDataInserts::all(),
        )
        .await;
        let service_provider = ServiceProvider::new(connection_manager);
        let ctx = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = &service_provider.cold_chain_service;
        let all_logs = || {
            TemperatureLogRepository::new(&connection)
                .query_by_filter(TemperatureLogFilter::new())
                .unwrap()
        };
        let all_breaches = || {
            TemperatureBreachRepository::new(&connection)
                .query_by_filter(TemperatureBreachFilter::new())
                .unwrap()
        };
        let logs_before = all_logs();
        let breaches_before = all_breaches();
        let insert = |id: &str, temperature_breach_id: Option<String>| InsertTemperatureLog {
            id: id.to_string(),
            temperature: 9.0,
            sensor_id: mock_sensor_1().id,
            location_id: None,
            datetime: datetime(),
            temperature_breach_id,
        };
        let update = |temperature_breach_id: Option<String>| UpdateTemperatureLog {
            id: mock_temperature_log_1a().id,
            temperature: 9.0,
            sensor_id: mock_sensor_1().id,
            location_id: None,
            datetime: datetime(),
            temperature_breach_id,
        };

        // Store B's breach is refused the same way as one that doesn't exist, as another
        // store's sensor or location is
        for breach_id in [mock_temperature_breach_2().id, "invalid".to_string()] {
            assert_eq!(
                service.insert_temperature_log(&ctx, insert("new_log", Some(breach_id.clone()))),
                Err(InsertTemperatureLogError::TemperatureBreachDoesNotExist)
            );
            assert_eq!(
                service.update_temperature_log(&ctx, update(Some(breach_id))),
                Err(UpdateTemperatureLogError::TemperatureBreachDoesNotExist)
            );
        }

        // Nothing added or changed
        assert_eq!(all_logs(), logs_before);
        assert_eq!(all_breaches(), breaches_before);

        // The store's own breach, or no breach, are fine
        for temperature_breach_id in [Some(mock_temperature_breach_1().id), None] {
            service
                .insert_temperature_log(
                    &ctx,
                    insert(
                        &format!("new_log_{}", temperature_breach_id.is_some()),
                        temperature_breach_id.clone(),
                    ),
                )
                .unwrap();
            service
                .update_temperature_log(&ctx, update(temperature_breach_id.clone()))
                .unwrap();
            assert_eq!(
                TemperatureLogRowRepository::new(&connection)
                    .find_one_by_id(&mock_temperature_log_1a().id)
                    .unwrap()
                    .unwrap()
                    .temperature_breach_id,
                temperature_breach_id
            );
        }
    }

    #[actix_rt::test]
    async fn temperature_breach_sensor_and_location_belong_to_store() {
        let (_, connection, connection_manager, _) = setup_all(
            "temperature_breach_sensor_and_location_belong_to_store",
            MockDataInserts::all(),
        )
        .await;
        let service_provider = ServiceProvider::new(connection_manager);
        let ctx = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = &service_provider.cold_chain_service;
        let all_breaches = || {
            TemperatureBreachRepository::new(&connection)
                .query_by_filter(TemperatureBreachFilter::new())
                .unwrap()
        };
        let breaches_before = all_breaches();
        let insert =
            |id: &str, sensor_id: String, location_id: Option<String>| InsertTemperatureBreach {
                id: id.to_string(),
                duration_milliseconds: 0,
                r#type: TemperatureBreachType::HotConsecutive,
                sensor_id,
                location_id,
                start_datetime: datetime(),
                end_datetime: None,
                unacknowledged: true,
                threshold_minimum: 0.0,
                threshold_maximum: 8.0,
                threshold_duration_milliseconds: 0,
                comment: None,
            };
        let update = |sensor_id: String, location_id: Option<String>| UpdateTemperatureBreach {
            id: mock_temperature_breach_1().id,
            duration_milliseconds: 0,
            r#type: TemperatureBreachType::HotConsecutive,
            sensor_id,
            location_id,
            start_datetime: datetime(),
            end_datetime: None,
            unacknowledged: true,
            threshold_minimum: 0.0,
            threshold_maximum: 8.0,
            threshold_duration_milliseconds: 0,
            comment: None,
        };

        for (sensor_id, location_id) in not_store_a() {
            let (expected_insert_error, expected_update_error) = if location_id.is_some() {
                (
                    InsertTemperatureBreachError::LocationDoesNotExist,
                    UpdateTemperatureBreachError::LocationDoesNotExist,
                )
            } else {
                (
                    InsertTemperatureBreachError::SensorDoesNotExist,
                    UpdateTemperatureBreachError::SensorDoesNotExist,
                )
            };
            assert_eq!(
                service.insert_temperature_breach(
                    &ctx,
                    insert("new_breach", sensor_id.clone(), location_id.clone())
                ),
                Err(expected_insert_error)
            );
            assert_eq!(
                service.update_temperature_breach(&ctx, update(sensor_id, location_id)),
                Err(expected_update_error)
            );
        }

        // Nothing added or changed
        assert_eq!(all_breaches(), breaches_before);

        // The store's own sensor and location, or no location, are fine
        for location_id in [Some(mock_location_1().id), None] {
            service
                .insert_temperature_breach(
                    &ctx,
                    insert(
                        &format!("new_breach_{}", location_id.is_some()),
                        mock_sensor_1().id,
                        location_id.clone(),
                    ),
                )
                .unwrap();
            service
                .update_temperature_breach(&ctx, update(mock_sensor_1().id, location_id.clone()))
                .unwrap();
            assert_eq!(
                TemperatureBreachRowRepository::new(&connection)
                    .find_one_by_id_any_store(&mock_temperature_breach_1().id)
                    .unwrap()
                    .unwrap()
                    .location_id,
                location_id
            );
        }
    }
}
