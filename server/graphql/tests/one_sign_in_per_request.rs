//! One `authToken` per request (#2839), through the server's own `/graphql` routes.
//!
//! The counting itself (aliases, fragments, `operationName`, the WebSocket's `execute_stream`)
//! is tested in `graphql/one_sign_in.rs`. These check the routes: POST, batched POST, GET and
//! the WebSocket, and that a refused request starts no sign-in.
use std::{
    sync::{Arc, Mutex, RwLock},
    time::{Duration, Instant},
};

use actix_web::{
    App, HttpServer,
    body::to_bytes,
    dev::{Service, ServiceResponse},
    http::{StatusCode, header::SET_COOKIE},
    test::{TestRequest, init_service},
    web::Data,
};
use graphql::{
    GraphSchemaData, GraphqlSchema, NO_SIGN_IN_OVER_WEBSOCKET, ONE_SIGN_IN_PER_REQUEST,
    OperationalStatus, QUERY_TOO_LARGE, attach_discovery_graphql_schema, attach_graphql_schema,
};
use graphql_core::loader::{LoaderRegistry, get_loaders};
use repository::{
    KeyType, KeyValueStoreRepository, UserAccountRowRepository,
    mock::{MockDataInserts, mock_store_a, mock_user_account_a},
    test_db::setup_all,
};
use serde_json::{Value, json};
use service::{
    auth_data::AuthData,
    login::MIN_ERR_RESPONSE_TIME_SEC,
    plugin::validation::ValidatedPluginBucket,
    service_provider::ServiceProvider,
    session_store::SessionStore,
    sync::{CentralServerConfig, test_util_set_is_central_server, test_util_set_is_initialised},
};

const PASSWORD: &str = "the right password";

/// A failed sign-in is padded to this, so a refusal well under it checked no password
const PADDING: Duration = Duration::from_secs(MIN_ERR_RESPONSE_TIME_SEC);

const SIGN_IN_FIELDS: &str = r#"
    __typename
    ... on AuthTokenError { error { description } }
"#;

/// A standalone central server, where sign-in is checked locally, with `username_a` able to
/// sign in with [`PASSWORD`]. Returns the schema and the session store.
async fn setup(name: &str) -> (Data<GraphqlSchema>, Arc<RwLock<SessionStore>>) {
    let (_, connection, connection_manager, database_settings) =
        setup_all(name, MockDataInserts::all()).await;
    let key_value_store = KeyValueStoreRepository::new(&connection);
    key_value_store
        .set_bool(KeyType::IsStandaloneCentral, Some(true))
        .unwrap();
    key_value_store
        .set_i32(KeyType::SettingsSyncSiteId, Some(mock_store_a().site_id))
        .unwrap();
    test_util_set_is_central_server(true);
    CentralServerConfig::set_standalone_central();
    test_util_set_is_initialised(true);

    let mut user = mock_user_account_a();
    // Lowest cost, so signing in is quick in a debug build
    user.hashed_password = bcrypt::hash(PASSWORD, 4).unwrap();
    UserAccountRowRepository::new(&connection)
        .upsert_one(&user)
        .unwrap();

    let mut settings = service::settings::test_settings(database_settings, None);
    settings.server.base_dir = std::env::temp_dir()
        .join(format!("oms_{name}"))
        .to_string_lossy()
        .to_string();
    let service_provider = Data::new(ServiceProvider::new(connection_manager.clone()));
    let loaders = get_loaders(&connection_manager, service_provider.clone()).await;
    let session_store = Arc::new(RwLock::new(SessionStore::new()));
    let auth = Data::new(AuthData {
        session_store: session_store.clone(),
        cookie_suffix: "test".to_string(),
        no_ssl: true,
        debug_no_access_control: false,
    });
    let schema = Data::new(GraphqlSchema::new(
        GraphSchemaData {
            connection_manager: Data::new(connection_manager.clone()),
            loader_registry: Data::new(LoaderRegistry { loaders }),
            service_provider,
            auth,
            settings: Data::new(settings.clone()),
            validated_plugins: Data::new(Mutex::new(
                ValidatedPluginBucket::new(&settings.server.base_dir).unwrap(),
            )),
            subscription_broadcast: tokio::sync::broadcast::channel(1).0,
        },
        OperationalStatus::Operational,
    ));
    (schema, session_store)
}

struct Answer {
    status: StatusCode,
    sets_cookie: bool,
    body: Vec<u8>,
    took: Duration,
}

impl Answer {
    fn json(&self) -> Value {
        serde_json::from_slice(&self.body).unwrap_or_else(|_| {
            panic!("not JSON: {}", String::from_utf8_lossy(&self.body));
        })
    }

    fn assert_refused(&self) {
        let response = self.json();
        assert_eq!(self.status, StatusCode::OK, "{response}");
        assert_eq!(response["data"], Value::Null, "{response}");
        assert_eq!(
            response["errors"],
            json!([{ "message": ONE_SIGN_IN_PER_REQUEST }]),
            "{response}"
        );
        self.assert_no_sign_in();
    }

    fn assert_no_sign_in(&self) {
        assert!(!self.sets_cookie, "a session cookie was set");
        assert!(
            self.took < PADDING,
            "took {:?}, as long as a failed sign-in",
            self.took
        );
    }
}

async fn send<S, R>(app: &S, request: R) -> Answer
where
    S: Service<R, Response = ServiceResponse, Error = actix_web::Error>,
{
    let start = Instant::now();
    let response = actix_web::test::call_service(app, request).await;
    let took = start.elapsed();
    let status = response.status();
    let sets_cookie = response.headers().contains_key(SET_COOKIE);
    let body = to_bytes(response.into_body()).await.unwrap().to_vec();
    Answer {
        status,
        sets_cookie,
        body,
        took,
    }
}

fn post(body: Value) -> TestRequest {
    TestRequest::post().uri("/graphql").set_json(body)
}

/// Every session the store holds, removed
fn sessions(session_store: &RwLock<SessionStore>) -> usize {
    session_store.write().unwrap().revoke_all_except(|_| false)
}

#[actix_rt::test]
async fn two_sign_ins_in_one_request_are_refused() {
    let (schema, session_store) = setup("one_sign_in_refused").await;
    let app = init_service(App::new().configure(attach_graphql_schema(schema))).await;

    // The report's request, with the right password, so either sign-in would succeed
    let aliases = send(
        &app,
        post(json!({
            "operationName": "AliasLoginExample",
            "query": format!(
                "query AliasLoginExample($username: String!, $first: String!, $second: String!) {{
                    firstAttempt: authToken(username: $username, password: $first) {{ {SIGN_IN_FIELDS} }}
                    secondAttempt: authToken(username: $username, password: $second) {{ {SIGN_IN_FIELDS} }}
                }}"
            ),
            "variables": { "username": "username_a", "first": PASSWORD, "second": PASSWORD },
        })).to_request(),
    )
    .await;
    aliases.assert_refused();

    let fragment_twice = send(
        &app,
        post(json!({
            "query": format!(
                "query {{ ...SignIn ...SignIn }}
                fragment SignIn on Queries {{
                    authToken(username: \"username_a\", password: \"{PASSWORD}\") {{ {SIGN_IN_FIELDS} }}
                }}"
            ),
        })).to_request(),
    )
    .await;
    fragment_twice.assert_refused();

    let inline_fragment = send(
        &app,
        post(json!({
            "query": format!(
                "query {{
                    a: authToken(username: \"username_a\", password: \"wrong\") {{ {SIGN_IN_FIELDS} }}
                    ... on Queries {{
                        b: authToken(username: \"username_a\", password: \"{PASSWORD}\") {{ {SIGN_IN_FIELDS} }}
                    }}
                }}"
            ),
        })).to_request(),
    )
    .await;
    inline_fragment.assert_refused();

    assert_eq!(sessions(&session_store), 0, "a refused request signed in");
}

#[actix_rt::test]
async fn batched_requests_are_refused() {
    let (schema, session_store) = setup("one_sign_in_batched").await;
    let app = init_service(App::new().configure(attach_graphql_schema(schema))).await;

    // Two requests of one sign-in each, as a JSON array. The actix extractor refuses batches.
    let sign_in = json!({
        "query": format!(
            "query {{ authToken(username: \"username_a\", password: \"{PASSWORD}\") {{ {SIGN_IN_FIELDS} }} }}"
        ),
    });
    let batch = send(&app, post(json!([sign_in.clone(), sign_in])).to_request()).await;
    assert_eq!(
        batch.status,
        StatusCode::BAD_REQUEST,
        "{}",
        String::from_utf8_lossy(&batch.body)
    );
    batch.assert_no_sign_in();

    assert_eq!(sessions(&session_store), 0, "a batched request signed in");
}

#[actix_rt::test]
async fn get_requests_run_no_queries() {
    let (schema, session_store) = setup("one_sign_in_get").await;
    let app = init_service(App::new().configure(attach_graphql_schema(schema))).await;

    // GET /graphql serves the playground page; it doesn't run the query
    let query = format!(
        "{{ authToken(username: \"username_a\", password: \"{PASSWORD}\") {{ __typename }} }}"
    );
    let get = send(
        &app,
        TestRequest::get()
            .uri(&format!(
                "/graphql?query={}",
                query
                    .bytes()
                    .map(|byte| format!("%{byte:02X}"))
                    .collect::<String>()
            ))
            .to_request(),
    )
    .await;
    assert_eq!(get.status, StatusCode::OK);
    assert!(
        String::from_utf8_lossy(&get.body).contains("<html"),
        "expected the playground page"
    );
    get.assert_no_sign_in();

    assert_eq!(sessions(&session_store), 0, "a GET request signed in");
}

#[actix_rt::test]
async fn one_sign_in_still_works() {
    let (schema, session_store) = setup("one_sign_in_works").await;
    let app = init_service(App::new().configure(attach_graphql_schema(schema))).await;

    // Beside the login screen's other public queries
    let signed_in = send(
        &app,
        post(json!({
            "query": format!(
                "query {{
                    serverVersion
                    isCentralServer
                    authToken(username: \"username_a\", password: \"{PASSWORD}\") {{ {SIGN_IN_FIELDS} }}
                }}"
            ),
        })).to_request(),
    )
    .await;
    let response = signed_in.json();
    assert_eq!(response["errors"], Value::Null, "{response}");
    assert_eq!(
        response["data"]["authToken"]["__typename"], "AuthToken",
        "{response}"
    );
    assert_eq!(response["data"]["isCentralServer"], true, "{response}");
    assert!(signed_in.sets_cookie, "no session cookie was set");
    assert_eq!(sessions(&session_store), 1);

    // A wrong password is checked, and padded, as before
    let wrong_password = send(
        &app,
        post(json!({
            "query": format!(
                "query {{ authToken(username: \"username_a\", password: \"wrong\") {{ {SIGN_IN_FIELDS} }} }}"
            ),
        })).to_request(),
    )
    .await;
    let response = wrong_password.json();
    assert_eq!(
        response["data"]["authToken"]["error"]["description"], "Invalid credentials",
        "{response}"
    );
    assert!(
        wrong_password.took >= PADDING,
        "took {:?}",
        wrong_password.took
    );
}

/// Sends each query as a `subscribe` on one `graphql-transport-ws` connection to `port`, all at
/// once, and returns each one's first `next` payload, in the same order.
fn over_websocket(port: u16, queries: &[String]) -> Vec<Value> {
    use tungstenite::{Message, client::IntoClientRequest, stream::MaybeTlsStream};

    let mut request = format!("ws://127.0.0.1:{port}/graphql/ws")
        .into_client_request()
        .unwrap();
    request.headers_mut().insert(
        "Sec-WebSocket-Protocol",
        "graphql-transport-ws".parse().unwrap(),
    );
    let (mut socket, _) = tungstenite::connect(request).unwrap();
    if let MaybeTlsStream::Plain(stream) = socket.get_ref() {
        stream
            .set_read_timeout(Some(Duration::from_secs(20)))
            .unwrap();
    }
    let mut send = |message: Value| socket.send(Message::text(message.to_string())).unwrap();
    send(json!({ "type": "connection_init", "payload": {} }));
    for (id, query) in queries.iter().enumerate() {
        send(json!({ "id": id.to_string(), "type": "subscribe", "payload": { "query": query } }));
    }

    let mut payloads = vec![Value::Null; queries.len()];
    let mut complete = 0;
    while complete < queries.len() {
        let Message::Text(text) = socket.read().unwrap() else {
            continue;
        };
        let message: Value = serde_json::from_str(&text).unwrap();
        let id = || message["id"].as_str().unwrap().parse::<usize>().unwrap();
        match message["type"].as_str().unwrap() {
            "next" if payloads[id()].is_null() => payloads[id()] = message["payload"].clone(),
            "complete" => complete += 1,
            "error" => panic!("{message}"),
            _ => {}
        }
    }
    payloads
}

#[actix_rt::test]
async fn the_websocket_refuses_sign_in() {
    let (schema, session_store) = setup("one_sign_in_websocket").await;
    let server =
        HttpServer::new(move || App::new().configure(attach_graphql_schema(schema.clone())))
            .workers(1)
            .bind(("127.0.0.1", 0))
            .unwrap();
    let port = server.addrs()[0].port();
    let server = server.run();
    let handle = server.handle();
    actix_rt::spawn(server);

    // One connection, so one request a proxy sees, holding several messages that run at once:
    // a single sign-in with the right password, two sign-ins, and a query without one
    let sign_in = format!(
        "authToken(username: \"username_a\", password: \"{PASSWORD}\") {{ {SIGN_IN_FIELDS} }}"
    );
    let queries = vec![
        format!("query {{ {sign_in} }}"),
        format!("query {{ a: {sign_in} b: {sign_in} }}"),
        "query { serverVersion }".to_string(),
    ];
    let (sender, receiver) = futures::channel::oneshot::channel();
    std::thread::spawn(move || sender.send(over_websocket(port, &queries)).unwrap());
    let payloads = receiver.await.unwrap();
    handle.stop(false).await;

    for refused in &payloads[..2] {
        assert_eq!(refused["data"], Value::Null, "{refused}");
        assert_eq!(
            refused["errors"],
            json!([{ "message": NO_SIGN_IN_OVER_WEBSOCKET }]),
            "{refused}"
        );
    }
    assert_eq!(payloads[2]["errors"], Value::Null, "{}", payloads[2]);
    assert!(
        payloads[2]["data"]["serverVersion"].is_string(),
        "{}",
        payloads[2]
    );
    // The refusal replaces the whole answer, so no resolver ran: no password was checked
    assert_eq!(sessions(&session_store), 0, "the WebSocket signed in");
}

/// 26 fragments on `root`, each spreading the next twice: 2^26 selections written out, from a
/// document of a couple of kilobytes. Without the expanded-size limit, async-graphql's own
/// checks walk every one of them (about 40 s in a debug build) and then answer.
fn fragment_bomb(root: &str) -> String {
    let levels = 26;
    let mut query = String::from("query { ...F1 }");
    for level in 1..levels {
        let next = level + 1;
        query.push_str(&format!(
            " fragment F{level} on {root} {{ ...F{next} ...F{next} }}"
        ));
    }
    query.push_str(&format!(" fragment F{levels} on {root} {{ __typename }}"));
    query
}

/// Refused as too large, before async-graphql's own checks walk it. The refusal is the check;
/// the time limit is generous, so a slow runner doesn't fail it.
fn assert_too_large(answer: &Answer) {
    let response = answer.json();
    assert_eq!(response["data"], Value::Null, "{response}");
    assert_eq!(
        response["errors"],
        json!([{ "message": QUERY_TOO_LARGE }]),
        "{response}"
    );
    assert!(
        answer.took < Duration::from_secs(10),
        "took {:?}",
        answer.took
    );
}

#[actix_rt::test]
async fn a_fragment_bomb_is_refused_quickly() {
    let (schema, _) = setup("one_sign_in_fragment_bomb").await;
    let app = init_service(App::new().configure(attach_graphql_schema(schema))).await;

    // Sent without signing in
    let query = fragment_bomb("Queries");
    assert_too_large(&send(&app, post(json!({ "query": query })).to_request()).await);
}

/// The discovery server, on the next port, answers anyone on the network without signing in
#[actix_rt::test]
async fn the_discovery_server_refuses_a_fragment_bomb() {
    let (_, _, connection_manager, _) =
        setup_all("discovery_fragment_bomb", MockDataInserts::none()).await;
    let app = init_service(
        App::new().configure(attach_discovery_graphql_schema(Data::new(
            ServiceProvider::new(connection_manager),
        ))),
    )
    .await;

    let query = fragment_bomb("DiscoveryQueries");
    assert_too_large(&send(&app, post(json!({ "query": query })).to_request()).await);

    // It still answers what it's for
    let answer = send(
        &app,
        post(json!({ "query": "query { initialisationStatus { status } }" })).to_request(),
    )
    .await;
    let response = answer.json();
    assert_eq!(response["errors"], Value::Null, "{response}");
}
