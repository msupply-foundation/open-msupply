use actix_web::{
    HttpRequest, HttpResponse, Result,
    http::header,
    web::{self},
};
use log::error;
use mime_guess::mime;
use serde::Serialize;
use service::{
    SingleRecordError,
    auth::{AuthDeniedKind, AuthError, Resource, ResourceAccessRequest, validate_auth},
    auth_data::AuthData,
    cold_chain::insert_temperature_breach::InsertTemperatureBreachError,
    service_provider::{ServiceContext, ServiceProvider},
    user_account::UserAccountService,
};

use crate::middleware::initialised_only;

mod login;
mod sensor;
mod temperature_breach;
mod temperature_log;
use login::post_login;
use sensor::put_sensors;
use temperature_breach::put_breaches;
use temperature_log::put_logs;

const URL_PATH: &str = "/coldchain/v1";
const COOKIE_NAME: &str = "coldchain";

pub fn config_cold_chain(cfg: &mut web::ServiceConfig) {
    cfg.service(
        web::scope(URL_PATH)
            // Not live until the site's first sync has integrated: it commits in batches (#845),
            // so the data is partial until then, and anything written before it finishes is never
            // pushed (initialisation moves the push cursor past it).
            .wrap(initialised_only(
                "Site is still initialising, try again later.",
            ))
            .route("/login", web::post().to(post_login))
            .route("/sensor", web::put().to(put_sensors))
            .route("/temperature-log", web::put().to(put_logs))
            .route("/temperature-breach", web::put().to(put_breaches)),
    );
}

fn validate_request(
    request: HttpRequest,
    service_provider: &ServiceProvider,
    auth_data: &AuthData,
) -> Result<(String, String), AuthError> {
    let service_context = service_provider
        .basic_context()
        .map_err(|err| AuthError::Denied(AuthDeniedKind::NotAuthenticated(err.to_string())))?;
    let token = request
        .cookie(COOKIE_NAME)
        .map(|cookie| cookie.value().to_string());

    validate_access(service_provider, &service_context, auth_data, token)
}

/// Why a temperature log or breach sent to the cold chain API wasn't saved.
#[derive(Debug)]
enum UpsertError {
    /// What was sent can't be saved: it refers to a sensor, location or breach this store
    /// doesn't have (another store's is refused the same way as one that doesn't exist),
    /// names another store's record, or holds a value that can't be read. The caller's to
    /// fix, so a 400.
    Refused(String),
    /// Anything else (a database error) is the server's, so a 500.
    Failed(String),
}

/// A refusal of what was sent (a record it names that isn't there), or a failure, from a
/// getter.
fn get_error(what: &str, error: SingleRecordError) -> UpsertError {
    let message = format!("Unable to get {what} {error:?}");
    match error {
        SingleRecordError::NotFound(_) => UpsertError::Refused(message),
        SingleRecordError::DatabaseError(_) => UpsertError::Failed(message),
    }
}

fn insert_breach_error(error: InsertTemperatureBreachError) -> UpsertError {
    use InsertTemperatureBreachError::*;
    let message = format!("Unable to insert temperature breach {error:?}");
    match error {
        TemperatureBreachAlreadyExists | SensorDoesNotExist | LocationDoesNotExist => {
            UpsertError::Refused(message)
        }
        CreatedRecordNotFound | DatabaseError(_) => UpsertError::Failed(message),
    }
}

/// The answer to a batch of upserts: the first refusal or failure, logged, or the results.
fn upsert_response<T: Serialize>(results: Vec<Result<T, UpsertError>>) -> HttpResponse {
    let mut saved = Vec::with_capacity(results.len());
    for result in results {
        match result {
            Ok(record) => saved.push(Ok::<T, String>(record)),
            Err(UpsertError::Refused(message)) => {
                error!("Refused to save cold chain data {message:#?}");
                return HttpResponse::BadRequest().body(format!("{message:#?}"));
            }
            Err(UpsertError::Failed(message)) => {
                error!("Error saving cold chain data {message:#?}");
                return HttpResponse::InternalServerError().body(format!("{message:#?}"));
            }
        }
    }

    HttpResponse::Ok()
        .append_header(header::ContentType(mime::APPLICATION_JSON))
        .json(&saved)
}

/// Validates current user is authenticated and authorized
pub fn validate_access(
    service_provider: &ServiceProvider,
    service_context: &ServiceContext,
    auth_data: &AuthData,
    token: Option<String>,
) -> Result<(String, String), AuthError> {
    let user_service = UserAccountService::new(&service_context.connection);
    let validated_user = validate_auth(auth_data, &token)?;
    let store_id = match user_service.find_user_active_on_this_site(&validated_user.user_id)? {
        Some(user) => {
            let store_id = match user.default_store() {
                Some(store) => store.store_row.id.clone(),
                None => return Err(AuthError::Denied(AuthDeniedKind::NotAuthenticated(
                    "No default store found for user, or default store is not active on current site".to_string(),
                ))),
            };
            store_id
        }
        None => {
            return Err(AuthError::InternalError(
                "User not found in database".to_string(),
            ));
        }
    };

    let access_request = ResourceAccessRequest {
        resource: Resource::ColdChainApi,
        store_id: Some(store_id.clone()),
        require_central_standalone: false,
    };

    let validated_user = service_provider.validation_service.validate(
        service_context,
        auth_data,
        &token,
        &None,
        &access_request,
    )?;
    Ok((validated_user.user_id, store_id))
}

#[cfg(test)]
mod tests {
    use actix_web::{App, http::StatusCode, test, web::Data};
    use repository::{mock::MockDataInserts, test_db::setup_all};
    use service::{
        auth_data::AuthData, service_provider::ServiceProvider, sync::test_util_set_is_initialised,
    };
    use std::sync::{Arc, RwLock};

    use super::config_cold_chain;

    // The site's first sync integrates in batches (#845), so the cold chain API isn't live until
    // it has finished: no login, and no writes that initialisation would never push.
    #[actix_web::test]
    async fn cold_chain_api_waits_for_initialisation() {
        let (_, _, connection_manager, _) = setup_all(
            "cold_chain_api_waits_for_initialisation",
            MockDataInserts::none(),
        )
        .await;
        let app = test::init_service(
            App::new()
                .app_data(Data::new(ServiceProvider::new(connection_manager)))
                .app_data(Data::new(AuthData {
                    session_store: Arc::new(RwLock::new(Default::default())),
                    cookie_suffix: "8000".to_string(),
                    no_ssl: true,
                    debug_no_access_control: false,
                }))
                .configure(config_cold_chain),
        )
        .await;
        let login = || {
            test::TestRequest::post()
                .uri("/coldchain/v1/login")
                .set_json(serde_json::json!({ "username": "user", "password": "pass" }))
                .to_request()
        };
        let put_sensors = || {
            test::TestRequest::put()
                .uri("/coldchain/v1/sensor")
                .set_json(serde_json::json!([]))
                .to_request()
        };

        // No sync log yet, so not initialised.
        test_util_set_is_initialised(false);
        for request in [login(), put_sensors()] {
            assert_eq!(
                test::call_service(&app, request).await.status(),
                StatusCode::SERVICE_UNAVAILABLE
            );
        }

        // Live once initialised: without a session the route itself refuses.
        test_util_set_is_initialised(true);
        assert_eq!(
            test::call_service(&app, put_sensors()).await.status(),
            StatusCode::UNAUTHORIZED
        );
    }

    // A standalone central has no sync settings: there's no central above it to ask about a
    // password, so the sign-in checks it here. Wrong credentials are refused with a 401 and
    // right ones sign in; neither makes the request panic (#3478).
    #[actix_web::test]
    async fn login_without_sync_settings() {
        use repository::{
            KeyType, KeyValueStoreRepository, PermissionType, UserAccountRowRepository,
            UserPermissionRow, UserPermissionRowRepository,
            mock::{mock_store_a, mock_user_account_a},
        };
        use service::{sync::CentralServerConfig, user_account::UserAccountService};

        let (_, connection, connection_manager, _) = setup_all(
            "cold_chain_login_without_sync_settings",
            MockDataInserts::all(),
        )
        .await;
        test_util_set_is_initialised(true);
        CentralServerConfig::set_standalone_central();
        let key_values = KeyValueStoreRepository::new(&connection);
        key_values
            .set_bool(KeyType::IsStandaloneCentral, Some(true))
            .unwrap();
        key_values
            .set_i32(KeyType::SettingsSyncSiteId, Some(mock_store_a().site_id))
            .unwrap();
        for permission in [PermissionType::StoreAccess, PermissionType::ColdChainApi] {
            UserPermissionRowRepository::new(&connection)
                .upsert_one(&UserPermissionRow {
                    id: format!("cold_chain_{permission:?}"),
                    user_id: mock_user_account_a().id,
                    store_id: Some(mock_store_a().id),
                    permission,
                    context_id: None,
                })
                .unwrap();
        }
        UserAccountRowRepository::new(&connection)
            .upsert_one(&repository::UserAccountRow {
                hashed_password: UserAccountService::hash_password("right password").unwrap(),
                ..mock_user_account_a()
            })
            .unwrap();
        let service_provider = ServiceProvider::new(connection_manager);
        assert!(
            service_provider
                .settings
                .sync_settings(&service_provider.basic_context().unwrap())
                .unwrap()
                .is_none()
        );

        let app = test::init_service(
            App::new()
                .app_data(Data::new(service_provider))
                .app_data(Data::new(AuthData {
                    session_store: Arc::new(RwLock::new(Default::default())),
                    cookie_suffix: "8000".to_string(),
                    no_ssl: true,
                    debug_no_access_control: false,
                }))
                .configure(config_cold_chain),
        )
        .await;
        let login = |password: &str| {
            test::TestRequest::post()
                .uri("/coldchain/v1/login")
                .set_json(serde_json::json!({
                    "username": mock_user_account_a().username,
                    "password": password,
                }))
                .to_request()
        };

        let response = test::call_service(&app, login("wrong password")).await;
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);

        let response = test::call_service(&app, login("right password")).await;
        assert_eq!(response.status(), StatusCode::OK);
        let token = response
            .response()
            .cookies()
            .find(|cookie| cookie.name() == "coldchain")
            .expect("signing in sets the cold chain cookie")
            .value()
            .to_string();
        // The session works for the rest of the API
        let put_sensors = test::TestRequest::put()
            .uri("/coldchain/v1/sensor")
            .insert_header(("Cookie", format!("coldchain={token}")))
            .set_json(serde_json::json!([]))
            .to_request();
        assert_eq!(
            test::call_service(&app, put_sensors).await.status(),
            StatusCode::OK
        );
    }

    // A log or breach naming another store's sensor or breach is refused as the caller's
    // mistake (400), not a server failure (500)
    #[actix_web::test]
    async fn another_stores_records_are_a_bad_request() {
        use repository::{
            KeyType, KeyValueStoreRepository, PermissionType, UserPermissionRow,
            UserPermissionRowRepository,
            mock::{
                mock_sensor_1, mock_sensor_in_another_store, mock_store_a,
                mock_temperature_breach_2, mock_user_account_a,
            },
        };
        use serde_json::json;

        let (_, connection, connection_manager, _) =
            setup_all("cold_chain_another_stores_records", MockDataInserts::all()).await;
        test_util_set_is_initialised(true);
        // User A signs in to store A, their default store, on store A's site
        KeyValueStoreRepository::new(&connection)
            .set_i32(KeyType::SettingsSyncSiteId, Some(mock_store_a().site_id))
            .unwrap();
        for permission in [PermissionType::StoreAccess, PermissionType::ColdChainApi] {
            UserPermissionRowRepository::new(&connection)
                .upsert_one(&UserPermissionRow {
                    id: format!("cold_chain_{permission:?}"),
                    user_id: mock_user_account_a().id,
                    store_id: Some(mock_store_a().id),
                    permission,
                    context_id: None,
                })
                .unwrap();
        }
        let auth_data = AuthData {
            session_store: Arc::new(RwLock::new(Default::default())),
            cookie_suffix: "8000".to_string(),
            no_ssl: true,
            debug_no_access_control: false,
        };
        let token = auth_data
            .session_store
            .write()
            .unwrap()
            .create(&mock_user_account_a().id);
        let app = test::init_service(
            App::new()
                .app_data(Data::new(ServiceProvider::new(connection_manager)))
                .app_data(Data::new(auth_data))
                .configure(config_cold_chain),
        )
        .await;
        let put = |path: &str, body: serde_json::Value| {
            test::TestRequest::put()
                .uri(&format!("/coldchain/v1/{path}"))
                .insert_header(("Cookie", format!("coldchain={token}")))
                .set_json(body)
                .to_request()
        };
        let log = |id: &str, sensor_id: String, breach_id: Option<String>| {
            json!([{
                "id": id,
                "temperature": 5.0,
                "timestamp": 1_700_000_000,
                "sensorId": sensor_id,
                "temperatureBreachId": breach_id,
            }])
        };
        let breach = |id: &str, sensor_id: String| {
            json!([{
                "id": id,
                "sensorId": sensor_id,
                "startTimestamp": 1_700_000_000,
                "endTimestamp": 1_700_000_600,
                "thresholdDuration": 0,
                "thresholdMaximumTemperature": 8.0,
                "thresholdMinimumTemperature": 2.0,
                "type": "HOT_CONSECUTIVE",
            }])
        };

        for (path, body) in [
            // Another store's sensor, for a log and for a breach
            (
                "temperature-log",
                log("new_log", mock_sensor_in_another_store().id, None),
            ),
            (
                "temperature-breach",
                breach("new_breach", mock_sensor_in_another_store().id),
            ),
            // Another store's breach, for a log
            (
                "temperature-log",
                log(
                    "new_log",
                    mock_sensor_1().id,
                    Some(mock_temperature_breach_2().id),
                ),
            ),
            // A sensor that doesn't exist
            (
                "temperature-log",
                log("new_log", "invalid".to_string(), None),
            ),
        ] {
            let response = test::call_service(&app, put(path, body.clone())).await;
            assert_eq!(response.status(), StatusCode::BAD_REQUEST, "{path} {body}");
        }

        // The store's own sensor is fine
        for (path, body) in [
            ("temperature-log", log("new_log", mock_sensor_1().id, None)),
            (
                "temperature-breach",
                breach("new_breach", mock_sensor_1().id),
            ),
        ] {
            let response = test::call_service(&app, put(path, body.clone())).await;
            assert_eq!(response.status(), StatusCode::OK, "{path} {body}");
        }
    }
}
