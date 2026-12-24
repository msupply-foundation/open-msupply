//! Every REST route, called without signing in. The GraphQL API's operations have their own
//! test, `server/graphql/tests/sign_in_required.rs`.
//!
//! [`ROUTES`] gives each route one of four classes, and [`routes_answer_without_signing_in_only_when_listed`]
//! calls each one through the server's own route configuration ([`crate::config_rest_routes`]
//! and the front end's) with no session:
//!
//! - `SignInRequired`: refused with `401`.
//! - `SiteCredentials(refusal)`: a central server route that authenticates the calling site, not
//!   a user. Called with a well-formed request and wrong credentials, it must not succeed (an
//!   error status, or an error in the body: the sync APIs answer `200` with `Err` or `error`),
//!   and its answer must contain `refusal`, so the route got as far as checking the
//!   credentials. v6 routes ask legacy central, a mock here that refuses every site; v7 routes
//!   and tus send a token central never gave out.
//! - `SignIn`: a route that signs a user in. Called with a user name and password that don't
//!   match a user, it must refuse them with `401`.
//! - `Public(reason)`: answers without signing in, with the reason. Called only to check the
//!   route exists.
//!
//! An address no route serves gets `418` from the test's default service, so every row is
//! checked to be a real route: the first three classes by their answer, `Public` ones by not
//! getting `418` or `405`. [`every_route_is_listed`] counts the route definitions in each source
//! file, so a new route that isn't in the table fails the test too.
use std::{
    collections::BTreeMap,
    path::Path,
    sync::{Arc, Mutex, RwLock},
};

use actix_web::{
    App, HttpResponse,
    http::{
        Method, StatusCode,
        header::{AUTHORIZATION, CONTENT_TYPE},
    },
    test::{self, TestRequest},
    web::{self, Data},
};
use httpmock::MockServer;
use repository::{KeyType, KeyValueStoreRepository, mock::MockDataInserts, test_db::setup_all};
use service::{
    auth_data::AuthData,
    plugin::validation::ValidatedPluginBucket,
    service_provider::ServiceProvider,
    session_store::SessionStore,
    sync::{test_util_set_is_central_server, test_util_set_is_initialised},
    sync_v7::api::{APP_NAME_HEADER, APP_VERSION_HEADER, HARDWARE_ID_HEADER},
};

use crate::{
    config_rest_routes, serve_frontend::config_serve_frontend, upload::get_default_directory,
};

#[derive(Debug, Clone, Copy)]
enum Class {
    SignInRequired,
    /// With the text the credential refusal contains
    SiteCredentials(&'static str),
    SignIn,
    Public(&'static str),
}
use Class::*;

#[derive(Debug, Clone, Copy)]
enum Body {
    None,
    Json(&'static str),
    /// A multipart form with one file, in the field named
    File(&'static str),
    /// JSON, with the v7 sync API's site headers and a token central never gave out
    V7(&'static str),
    /// A tus upload request, with the v7 site headers and these headers
    Tus(&'static [(&'static str, &'static str)]),
    /// The pre-tus v6 upload: a multipart form with a file and this JSON
    V6Upload(&'static str),
}

struct Route {
    /// The file under `server/server/src` that defines the route
    source: &'static str,
    method: Method,
    uri: &'static str,
    body: Body,
    class: Class,
}

const fn route(
    source: &'static str,
    method: Method,
    uri: &'static str,
    body: Body,
    class: Class,
) -> Route {
    Route {
        source,
        method,
        uri,
        body,
        class,
    }
}

/// A v6 sync request body: these fields, and legacy credentials for the site
macro_rules! v6 {
    () => {
        concat!(r#"{"syncV5Settings":"#, v6!(@credentials), "}")
    };
    ($fields:literal) => {
        concat!("{", $fields, r#","syncV5Settings":"#, v6!(@credentials), "}")
    };
    (@credentials) => {
        r#"{"serverUrl":"http://placeholder","username":"placeholder","passwordSha256":"wrong","siteUuid":"placeholder","appVersion":"0.0.0","appName":"placeholder","syncVersion":"6"}"#
    };
}

/// What the mock legacy central answers every site with
const LEGACY_REFUSAL: &str = "the test's legacy central refuses these credentials";
/// A v7 token central never gave out
const V7_REFUSAL: &str = "TokenNotFound";
const TUS_REFUSAL: &str = "unauthorized";

const APP: &str = "the front end itself, which shows the login screen";

/// Every route, one line per route definition, grouped by source file. A body the route
/// expects is sent with it, so the route gets as far as its sign-in check.
#[rustfmt::skip]
const ROUTES: &[Route] = &[
    route("static_files.rs", Method::GET, "/files?id=placeholder", Body::None, SignInRequired),
    route("static_files.rs", Method::GET, "/sync_files/asset/placeholder/placeholder", Body::None, SignInRequired),
    route("static_files.rs", Method::DELETE, "/sync_files/asset/placeholder/placeholder", Body::None, SignInRequired),
    route("static_files.rs", Method::POST, "/sync_files/asset/placeholder", Body::File("files"), SignInRequired),
    route("static_files.rs", Method::POST, "/tender_documents/placeholder/placeholder/INTERNAL", Body::File("files"), SignInRequired),
    route("tender_files/quote_template.rs", Method::GET, "/tender_quote_template/placeholder/generic/placeholder", Body::None, SignInRequired),
    route("tender_files/quote_template.rs", Method::GET, "/tender_quote_template/placeholder/placeholder", Body::None, SignInRequired),
    route("tender_files/quote_upload.rs", Method::POST, "/tender_returned_quote_template/placeholder/placeholder", Body::File("file"), SignInRequired),
    route("cold_chain/mod.rs", Method::POST, "/coldchain/v1/login", Body::Json(r#"{"username":"placeholder","password":"wrong"}"#), SignIn),
    route("cold_chain/mod.rs", Method::PUT, "/coldchain/v1/sensor", Body::Json("[]"), SignInRequired),
    route("cold_chain/mod.rs", Method::PUT, "/coldchain/v1/temperature-log", Body::Json("[]"), SignInRequired),
    route("cold_chain/mod.rs", Method::PUT, "/coldchain/v1/temperature-breach", Body::Json("[]"), SignInRequired),
    route("upload_fridge_tag.rs", Method::POST, "/fridge-tag?store-id=placeholder", Body::File("files"), SignInRequired),
    route("serve_frontend_plugins.rs", Method::GET, "/frontend_plugins/placeholder/placeholder.js", Body::None,
        Public("a plugin bundle: front-end code, the same on every site that installs the plugin, with no site data. Its row id is built from the plugin's code, runtime and version, so it can be guessed")),
    route("central/sync.rs", Method::POST, "/central/sync/pull", Body::Json(v6!(r#""cursor":0,"batchSize":1,"isInitialised":true"#)), SiteCredentials(LEGACY_REFUSAL)),
    route("central/sync.rs", Method::POST, "/central/sync/patient-pull", Body::Json(v6!(r#""cursor":0,"batchSize":1,"fetchPatientId":"placeholder""#)), SiteCredentials(LEGACY_REFUSAL)),
    route("central/sync.rs", Method::POST, "/central/sync/push", Body::Json(v6!(r#""batch":{"end_cursor":0,"total_records":0,"records":[],"is_last_batch":true}"#)), SiteCredentials(LEGACY_REFUSAL)),
    route("central/sync.rs", Method::POST, "/central/sync/site_status", Body::Json(v6!()), SiteCredentials(LEGACY_REFUSAL)),
    route("central/sync.rs", Method::POST, "/central/sync/download_file", Body::Json(v6!(r#""tableName":"asset","recordId":"placeholder","id":"placeholder""#)), SiteCredentials(LEGACY_REFUSAL)),
    route("central/sync.rs", Method::PUT, "/central/sync/upload_file", Body::V6Upload(concat!(r#"{"file_id":"placeholder","sync_v5_settings":"#, v6!(@credentials), "}")), SiteCredentials(LEGACY_REFUSAL)),
    route("central/tus.rs", Method::OPTIONS, "/central/sync/files", Body::None,
        Public("tus protocol discovery: which upload features central supports, asked before an upload")),
    route("central/tus.rs", Method::POST, "/central/sync/files", Body::Tus(&[("upload-length", "1")]), SiteCredentials(TUS_REFUSAL)),
    route("central/tus.rs", Method::HEAD, "/central/sync/files/placeholder", Body::Tus(&[]), SiteCredentials(TUS_REFUSAL)),
    route("central/tus.rs", Method::PATCH, "/central/sync/files/placeholder", Body::Tus(&[("content-type", "application/offset+octet-stream"), ("upload-offset", "0")]), SiteCredentials(TUS_REFUSAL)),
    route("central/sync_v7.rs", Method::POST, "/central/sync_v7/get_token", Body::Json(r#"{"version":{"major":0,"minor":0,"patch":0,"pre_release":null},"appName":"placeholder","name":"placeholder","passwordSha256":"wrong","hardwareId":"placeholder"}"#), SiteCredentials("InvalidSiteNameOrPassword")),
    route("central/sync_v7.rs", Method::POST, "/central/sync_v7/site_status", Body::V7("{}"), SiteCredentials(V7_REFUSAL)),
    route("central/sync_v7.rs", Method::POST, "/central/sync_v7/pull", Body::V7(r#"{"cursor":0,"batchSize":1,"isInitialising":false}"#), SiteCredentials(V7_REFUSAL)),
    route("central/sync_v7.rs", Method::POST, "/central/sync_v7/push", Body::V7(r#"{"siteId":2,"lastCursorInBatch":0,"remaining":0,"maxCursor":0,"records":[]}"#), SiteCredentials(V7_REFUSAL)),
    route("central/sync_v7.rs", Method::POST, "/central/sync_v7/patient_data_for_site", Body::V7(r#"{"patientId":"placeholder","storeId":"placeholder","nameStoreJoinId":"placeholder"}"#), SiteCredentials(V7_REFUSAL)),
    route("central/sync_v7.rs", Method::POST, "/central/sync_v7/download_file", Body::V7(r#"{"id":"placeholder","tableName":"asset","recordId":"placeholder"}"#), SiteCredentials(V7_REFUSAL)),
    route("central/sync_v7.rs", Method::POST, "/central/sync_v7/patient_search", Body::V7("{}"), SiteCredentials(V7_REFUSAL)),
    route("central/name_store_join.rs", Method::POST, "/central/name-store-join", Body::Json(v6!(r#""id":"placeholder","nameId":"placeholder","storeId":"placeholder""#)), SiteCredentials(LEGACY_REFUSAL)),
    route("central/user_login.rs", Method::POST, "/central/user/login", Body::None,
        Public("a remote site checks a user's password with central, as the remote signs them in")),
    route("support/mod.rs", Method::GET, "/support/database", Body::None, SignInRequired),
    route("support/mod.rs", Method::POST, "/support/vacuum", Body::None, SignInRequired),
    route("support/mod.rs", Method::GET, "/support/log/placeholder", Body::None, SignInRequired),
    route("print/mod.rs", Method::POST, "/print/label-qr", Body::Json(r#"{"code":"placeholder"}"#), SignInRequired),
    route("print/mod.rs", Method::GET, "/print/label-qr?data=placeholder", Body::None, SignInRequired),
    route("print/mod.rs", Method::POST, "/print/label-prescription", Body::Json("[]"), SignInRequired),
    route("print/mod.rs", Method::GET, "/print/label-prescription?data=placeholder", Body::None, SignInRequired),
    route("print/mod.rs", Method::POST, "/print/label-test", Body::None, SignInRequired),
    route("custom_translations.rs", Method::GET, "/custom-translations", Body::None,
        Public("the login screen is shown in the server's custom translations")),
    route("upload.rs", Method::POST, "/upload", Body::File("files"), SignInRequired),
    route("serve_frontend.rs", Method::GET, "/placeholder.js", Body::None, Public(APP)),
    route("serve_frontend.rs", Method::GET, "/placeholder", Body::None, Public(APP)),
    route("serve_frontend.rs", Method::GET, "/old-ui/placeholder.js", Body::None, Public(APP)),
    route("serve_frontend.rs", Method::GET, "/old-ui", Body::None, Public(APP)),
];

/// What a route definition looks like in the source: an actix route macro, or a route or
/// resource registered by path
const DEFINITIONS: &[&str] = &[
    "#[get(",
    "#[post(",
    "#[put(",
    "#[delete(",
    "#[patch(",
    "#[head(",
    "#[options(",
    "#[route(",
    ".route(",
    "web::resource(",
];

/// Test modules, which define routes of their own for their test apps
const TEST_FILES: &[&str] = &["sign_in_required_routes.rs", "cross_store_routes.rs"];

/// The source before the file's inline test module: the first `#[cfg(test)]` followed by
/// `mod <name> {`. A test module declared in another file (`#[cfg(test)] mod <name>;`, as in
/// `lib.rs`) doesn't end the scan, so routes after it are still counted.
fn before_test_module(source: &str) -> &str {
    let mut searched = 0;
    while let Some(found) = source[searched..].find("#[cfg(test)]") {
        let start = searched + found;
        let rest = source[start + "#[cfg(test)]".len()..].trim_start();
        let is_inline_module = rest
            .strip_prefix("mod ")
            .and_then(|rest| {
                rest.find(['{', ';'])
                    .map(|end| rest[end..].starts_with('{'))
            })
            .unwrap_or(false);
        if is_inline_module {
            return &source[..start];
        }
        searched = start + "#[cfg(test)]".len();
    }
    source
}

/// The route definitions in each file under `dir`, before its inline test module
fn count_definitions(dir: &Path, root: &Path, counts: &mut BTreeMap<String, usize>) {
    for entry in std::fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            count_definitions(&path, root, counts);
            continue;
        }
        let name = path
            .strip_prefix(root)
            .unwrap()
            .to_string_lossy()
            .replace('\\', "/");
        if path.extension().is_none_or(|extension| extension != "rs")
            || TEST_FILES.contains(&name.as_str())
        {
            continue;
        }
        let source = std::fs::read_to_string(&path).unwrap();
        let source = before_test_module(&source);
        let count: usize = DEFINITIONS
            .iter()
            .map(|definition| source.matches(definition).count())
            .sum();
        if count > 0 {
            counts.insert(name, count);
        }
    }
}

#[test]
fn every_route_is_listed() {
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let mut in_source = BTreeMap::new();
    count_definitions(&src, &src, &mut in_source);

    let mut in_table: BTreeMap<String, usize> = BTreeMap::new();
    for route in ROUTES {
        *in_table.entry(route.source.to_string()).or_default() += 1;
    }
    assert_eq!(
        in_source, in_table,
        "Route definitions in each source file (left) and routes in ROUTES (right) differ. \
         Add the new route to ROUTES, with whether it needs a session"
    );
}

fn request(route: &Route) -> TestRequest {
    let request = TestRequest::default()
        .method(route.method.clone())
        .uri(route.uri);
    match route.body {
        Body::None => request,
        Body::Json(json) => request
            .insert_header((CONTENT_TYPE, "application/json"))
            .set_payload(json),
        Body::V7(json) => v7_headers(request)
            .insert_header((CONTENT_TYPE, "application/json"))
            .set_payload(json),
        Body::Tus(headers) => headers.iter().fold(
            v7_headers(request).insert_header(("tus-resumable", "1.0.0")),
            |request, header| request.insert_header(*header),
        ),
        Body::V6Upload(json) => {
            let boundary = "test-boundary";
            request
                .insert_header((
                    CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                ))
                .set_payload(format!(
                    "--{boundary}\r\nContent-Disposition: form-data; name=\"file_part\"; filename=\"placeholder.txt\"\r\nContent-Type: text/plain\r\n\r\nfile\r\n\
                     --{boundary}\r\nContent-Disposition: form-data; name=\"json_part\"\r\nContent-Type: application/json\r\n\r\n{json}\r\n--{boundary}--\r\n"
                ))
        }
        Body::File(field) => {
            let boundary = "test-boundary";
            request
                .insert_header((
                    CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                ))
                .set_payload(format!(
                    "--{boundary}\r\nContent-Disposition: form-data; name=\"{field}\"; filename=\"placeholder.txt\"\r\nContent-Type: text/plain\r\n\r\nfile\r\n--{boundary}--\r\n"
                ))
        }
    }
}

/// The headers a v7 site sends, with a token central never gave out
fn v7_headers(request: TestRequest) -> TestRequest {
    request
        .insert_header((AUTHORIZATION, "Bearer not-a-token"))
        .insert_header((HARDWARE_ID_HEADER, "placeholder"))
        .insert_header((APP_VERSION_HEADER, "0.0.0"))
        .insert_header((APP_NAME_HEADER, "placeholder"))
}

/// Whether the body is a sync API's error, which those APIs send with a `200`: `Err` for v7,
/// `error` for v6
fn is_sync_error(body: &[u8]) -> bool {
    serde_json::from_slice::<serde_json::Value>(body)
        .is_ok_and(|json| json.get("Err").is_some() || json.get("error").is_some())
}

#[actix_rt::test]
async fn routes_answer_without_signing_in_only_when_listed() {
    let (_, connection, connection_manager, _) =
        setup_all("sign_in_required_routes", MockDataInserts::none()).await;
    // An initialised central server, so central's routes get as far as their own checks
    test_util_set_is_central_server(true);
    test_util_set_is_initialised(true);
    // Legacy central, which the v6 routes ask to check a site's credentials, refuses them all
    let legacy = MockServer::start();
    legacy.mock(|when, then| {
        when.any_request();
        then.status(401).body(LEGACY_REFUSAL);
    });
    let key_values = KeyValueStoreRepository::new(&connection);
    key_values
        .set_i32(KeyType::SettingsSyncSiteId, Some(1))
        .unwrap();
    // The rest of a synced site's sync settings, so the sign-in routes know their central
    key_values
        .set_string(KeyType::SettingsSyncUrl, Some(legacy.base_url()))
        .unwrap();
    key_values
        .set_string(KeyType::SettingsSyncUsername, Some("central".to_string()))
        .unwrap();
    key_values
        .set_string(KeyType::SettingsSyncPasswordSha256, Some(String::new()))
        .unwrap();
    key_values
        .set_i64(KeyType::SettingsSyncIntervalSeconds, Some(0))
        .unwrap();

    let base_dir = tempfile::tempdir().unwrap();
    let mut settings = service::settings::test_settings(
        repository::database_settings::DatabaseSettings {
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
        cookie_suffix: "8000".to_string(),
        no_ssl: true,
        debug_no_access_control: false,
    };
    let service_provider = Data::new(ServiceProvider::new(connection_manager));
    let settings_data = Data::new(settings.clone());
    let auth_data = Data::new(auth_data);
    let plugin_bucket = Data::new(Mutex::new(
        ValidatedPluginBucket::new(&settings.server.base_dir).unwrap(),
    ));
    // `with_front_end` adds the front end's routes, which catch every other `GET`
    let app = |with_front_end: bool| {
        App::new()
            .app_data(service_provider.clone())
            .app_data(settings_data.clone())
            .app_data(auth_data.clone())
            .app_data(plugin_bucket.clone())
            .app_data(get_default_directory(&settings))
            .configure(config_rest_routes)
            .configure(move |cfg| {
                if with_front_end {
                    config_serve_frontend(cfg)
                }
            })
            .default_service(web::to(|| async {
                HttpResponse::new(StatusCode::IM_A_TEAPOT)
            }))
    };
    let server = test::init_service(app(true)).await;
    let rest_only = test::init_service(app(false)).await;

    let mut failures = Vec::new();
    for route in ROUTES {
        let name = format!("{} {}", route.method, route.uri);
        // Answers without signing in by design: check only that the route exists. Outside the
        // front end's own file, without the front end's routes, so its catch-all can't answer
        if let Public(reason) = route.class {
            assert!(!reason.is_empty(), "{name}");
            let response = if route.source == "serve_frontend.rs" {
                test::call_service(&server, request(route).to_request()).await
            } else {
                test::call_service(&rest_only, request(route).to_request()).await
            };
            let status = response.status();
            if status == StatusCode::IM_A_TEAPOT || status == StatusCode::METHOD_NOT_ALLOWED {
                failures.push(format!("    {name}: {status}, no such route"));
            }
            continue;
        }
        let response = test::call_service(&server, request(route).to_request()).await;
        let status = response.status();
        let body = test::read_body(response).await;
        match route.class {
            SignInRequired if status != StatusCode::UNAUTHORIZED => failures.push(format!(
                "    {name}: {status}, expected 401 without a session"
            )),
            SignIn if status != StatusCode::UNAUTHORIZED => failures.push(format!(
                "    {name}: {status}, expected 401 for a wrong password"
            )),
            SiteCredentials(refusal) => {
                let text = String::from_utf8_lossy(&body);
                if status.is_success() && !is_sync_error(&body) {
                    failures.push(format!(
                        "    {name}: {status} with wrong site credentials: {text}"
                    ))
                } else if !text.contains(refusal) {
                    failures.push(format!(
                        "    {name}: {status} {text}, expected a refusal containing {refusal:?}"
                    ))
                }
            }
            _ => {}
        }
    }
    assert!(
        failures.is_empty(),
        "Routes answered without signing in, or don't exist:\n{}",
        failures.join("\n")
    );
}
