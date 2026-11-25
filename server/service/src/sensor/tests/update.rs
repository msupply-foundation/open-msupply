#[cfg(test)]
mod query {
    use repository::EqualFilter;
    use repository::mock::{mock_location_in_another_store, mock_sensor_1, mock_store_a};
    use repository::{
        SensorFilter, SensorRepository, SensorRowRepository, TemperatureBreachFilter,
        TemperatureBreachRepository, TemperatureLogFilter, TemperatureLogRepository,
        mock::MockDataInserts, test_db::setup_all,
    };

    use crate::NullableUpdate;
    use crate::{
        sensor::update::{UpdateSensor, UpdateSensorError},
        service_provider::ServiceProvider,
    };

    #[actix_rt::test]
    async fn sensor_service_update_errors() {
        let (_, _, connection_manager, _) =
            setup_all("sensor_service_update_errors", MockDataInserts::all()).await;

        let connection = connection_manager.connection().unwrap();
        let sensor_repository = SensorRepository::new(&connection);
        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.sensor_service;

        let sensors_not_in_store = sensor_repository
            .query_by_filter(
                SensorFilter::new().store_id(EqualFilter::not_equal_to("store_a".to_string())),
            )
            .unwrap();

        // Sensor does not exist
        assert_eq!(
            service.update_sensor(
                &context,
                UpdateSensor {
                    id: "invalid".to_string(),
                    location_id: None,
                    name: None,
                    is_active: None,
                    log_interval: None,
                    battery_level: None
                },
            ),
            Err(UpdateSensorError::SensorDoesNotExist)
        );

        // Sensor for another store
        assert_eq!(
            service.update_sensor(
                &context,
                UpdateSensor {
                    id: sensors_not_in_store[0].sensor_row.id.clone(),
                    location_id: None,
                    name: None,
                    is_active: None,
                    log_interval: None,
                    battery_level: None
                },
            ),
            Err(UpdateSensorError::SensorDoesNotBelongToCurrentStore)
        );
    }

    #[actix_rt::test]
    async fn sensor_service_update_location_not_in_store() {
        let (_, connection, connection_manager, _) = setup_all(
            "sensor_service_update_location_not_in_store",
            MockDataInserts::all(),
        )
        .await;

        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.sensor_service;
        let sensor_id = mock_sensor_1().id;
        let sensor_before = SensorRowRepository::new(&connection)
            .find_one_by_id_any_store(&sensor_id)
            .unwrap();
        let logs = || {
            TemperatureLogRepository::new(&connection)
                .query_by_filter(
                    TemperatureLogFilter::new()
                        .sensor(SensorFilter::new().id(EqualFilter::equal_to(sensor_id.clone()))),
                )
                .unwrap()
        };
        let breaches = || {
            TemperatureBreachRepository::new(&connection)
                .query_by_filter(
                    TemperatureBreachFilter::new()
                        .sensor(SensorFilter::new().id(EqualFilter::equal_to(sensor_id.clone()))),
                )
                .unwrap()
        };
        let logs_before = logs();
        let breaches_before = breaches();
        assert!(!logs_before.is_empty() && !breaches_before.is_empty());

        // Store B's location, and a location that doesn't exist
        for location_id in [mock_location_in_another_store().id, "invalid".to_string()] {
            assert_eq!(
                service.update_sensor(
                    &context,
                    UpdateSensor {
                        id: sensor_id.clone(),
                        location_id: Some(NullableUpdate {
                            value: Some(location_id)
                        }),
                        name: Some("new_name".to_string()),
                        is_active: None,
                        log_interval: None,
                        battery_level: None
                    },
                ),
                Err(UpdateSensorError::LocationDoesNotExist)
            );
        }

        // Nothing moved
        assert_eq!(
            SensorRowRepository::new(&connection)
                .find_one_by_id_any_store(&sensor_id)
                .unwrap(),
            sensor_before
        );
        assert_eq!(logs(), logs_before);
        assert_eq!(breaches(), breaches_before);
    }

    #[actix_rt::test]
    async fn sensor_service_update_success() {
        let (_, _, connection_manager, _) =
            setup_all("sensor_service_update_success", MockDataInserts::all()).await;

        let connection = connection_manager.connection().unwrap();
        let sensor_repository = SensorRepository::new(&connection);
        let service_provider = ServiceProvider::new(connection_manager);
        let context = service_provider
            .context(mock_store_a().id, "".to_string())
            .unwrap();
        let service = service_provider.sensor_service;

        let sensors_in_store = sensor_repository
            .query_by_filter(
                SensorFilter::new().store_id(EqualFilter::equal_to("store_a".to_string())),
            )
            .unwrap();

        // Success with no changes
        let sensor = sensors_in_store[0].clone();

        assert_eq!(
            service.update_sensor(
                &context,
                UpdateSensor {
                    id: sensor.sensor_row.id.clone(),
                    location_id: None,
                    name: None,
                    is_active: None,
                    log_interval: None,
                    battery_level: None
                },
            ),
            Ok(sensor.clone())
        );

        assert_eq!(
            sensor_repository
                .query_by_filter(
                    SensorFilter::new().id(EqualFilter::equal_to(sensor.sensor_row.id.to_string()))
                )
                .unwrap()[0],
            sensor
        );

        // Success with all changes and serial that is not unique accross stores
        let mut sensor = sensors_in_store[1].clone();
        sensor.sensor_row.name = "new_sensor_name".to_string();
        sensor.sensor_row.is_active = !sensor.sensor_row.is_active;
        sensor.sensor_row.location_id = Some("location_1".to_string());

        assert_eq!(
            service.update_sensor(
                &context,
                UpdateSensor {
                    id: sensor.sensor_row.id.clone(),
                    location_id: Some(NullableUpdate {
                        value: Some("location_1".to_string())
                    }),
                    name: Some(sensor.sensor_row.name.clone()),
                    is_active: Some(sensor.sensor_row.is_active),
                    log_interval: None,
                    battery_level: None
                },
            ),
            Ok(sensor.clone())
        );

        assert_eq!(
            sensor_repository
                .query_by_filter(
                    SensorFilter::new().id(EqualFilter::equal_to(sensor.sensor_row.id.to_string()))
                )
                .unwrap()[0],
            sensor
        );

        // Success with unassigning location from sensor
        let mut sensor = sensors_in_store[0].clone();
        sensor.sensor_row.location_id = None;
        assert_eq!(
            service.update_sensor(
                &context,
                UpdateSensor {
                    id: sensor.sensor_row.id.clone(),
                    location_id: Some(NullableUpdate { value: None }),
                    name: None,
                    is_active: None,
                    log_interval: None,
                    battery_level: None
                },
            ),
            Ok(sensor.clone())
        );
    }
}
