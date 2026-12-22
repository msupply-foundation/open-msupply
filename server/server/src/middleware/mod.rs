use std::fmt::Write;

use actix_web::{
    App, Error, HttpMessage, HttpRequest,
    body::MessageBody,
    dev::{ServiceFactory, ServiceRequest, ServiceResponse, Url},
    http::{Uri, header::REFERER},
    middleware::{Next, from_fn},
};
use log::Level;
use service::{
    request_log::{self, RequestCaller, RequestLogFields},
    settings::Settings,
};

use crate::cors::{cors_policy_for, websocket_origin_check_for};

mod central_server_only;
pub mod content_length_limit;
mod initialised_only;
mod security_headers;

pub use security_headers::app_policy_for_document;

pub fn compress() -> actix_web::middleware::Compress {
    actix_web::middleware::Compress::default()
}

/// Request log for everything except `/graphql`, which `GraphQLRequestLogger` logs with its own
/// duration (malformed `/graphql` requests and the playground's `GET` get no line from either).
/// `%D` is milliseconds from when the request reaches this middleware until the last byte of the
/// response is handed to the network, so it includes the client's download time: a large sync
/// pull to a site on a slow link looks slow here even when the server was quick. Not comparable
/// with the GraphQL duration, which is server work only. For `/graphql/ws` it is how long the
/// WebSocket stayed open, not a response time.
///
/// `SENT` is the bytes of response body handed to the network, after compression, followed by how
/// it was compressed (`gzip`, `br`, or `-` for not at all): what the client had to download in
/// `DURATION`, so a slow line that sent a lot points at the connection rather than the server. It
/// is a different measure from the GraphQL line's `JSON`, the response before compression.
/// `SITE` (a sync site's id) and `USER` (a user id) say who made the request, when something in
/// its handling identified them (see [`request_log`]). A v7 sync request refused after its token
/// was found still names its site.
pub fn logger() -> actix_web::middleware::Logger {
    actix_web::middleware::Logger::new(
        r#""%{request}xi" FROM: "%{referer}xi" STATUS: %s DURATION: %Dms SENT: %bB %{Content-Encoding}o%{CALLER}xo"#,
    )
    .custom_request_replace("request", request_line)
    .custom_request_replace("referer", referer)
    .custom_response_replace("CALLER", |res| caller(res.request()))
    .log_level(Level::Info)
    .log_target("request_log")
    .exclude("/graphql")
}

/// What `%r` logs, with a `/files` download's id hidden.
fn request_line(request: &ServiceRequest) -> String {
    let target = match request.query_string() {
        "" => request.path().to_string(),
        query => format!("{}?{query}", request.path()),
    };
    format!(
        "{} {} {:?}",
        request.method(),
        without_file_id(&target),
        request.version()
    )
}

/// What `%{Referer}i` logs, with a `/files` download's id hidden: a page opened from a
/// download sends its address as the referer of the requests it makes.
fn referer(request: &ServiceRequest) -> String {
    match request.headers().get(REFERER).map(|value| value.to_str()) {
        Some(Ok(referer)) => without_file_id(referer),
        Some(Err(_)) => "<not text>".to_string(),
        None => "-".to_string(),
    }
}

/// The id is all a download needs besides the session, so the log keeps only that there
/// was one.
fn without_file_id(url: &str) -> String {
    let Some((path, _)) = url.split_once('?') else {
        return url.to_string();
    };
    // Decoded as routing decodes it, so `/%66iles` counts too. One that can't be read is hidden.
    let is_download = match path.parse::<Uri>() {
        Ok(uri) => Url::new(uri)
            .path()
            .trim_end_matches('/')
            .ends_with("/files"),
        Err(_) => true,
    };
    match is_download {
        true => format!("{path}?id=<redacted>"),
        false => url.to_string(),
    }
}

/// ` SITE: 12 USER: abc`, or the part of it that is known, for the end of a request log line
fn caller(req: &HttpRequest) -> String {
    let Some(fields) = req.extensions().get::<RequestLogFields>().cloned() else {
        return String::new();
    };
    let RequestCaller { site_id, user_id } = fields.caller();
    let mut caller = String::new();
    if let Some(site_id) = site_id {
        let _ = write!(caller, " SITE: {site_id}");
    }
    if let Some(user_id) = user_id {
        let _ = write!(caller, " USER: {user_id}");
    }
    caller
}

/// Runs the request inside its own [`request_log`] scope, so whatever identifies the caller while
/// handling it can name them on its log line
pub(crate) async fn request_log_scope(
    req: ServiceRequest,
    next: Next<impl MessageBody>,
) -> Result<ServiceResponse<impl MessageBody>, Error> {
    let fields = RequestLogFields::default();
    req.extensions_mut().insert(fields.clone());
    request_log::scope(fields, next.call(req)).await
}

/// The main server's middleware, innermost first. The CORS tests (`cors.rs`) build their app with
/// this too, so they check the chain the server really runs.
pub(crate) fn wrap_main_server<T, B>(
    app: App<T>,
    settings: &Settings,
    is_develop: bool,
    is_https: bool,
) -> App<
    impl ServiceFactory<
        ServiceRequest,
        Config = (),
        Response = ServiceResponse<impl MessageBody + use<T, B>>,
        Error = Error,
        InitError = (),
    > + use<T, B>,
>
where
    T: ServiceFactory<
            ServiceRequest,
            Config = (),
            Response = ServiceResponse<B>,
            Error = Error,
            InitError = (),
        > + 'static,
    T::Service: 'static,
    B: MessageBody + 'static,
{
    app
        // Inside the logger, so a refused upgrade shows in the request log
        .wrap(websocket_origin_check_for(settings, is_develop))
        .wrap(from_fn(request_log_scope))
        // Inside the logger, so `SENT` counts the compressed bytes that go over the network
        .wrap(compress())
        .wrap(logger())
        // Outside the WebSocket check, so a refused upgrade's 403 gets the headers too
        .wrap(security_headers(is_https))
        .wrap(cors_policy_for(settings, is_develop))
}

pub(crate) fn central_server_only() -> central_server_only::CentralServerOnly {
    central_server_only::CentralServerOnly::default()
}

/// 503 with `message` until this site's first sync has integrated (see [`initialised_only::InitialisedOnly`]).
pub(crate) fn initialised_only(message: &'static str) -> initialised_only::InitialisedOnly {
    initialised_only::InitialisedOnly { message }
}

pub fn security_headers(is_https: bool) -> security_headers::SecurityHeaders {
    security_headers::SecurityHeaders::new(is_https)
}

pub fn limit_content_length() -> content_length_limit::ContentLengthLimit {
    content_length_limit::ContentLengthLimit::default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use actix_web::{
        HttpResponse,
        http::header::ACCEPT_ENCODING,
        test::{self, TestRequest, call_service, init_service, read_body},
        web,
    };
    use repository::database_settings::DatabaseSettings;
    use service::settings::test_settings;
    use std::sync::Mutex;

    /// The request log's lines, as the server would write them
    struct RequestLog(Mutex<Vec<String>>);
    static REQUEST_LOG: RequestLog = RequestLog(Mutex::new(Vec::new()));
    impl log::Log for RequestLog {
        fn enabled(&self, metadata: &log::Metadata) -> bool {
            metadata.target() == "request_log"
        }
        fn log(&self, record: &log::Record) {
            if self.enabled(record.metadata()) {
                self.0.lock().unwrap().push(record.args().to_string());
            }
        }
        fn flush(&self) {}
    }

    /// Installs the capture once per process, as tests share one under `cargo test`
    fn capture_request_log() {
        static INSTALL: std::sync::Once = std::sync::Once::new();
        INSTALL.call_once(|| {
            log::set_logger(&REQUEST_LOG).expect("no other logger is installed");
            log::set_max_level(log::LevelFilter::Info);
        });
    }

    /// Through the logger itself, so its format's labels must name the replacements: a typo
    /// would log `-` in their place.
    #[actix_rt::test]
    async fn the_request_log_hides_a_download_id() {
        capture_request_log();
        let app = init_service(
            App::new()
                .wrap(logger())
                .route("/files", web::get().to(HttpResponse::Ok)),
        )
        .await;

        let request = TestRequest::get()
            .uri("/files?id=secret-id")
            .insert_header((REFERER, "https://central:8000/files?id=secret-id"))
            .to_request();
        // The line is written once the body has been sent
        read_body(call_service(&app, request).await).await;

        // Only this test's line: other tests' requests may be logged at the same time
        let lines: Vec<String> = REQUEST_LOG.0.lock().unwrap().clone();
        let ours: Vec<&str> = lines
            .iter()
            .filter(|line| line.contains("central:8000"))
            // The duration differs run to run, so only its shape is checked
            .map(|line| match line.split_once(" DURATION: ") {
                Some((before, rest)) if rest.contains("ms SENT: ") => before,
                _ => line.as_str(),
            })
            .collect();
        assert_eq!(
            ours,
            [
                r#""GET /files?id=<redacted> HTTP/1.1" FROM: "https://central:8000/files?id=<redacted>" STATUS: 200"#
            ]
        );
    }

    /// However the path is written, if routing could take it to `/files`
    #[test]
    fn a_download_id_is_hidden_however_the_path_is_written() {
        for uri in [
            "/files/?id=x",
            "/%66iles?id=x",
            "/fil%65s/?id=x",
            "//files?id=x",
        ] {
            let request = TestRequest::get().uri(uri).to_srv_request();
            let line = request_line(&request);
            assert!(line.ends_with("?id=<redacted> HTTP/1.1"), "{uri}: {line}");
        }
        for referer in [
            "https://central:8000/files/?id=x",
            "https://central:8000/%66iles?id=x",
            "not a url?id=x",
        ] {
            let request = TestRequest::get()
                .uri("/")
                .insert_header((REFERER, referer))
                .to_srv_request();
            assert!(
                super::referer(&request).ends_with("?id=<redacted>"),
                "{referer}"
            );
        }
    }

    #[test]
    fn a_download_is_logged_without_its_file_id() {
        let request = TestRequest::get()
            .uri("/files?id=01a234ef-5678")
            .insert_header((REFERER, "https://central:8000/files?id=01a234ef-5678"))
            .to_srv_request();

        assert_eq!(request_line(&request), "GET /files?id=<redacted> HTTP/1.1");
        assert_eq!(
            referer(&request),
            "https://central:8000/files?id=<redacted>"
        );
    }

    #[test]
    fn other_requests_are_logged_as_they_came() {
        let request = TestRequest::get()
            .uri("/sync_files/asset/a1/f1?x=1")
            .insert_header((REFERER, "https://central:8000/reports?id=r1"))
            .to_srv_request();
        assert_eq!(
            request_line(&request),
            "GET /sync_files/asset/a1/f1?x=1 HTTP/1.1"
        );
        assert_eq!(referer(&request), "https://central:8000/reports?id=r1");

        let request = TestRequest::post().uri("/upload").to_srv_request();
        assert_eq!(request_line(&request), "POST /upload HTTP/1.1");
        assert_eq!(referer(&request), "-");
    }

    /// The request log's line for `path`
    fn logged_line(path: &str) -> String {
        let prefix = format!("\"POST {path} ");
        let lines = REQUEST_LOG.0.lock().unwrap();
        let matching: Vec<_> = lines.iter().filter(|l| l.starts_with(&prefix)).collect();
        assert_eq!(matching.len(), 1, "one line for {path} in {lines:?}");
        matching[0].clone()
    }

    /// #3385: each request log line ends with the bytes sent and how they were compressed and,
    /// when known, the sync site and user that made the request, so a slow request can be traced
    /// back to them
    #[actix_rt::test]
    async fn request_log_line_names_the_caller_and_bytes_sent() {
        capture_request_log();

        let settings = test_settings(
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
        let app = test::init_service(
            wrap_main_server(App::new(), &settings, false, false)
                .route(
                    "/site",
                    web::post().to(|| async {
                        request_log::record_site(7);
                        HttpResponse::Ok().body("hello")
                    }),
                )
                .route(
                    "/user",
                    web::post().to(|| async {
                        // As the v7 sync endpoints check a site, on a blocking thread
                        request_log::spawn_blocking(|| request_log::record_user("user_a"))
                            .await
                            .unwrap();
                        HttpResponse::Ok().body("hi")
                    }),
                )
                .route(
                    "/anonymous",
                    web::post().to(|| async { HttpResponse::Ok().body("hello!") }),
                )
                .route(
                    "/compressed",
                    web::post().to(|| async { HttpResponse::Ok().body("a".repeat(10_000)) }),
                ),
        )
        .await;

        for path in ["/site", "/user", "/anonymous"] {
            // Reading the body to the end is what writes the line
            test::call_and_read_body(&app, test::TestRequest::post().uri(path).to_request()).await;
        }
        let compressed = test::call_and_read_body(
            &app,
            test::TestRequest::post()
                .uri("/compressed")
                .insert_header((ACCEPT_ENCODING, "gzip"))
                .to_request(),
        )
        .await;

        assert!(logged_line("/site").ends_with(" SENT: 5B - SITE: 7"));
        assert!(logged_line("/user").ends_with(" SENT: 2B - USER: user_a"));
        assert!(logged_line("/anonymous").ends_with(" SENT: 6B -"));
        // The bytes that went over the network, not the 10,000 before compression
        assert!(compressed.len() < 10_000);
        let line = logged_line("/compressed");
        assert!(
            line.ends_with(&format!(" SENT: {}B gzip", compressed.len())),
            "{line}"
        );
    }
}
