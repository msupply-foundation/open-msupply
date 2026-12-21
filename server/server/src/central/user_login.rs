use actix_web::{
    HttpRequest, HttpResponse,
    dev::HttpServiceFactory,
    post,
    web::{self, Data, Json},
};
use serde::Serialize;
use service::{
    apis::central_user_login::UserLoginInput,
    login::{LoginService, MIN_ERR_RESPONSE_TIME_SEC},
    service_provider::ServiceProvider,
    sync_v7::sync_on_central::record_v7_site_for_request_log,
};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UserLoginResponse {
    pub success: bool,
}

pub fn user_on_central() -> impl HttpServiceFactory {
    web::scope("user").service(login)
}

#[post("/login")]
async fn login(
    http_req: HttpRequest,
    input: Json<UserLoginInput>,
    service_provider: Data<ServiceProvider>,
) -> HttpResponse {
    // Only so the request log can name the site; sites built before #3385 send no sync headers
    if let Ok(common) = super::sync_v7::extract_common(&http_req) {
        record_v7_site_for_request_log(&service_provider, &common);
    }
    let UserLoginInput { username, password } = input.into_inner();
    match LoginService::verify_credentials_on_central(
        &service_provider,
        &username,
        &password,
        MIN_ERR_RESPONSE_TIME_SEC,
    )
    .await
    {
        Ok(true) => HttpResponse::Ok().json(UserLoginResponse { success: true }),
        Ok(false) => HttpResponse::Unauthorized().json(UserLoginResponse { success: false }),
        Err(_) => HttpResponse::InternalServerError().finish(),
    }
}
