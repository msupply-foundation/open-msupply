use actix_web::{
    HttpRequest, HttpResponse,
    web::{self, Data},
};
use repository::RepositoryError;
use serde::Deserialize;
use service::{
    auth_data::AuthData,
    print::label::{
        AssetLabelData, PrescriptionLabelData, host_status, print_asset_label,
        print_prescription_label,
    },
    service_provider::ServiceProvider,
    settings::LabelPrinterSettingNode,
};

use crate::authentication::validate_cookie_auth;

pub async fn print_label_asset(
    request: HttpRequest,
    service_provider: Data<ServiceProvider>,
    auth_data: Data<AuthData>,
    data: web::Json<AssetLabelData>,
) -> HttpResponse {
    let auth_result = validate_cookie_auth(request.clone(), &auth_data);
    match auth_result {
        Ok(_) => (),
        Err(error) => {
            let formatted_error = format!("{error:#?}");
            return HttpResponse::Unauthorized().body(formatted_error);
        }
    }

    let settings = match get_printer_settings(service_provider) {
        Ok(settings) => settings,
        Err(error) => {
            return HttpResponse::InternalServerError()
                .body(format!("Error getting printer settings: {error}"));
        }
    };
    match print_asset_label(settings, data.into_inner()) {
        Ok(_) => HttpResponse::Ok().body("Asset label printed"),
        Err(err) => HttpResponse::InternalServerError().body(err.to_string()),
    }
}

#[derive(Deserialize)]
pub struct QueryParams {
    data: String,
}

pub async fn get_label_asset(
    request: HttpRequest,
    service_provider: Data<ServiceProvider>,
    auth_data: Data<AuthData>,
    query: web::Query<QueryParams>,
) -> HttpResponse {
    let auth_result = validate_cookie_auth(request.clone(), &auth_data);
    match auth_result {
        Ok(_) => (),
        Err(error) => {
            let formatted_error = format!("{error:#?}");
            return HttpResponse::Unauthorized().body(formatted_error);
        }
    }

    let data: AssetLabelData = match serde_json::from_str(query.into_inner().data.as_str()) {
        Ok(parsed_data) => parsed_data,
        Err(err) => {
            return HttpResponse::BadRequest()
                .body(format!("Failed to parse data header as JSON: {err}"));
        }
    };
    // A USB printer needs no network settings, so print without the configured
    // label size rather than fail when there are none.
    let settings = get_printer_settings(service_provider).ok();
    let zpl = service::print::label::get_asset_label(data, settings.as_ref());
    let response = serde_json::json!({ "zpl":zpl });

    HttpResponse::Ok().body(serde_json::to_string_pretty(&response).unwrap())
}

pub async fn print_label_prescription(
    request: HttpRequest,
    service_provider: Data<ServiceProvider>,
    auth_data: Data<AuthData>,
    data: web::Json<Vec<PrescriptionLabelData>>,
) -> HttpResponse {
    let auth_result = validate_cookie_auth(request.clone(), &auth_data);
    match auth_result {
        Ok(_) => (),
        Err(error) => {
            log::error!("Authentication error printing prescription: {error:?}");
            let formatted_error = format!("{error:#?}");
            return HttpResponse::Unauthorized().body(formatted_error);
        }
    }

    let settings = match get_printer_settings(service_provider) {
        Ok(settings) => settings,
        Err(error) => {
            log::error!("Error getting printer settings: {error}");
            return HttpResponse::InternalServerError()
                .body(format!("Error getting printer settings: {error}"));
        }
    };

    match print_prescription_label(settings, data.into_inner()) {
        Ok(_) => {
            log::info!("Label printed successfully");
            HttpResponse::Ok().body("Label printed")
        }
        Err(err) => {
            log::error!("Error printing label: {err}");
            HttpResponse::InternalServerError().body(err.to_string())
        }
    }
}

pub async fn get_label_prescription(
    request: HttpRequest,
    _service_provider: Data<ServiceProvider>,
    auth_data: Data<AuthData>,
    query: web::Query<QueryParams>,
) -> HttpResponse {
    let auth_result = validate_cookie_auth(request.clone(), &auth_data);
    match auth_result {
        Ok(_) => (),
        Err(error) => {
            let formatted_error = format!("{error:#?}");
            return HttpResponse::Unauthorized().body(formatted_error);
        }
    }

    let data: Vec<PrescriptionLabelData> =
        match serde_json::from_str(query.into_inner().data.as_str()) {
            Ok(parsed_data) => parsed_data,
            Err(err) => {
                return HttpResponse::BadRequest()
                    .body(format!("Failed to parse data header as JSON: {err}"));
            }
        };
    let zpl = service::print::label::get_prescription_label(data);
    let response = serde_json::json!({ "zpl": zpl });

    HttpResponse::Ok().body(serde_json::to_string_pretty(&response).unwrap())
}

pub async fn test_printer(
    request: HttpRequest,
    service_provider: Data<ServiceProvider>,
    auth_data: Data<AuthData>,
) -> HttpResponse {
    // Sends to the configured printer's address, like the other print routes
    if let Err(error) = validate_cookie_auth(request, &auth_data) {
        let formatted_error = format!("{error:#?}");
        return HttpResponse::Unauthorized().body(formatted_error);
    }

    let settings = match get_printer_settings(service_provider) {
        Ok(settings) => settings,
        Err(error) => {
            return HttpResponse::InternalServerError()
                .body(format!("Error getting printer settings: {error}"));
        }
    };

    match host_status(settings) {
        Ok(status) => HttpResponse::Ok().body(
            serde_json::to_string(&HostResponse::parse(&status))
                .unwrap_or("Failed to parse response".to_string()),
        ),
        Err(error) => HttpResponse::InternalServerError()
            .body(format!("Error getting printer status: {error}")),
    }
}

fn get_printer_settings(
    service_provider: Data<ServiceProvider>,
) -> Result<LabelPrinterSettingNode, RepositoryError> {
    let service_context = service_provider.basic_context()?;

    match service_provider
        .label_printer_settings_service
        .label_printer_settings(&service_context)?
    {
        Some(setting) => Ok(setting),
        None => Err(RepositoryError::DBError {
            msg: "No label printer settings found".to_string(),
            extra: "".to_string(),
        }),
    }
}

/**
 * String 1 <STX>aaa,b,c,dddd,eee,f,g,h,iii,j,k,l<ETX><CR><LF>
 * aaa = communication (interface) settings
 * b = paper out flag (1 = paper out)
 * c = pause flag (1 = pause active)
 * dddd = label length (value in number of dots)
 * eee = number of formats in receive buffer buffer
 * f = full flag (1 = receive buffer full)
 * g = communications diagnostic mode flag (1 = diagnostic mode active)
 * h = partial format flag (1 = partial format in progress)
 * iii = unused (always 000)
 * j = corrupt RAM flag (1 = configuration data lost)
 * k = temperature range (1 = under temperature)
 * l = temperature range (1 = over temperature)
 *
 * String 2 <STX>mmm,n,o,p,q,r,s,t,uuuuuuuu,v,www<ETX><CR><LF>
 * mmm =
 * n = function settings
 * o = unused
 * p = head up flag (1 = head in up position)
 * q = ribbon out flag (1 = ribbon out)
 * r = print mode
 * s = print mode width
 * r = thermal transfer mode flag (1 = Thermal Transfer Mode selected)
 * t = label waiting flag (1 = label waiting in Peel-off Mode)
 * uuuuuuuu = labels remaining in batch
 * v = format while printing flag (always 1)
 * www = number of graphic images stored in memory
 *
 * String 3 <STX>xxxx,y<ETX><CR><LF>
 * xxxx = password
 * y = static RAM installed flag (1 = static RAM installed)
 *
 * e.g.
 * 030,0,0,0290,000,0,0,0,000,0,0,0
 * 001,0,0,0,1,2,4,0,00000000,1,000
 * 1234,0
 */
#[derive(serde::Serialize)]
struct HostResponse {
    is_valid: bool,
    label_length: i32,
    over_temperature: bool,
    paper_out: bool,
    pause: bool,
    under_temperature: bool,
}

impl HostResponse {
    fn parse(data: &str) -> HostResponse {
        let invalid_response = HostResponse {
            is_valid: false,
            paper_out: false,
            pause: false,
            over_temperature: false,
            under_temperature: false,
            label_length: 0,
        };
        let lines: Vec<&str> = data.split('\n').collect();
        if lines.len() < 3 {
            return invalid_response;
        }
        let line1_parts: Vec<&str> = lines[0].split(',').collect();
        // not testing for ends with \x03 to allow for line split of \r\n on windows
        if line1_parts.len() != 12 || !line1_parts[0].starts_with('\x02') {
            return invalid_response;
        }

        HostResponse {
            paper_out: line1_parts[1] == "1",
            pause: line1_parts[2] == "1",
            over_temperature: line1_parts[10] == "1",
            under_temperature: line1_parts[11] == "1",
            label_length: line1_parts[3].parse().unwrap_or(0),
            is_valid: true,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use actix_web::{App, http::StatusCode, test as actix_test};
    use repository::{mock::MockDataInserts, test_db::setup_all};
    use std::sync::{Arc, RwLock};

    #[actix_rt::test]
    async fn printer_test_needs_a_signed_in_user() {
        let (_, _, connection_manager, _) = setup_all(
            "printer_test_needs_a_signed_in_user",
            MockDataInserts::none(),
        )
        .await;
        let app = actix_test::init_service(
            App::new()
                .app_data(Data::new(ServiceProvider::new(connection_manager)))
                .app_data(Data::new(AuthData {
                    session_store: Arc::new(RwLock::new(Default::default())),
                    cookie_suffix: "test".to_string(),
                    no_ssl: true,
                    debug_no_access_control: false,
                }))
                .configure(super::super::config_print),
        )
        .await;

        let response = actix_test::call_service(
            &app,
            actix_test::TestRequest::post()
                .uri("/print/label-test")
                .to_request(),
        )
        .await;
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    }

    #[test]
    fn test_host_response_parse() {
        // Test valid response
        let valid_response = r#"030,0,0,0290,000,0,0,0,000,0,0,0
001,0,0,0,1,2,4,0,00000000,1,000
1234,0"#;
        let parsed_valid_response = HostResponse::parse(valid_response);
        assert!(parsed_valid_response.is_valid);
        assert!(!parsed_valid_response.paper_out);
        assert!(!parsed_valid_response.pause);
        assert!(!parsed_valid_response.over_temperature);
        assert!(!parsed_valid_response.under_temperature);
        assert_eq!(parsed_valid_response.label_length, 290);

        // Test invalid response with incorrect number of lines
        let invalid_response1 = "030,0,0,0290,000,0,0,0,000,0,0,0\n";
        let parsed_invalid_response1 = HostResponse::parse(invalid_response1);
        assert!(!parsed_invalid_response1.is_valid);

        // Test invalid response with incorrect line format
        let invalid_response2 = "030,0,0,0290,000,0,0,0,000,0,0,0\n";
        let parsed_invalid_response2 = HostResponse::parse(invalid_response2);
        assert!(!parsed_invalid_response2.is_valid);
    }
}
