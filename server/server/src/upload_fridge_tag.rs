use std::ops::Deref;

use actix_multipart::form::MultipartForm;
use actix_web::{
    HttpRequest, HttpResponse, post,
    web::{self, Data},
};
use anyhow::Context;

use serde::Deserialize;

use service::{
    auth::{AuthDeniedKind, AuthError, Resource},
    auth_data::AuthData,
    sensor::fridge_tag::{ReadSensor, read_sensor},
    service_provider::ServiceProvider,
    settings::Settings,
    static_files::{StaticFileCategory, StaticFileService},
};
use util::format_error;

use crate::{authentication::validate_store_resource_access, static_files::UploadForm};

pub fn config_upload_fridge_tag(cfg: &mut web::ServiceConfig) {
    cfg.service(upload);
}

#[derive(Deserialize)]
#[serde(rename_all = "kebab-case")]
struct UrlParams {
    store_id: String,
}

#[post("/fridge-tag")]
async fn upload(
    MultipartForm(form): MultipartForm<UploadForm>,
    url_params: web::Query<UrlParams>,
    settings: Data<Settings>,
    service_provider: Data<ServiceProvider>,
    auth_data: Data<AuthData>,
    request: HttpRequest,
) -> HttpResponse {
    // The upload writes sensors, logs and breaches, so it needs the sensor mutations'
    // permission in the store it writes into
    match validate_store_resource_access(
        &request,
        &service_provider,
        &auth_data,
        Resource::MutateSensor,
        &url_params.store_id,
    ) {
        Ok(_) => {}
        // A refusal is the caller's: 401 when not signed in, 403 without the permission
        Err(AuthError::Denied(AuthDeniedKind::NotAuthenticated(_))) => {
            return HttpResponse::Unauthorized().body("You need to be logged in");
        }
        Err(AuthError::Denied(_)) => {
            return HttpResponse::Forbidden()
                .body("You don't have permission to import fridge tag data in this store");
        }
        Err(AuthError::InternalError(error)) => {
            log::error!("{error}");
            return HttpResponse::InternalServerError()
                .body("Error uploading or integrading fridge tag data");
        }
    };

    match upload_fridge_tag(form, url_params.into_inner(), &settings, &service_provider) {
        Ok(result) => HttpResponse::Ok().json(result),
        Err(error) => {
            log::error!("{}", format_error(&error.deref()));
            HttpResponse::InternalServerError()
                .body("Error uploading or integrading fridge tag data")
        }
    }
}

fn upload_fridge_tag(
    UploadForm { file }: UploadForm,
    url_params: UrlParams,
    settings: &Settings,
    service_provider: &ServiceProvider,
) -> anyhow::Result<ReadSensor> {
    let ctx = service_provider
        .basic_context()
        .context("Cannot get connection")?;

    let file_service = StaticFileService::new(&settings.server.base_dir)?;

    let static_file =
        file_service.move_temp_file(&file[0], &StaticFileCategory::Temporary, None)?;

    ctx.connection
        .transaction_sync(|con| {
            read_sensor(con, &url_params.store_id, static_file.to_path_buf())
                .context("Error while integrating sensor data")
        })
        .map_err(|error| error.to_inner_error())
}

#[cfg(test)]
mod test {
    use super::*;
    use actix_web::{
        App,
        body::to_bytes,
        http::{StatusCode, header::CONTENT_TYPE},
        test::{self, TestRequest},
    };
    use repository::{
        EqualFilter, PermissionType, SensorFilter, SensorRepository, UserPermissionRow,
        UserPermissionRowRepository,
        database_settings::DatabaseSettings,
        mock::{
            MockDataInserts, mock_store_a, mock_store_b, mock_user_account_a, mock_user_account_b,
        },
        test_db::setup_all,
    };
    use service::session_store::SessionStore;
    use std::sync::{Arc, RwLock};

    fn upload_request(store_id: &str, cookie: Option<&str>) -> TestRequest {
        let boundary = "test-boundary";
        let payload = format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"files\"; filename=\"fridge_tag.txt\"\r\nContent-Type: text/plain\r\n\r\n\r\n--{boundary}--\r\n"
        );
        let request = TestRequest::post()
            .uri(&format!("/fridge-tag?store-id={store_id}"))
            .insert_header((
                CONTENT_TYPE,
                format!("multipart/form-data; boundary={boundary}"),
            ))
            .set_payload(payload);
        match cookie {
            Some(cookie) => request.insert_header(("Cookie", cookie.to_string())),
            None => request,
        }
    }

    #[actix_rt::test]
    async fn fridge_tag_upload_needs_sensor_permission_in_the_store() {
        let (_, connection, connection_manager, _) = setup_all(
            "fridge_tag_upload_needs_sensor_permission_in_the_store",
            MockDataInserts::none().names().stores().user_accounts(),
        )
        .await;

        // User A may change sensors in store A only, user B may only use store A
        let permissions = [
            (mock_user_account_a().id, PermissionType::StoreAccess),
            (mock_user_account_a().id, PermissionType::SensorMutate),
            (mock_user_account_b().id, PermissionType::StoreAccess),
        ];
        for (index, (user_id, permission)) in permissions.into_iter().enumerate() {
            UserPermissionRowRepository::new(&connection)
                .upsert_one(&UserPermissionRow {
                    id: format!("fridge_tag_permission_{index}"),
                    user_id,
                    store_id: Some(mock_store_a().id),
                    permission,
                    context_id: None,
                })
                .unwrap();
        }

        let base_dir = tempfile::tempdir().unwrap();
        let mut settings = service::settings::test_settings(
            DatabaseSettings {
                username: String::new(),
                password: String::new(),
                port: 0,
                host: String::new(),
                database_name: "test".to_string(),
                database_path: None,
                connection_pool_max_connections: None,
                connection_pool_min_idle: None,
                connection_pool_timeout_seconds: None,
                init_sql: None,
            },
            None,
        );
        settings.server.base_dir = base_dir.path().to_str().unwrap().to_string();

        let auth_data = AuthData {
            session_store: Arc::new(RwLock::new(SessionStore::new())),
            cookie_suffix: "test".to_string(),
            no_ssl: true,
            debug_no_access_control: false,
        };
        let (user_a_cookie, user_b_cookie) = {
            let mut sessions = auth_data.session_store.write().unwrap();
            (
                format!(
                    "session_test={}",
                    sessions.create(&mock_user_account_a().id)
                ),
                format!(
                    "session_test={}",
                    sessions.create(&mock_user_account_b().id)
                ),
            )
        };

        let app = test::init_service(
            App::new()
                .app_data(Data::new(ServiceProvider::new(connection_manager)))
                .app_data(Data::new(settings))
                .app_data(Data::new(auth_data))
                .configure(config_upload_fridge_tag),
        )
        .await;
        let call = async |request: TestRequest| {
            let response = test::call_service(&app, request.to_request()).await;
            let status = response.status();
            let body = to_bytes(response.into_body()).await.unwrap();
            (status, String::from_utf8(body.to_vec()).unwrap())
        };
        let store_sensors = |store_id: String| {
            SensorRepository::new(&connection)
                .query_by_filter(SensorFilter::new().store_id(EqualFilter::equal_to(store_id)))
                .unwrap()
        };
        let not_logged_in = (
            StatusCode::UNAUTHORIZED,
            "You need to be logged in".to_string(),
        );
        let no_permission = (
            StatusCode::FORBIDDEN,
            "You don't have permission to import fridge tag data in this store".to_string(),
        );

        // Not signed in
        assert_eq!(
            call(upload_request(&mock_store_a().id, None)).await,
            not_logged_in
        );
        // Signed in, but can't change sensors in store A
        assert_eq!(
            call(upload_request(&mock_store_a().id, Some(&user_b_cookie))).await,
            no_permission
        );
        // Can change sensors in store A, but not in store B
        assert_eq!(
            call(upload_request(&mock_store_b().id, Some(&user_a_cookie))).await,
            no_permission
        );
        assert!(store_sensors(mock_store_a().id).is_empty());
        assert!(store_sensors(mock_store_b().id).is_empty());

        // Into store A, user A gets past the permission check
        let (_, body) = call(upload_request(&mock_store_a().id, Some(&user_a_cookie))).await;
        assert_ne!(body, not_logged_in.1);
        assert_ne!(body, no_permission.1);
        assert!(store_sensors(mock_store_b().id).is_empty());
    }
}
