//! Every query and mutation of the operational schema, called without signing in.
//!
//! [`every_operation_needs_a_session_unless_listed`] reads every operation from the real schema
//! (the fields of `Queries` and `Mutations`, and of the `…Queries` / `…Mutations` /
//! `…QueryNode` / `…MutationNode` groups under them), calls each one with placeholder
//! arguments and no session, through the server's own schema with access control on, and
//! checks that it is refused as `Unauthenticated`. The operations that answer anyway are listed
//! in [`ANSWERS_WITHOUT_SIGNING_IN`], each with the reason. So a new operation that forgets its
//! sign-in check fails this test, and so does a listed one that starts asking for a session
//! (take it off the list).
//!
//! [`every_subscription_needs_a_session_unless_listed`] does the same for the operational
//! schema's subscriptions, which are served over the WebSocket, so it runs them on the schema
//! directly.
//!
//! The initialisation and migration schemas aren't covered: they're served only before a site
//! is set up or while its database migrates, when there are no users to sign in. Nor is the
//! discovery server, a separate port that tells devices on the network where the server is. The
//! REST routes have their own table in `server/server/src/sign_in_required_routes.rs`.
use std::{
    collections::{BTreeMap, HashMap},
    sync::{Arc, Mutex, RwLock},
    time::Duration,
};

use actix_web::{
    App,
    test::{TestRequest, call_and_read_body_json, init_service},
    web::Data,
};
use async_graphql::parser::{
    parse_schema,
    types::{BaseType, Type, TypeKind, TypeSystemDefinition},
};
use futures::StreamExt;
use graphql::{
    GraphSchemaData, GraphqlSchema, Mutations, OperationalSchema, OperationalStatus, Queries,
    Subscriptions, attach_graphql_schema, operational_schema_sdl,
};
use graphql_core::loader::{LoaderRegistry, get_loaders};
use repository::{KeyType, KeyValueStoreRepository, mock::MockDataInserts, test_db::setup_all};
use serde_json::{Value, json};
use service::{
    auth_data::AuthData,
    plugin::validation::ValidatedPluginBucket,
    service_provider::ServiceProvider,
    session_store::SessionStore,
    sync::{CentralServerConfig, test_util_set_is_central_server, test_util_set_is_initialised},
};

/// What the login screen asks before anyone has signed in.
const LOGIN_SCREEN: &str = "the login screen asks before anyone has signed in";

/// Here so the operational schema's introspection lists them: the initialisation schema serves
/// them before the site is set up, when there are no users. Once it's set up, they answer that
/// it already is.
const INITIALISATION: &str = "sets the site up, before there are users; refused once it's set up";

/// The operations that answer without a session, as `Type.field`, and why.
#[rustfmt::skip]
const ANSWERS_WITHOUT_SIGNING_IN: &[(&str, &str)] = &[
    ("Queries.authToken", "signs in"),
    (
        "Queries.apiVersion",
        "a constant, the GraphQL API's version (0.1.0), kept for a client to check it can talk \
         to the server before signing in; it says nothing about the site",
    ),
    ("Queries.serverVersion", LOGIN_SCREEN),
    ("Queries.isCentralServer", LOGIN_SCREEN),
    ("Queries.isCentralStandalone", LOGIN_SCREEN),
    ("Queries.isMaintenanceMode", "the login screen says when only server admins can sign in"),
    ("Queries.initialisationStatus", "the front ends ask before every page load; the old UI's login screen shows the site name"),
    ("Queries.migrationStatus", "the front end asks while the database migrates, before anyone can sign in"),
    ("Queries.displaySettings", "the login screen shows the custom logo and theme"),
    ("Queries.logout", "ends the session, if there is one"),
    ("Queries.refreshToken", "answers with an error when there's no session"),
    ("Mutations.initialiseSite", INITIALISATION),
    ("Mutations.initialiseAsCentralServer", INITIALISATION),
];

/// The subscriptions that answer without a session, and why.
const SUBSCRIBES_WITHOUT_SIGNING_IN: &[(&str, &str)] = &[(
    "ping",
    "checks the WebSocket connects; answers \"pong\" and nothing else",
)];

/// The schema's type definitions by name, and which input objects are `@oneOf`.
struct SchemaTypes {
    kinds: HashMap<String, TypeKind>,
    one_of: Vec<String>,
}

impl SchemaTypes {
    fn named(ty: &Type) -> String {
        match &ty.base {
            BaseType::Named(name) => name.to_string(),
            BaseType::List(inner) => Self::named(inner),
        }
    }

    /// Whether a field of this type needs a selection set
    fn is_composite(&self, ty: &Type) -> bool {
        matches!(
            self.kinds.get(&Self::named(ty)),
            Some(TypeKind::Object(_) | TypeKind::Interface(_) | TypeKind::Union(_))
        )
    }

    /// Whether a field returning this type is a group of operations rather than an operation
    fn is_group(&self, ty: &Type) -> bool {
        let name = Self::named(ty);
        let group_name = ["Queries", "Mutations", "QueryNode", "MutationNode"]
            .iter()
            .any(|suffix| name.ends_with(suffix));
        group_name && matches!(self.kinds.get(&name), Some(TypeKind::Object(_)))
    }

    /// A value of `ty` the schema accepts, as a GraphQL literal: lists empty, input objects
    /// with only their required fields
    fn placeholder(&self, ty: &Type) -> String {
        if let BaseType::List(_) = ty.base {
            return "[]".to_string();
        }
        let name = Self::named(ty);
        match name.as_str() {
            "String" | "ID" => return "\"placeholder\"".to_string(),
            "Int" | "Float" => return "0".to_string(),
            "Boolean" => return "false".to_string(),
            "NaiveDate" => return "\"2026-01-01\"".to_string(),
            "NaiveDateTime" => return "\"2026-01-01T00:00:00\"".to_string(),
            "DateTime" => return "\"2026-01-01T00:00:00+00:00\"".to_string(),
            "JSON" | "JSONObject" => return "{}".to_string(),
            _ => {}
        }
        match self.kinds.get(&name) {
            Some(TypeKind::Enum(enum_type)) => enum_type.values[0].node.value.node.to_string(),
            Some(TypeKind::InputObject(input)) => {
                let fields: Vec<String> = if self.one_of.contains(&name) {
                    let field = &input.fields[0].node;
                    vec![format!(
                        "{}: {}",
                        field.name.node,
                        self.placeholder(&field.ty.node)
                    )]
                } else {
                    input
                        .fields
                        .iter()
                        .map(|field| &field.node)
                        .filter(|field| !field.ty.node.nullable && field.default_value.is_none())
                        .map(|field| {
                            format!("{}: {}", field.name.node, self.placeholder(&field.ty.node))
                        })
                        .collect()
                };
                format!("{{ {} }}", fields.join(", "))
            }
            other => panic!("No placeholder for {name} ({other:?})"),
        }
    }
}

/// An operation: its name as `Type.field`, and a document that calls it
struct Operation {
    name: String,
    document: String,
}

/// Every operation in the operational schema, with a document calling it with placeholders
fn operations() -> Vec<Operation> {
    let document = parse_schema(operational_schema_sdl()).expect("the schema parses");
    let mut kinds = HashMap::new();
    let mut one_of = Vec::new();
    let (mut query, mut mutation) = ("Query".to_string(), "Mutation".to_string());
    for definition in document.definitions {
        match definition {
            TypeSystemDefinition::Type(definition) => {
                let definition = definition.node;
                let name = definition.name.node.to_string();
                if definition
                    .directives
                    .iter()
                    .any(|directive| directive.node.name.node == "oneOf")
                {
                    one_of.push(name.clone());
                }
                kinds.insert(name, definition.kind);
            }
            TypeSystemDefinition::Schema(schema) => {
                if let Some(name) = &schema.node.query {
                    query = name.node.to_string();
                }
                if let Some(name) = &schema.node.mutation {
                    mutation = name.node.to_string();
                }
            }
            TypeSystemDefinition::Directive(_) => {}
        }
    }
    let types = SchemaTypes { kinds, one_of };

    let mut operations = Vec::new();
    for (keyword, root) in [("query", &query), ("mutation", &mutation)] {
        // (type, the selections leading to it)
        let mut stack: Vec<(String, Vec<String>)> = vec![(root.clone(), Vec::new())];
        while let Some((type_name, path)) = stack.pop() {
            let Some(TypeKind::Object(object)) = types.kinds.get(&type_name) else {
                panic!("{type_name} is not an object type");
            };
            for field in &object.fields {
                let field = &field.node;
                let ty = &field.ty.node;
                if field.arguments.is_empty() && types.is_group(ty) {
                    let mut path = path.clone();
                    path.push(field.name.node.to_string());
                    stack.push((SchemaTypes::named(ty), path));
                    continue;
                }
                let arguments: Vec<String> = field
                    .arguments
                    .iter()
                    .map(|argument| &argument.node)
                    .filter(|argument| {
                        !argument.ty.node.nullable && argument.default_value.is_none()
                    })
                    .map(|argument| {
                        format!(
                            "{}: {}",
                            argument.name.node,
                            types.placeholder(&argument.ty.node)
                        )
                    })
                    .collect();
                let mut call = field.name.node.to_string();
                if !arguments.is_empty() {
                    call = format!("{call}({})", arguments.join(", "));
                }
                if types.is_composite(ty) {
                    call = format!("{call} {{ __typename }}");
                }
                for group in path.iter().rev() {
                    call = format!("{group} {{ {call} }}");
                }
                operations.push(Operation {
                    name: format!("{type_name}.{}", field.name.node),
                    document: format!("{keyword} {{ {call} }}"),
                });
            }
        }
    }
    operations
}

/// How an operation answered a caller with no session
#[derive(Debug)]
enum Answer {
    Refused,
    Answered(Value),
}

fn answer(response: Value) -> Answer {
    let unauthenticated = response["errors"]
        .as_array()
        .into_iter()
        .flatten()
        .any(|error| error["message"] == "Unauthenticated");
    if unauthenticated {
        Answer::Refused
    } else {
        Answer::Answered(response)
    }
}

#[actix_rt::test]
async fn every_operation_needs_a_session_unless_listed() {
    let (_, connection, connection_manager, database_settings) =
        setup_all("sign_in_required", MockDataInserts::all()).await;
    // An initialised standalone central server, so the central-only operations get as far as
    // their own checks
    KeyValueStoreRepository::new(&connection)
        .set_bool(KeyType::IsStandaloneCentral, Some(true))
        .unwrap();
    test_util_set_is_central_server(true);
    CentralServerConfig::set_standalone_central();
    test_util_set_is_initialised(true);

    let base_dir = tempfile::tempdir().unwrap();
    let mut settings = service::settings::test_settings(database_settings, None);
    settings.server.base_dir = base_dir.path().to_string_lossy().to_string();
    let service_provider = Data::new(ServiceProvider::new(connection_manager.clone()));
    let loaders = get_loaders(&connection_manager, service_provider.clone()).await;
    let auth = Data::new(AuthData {
        session_store: Arc::new(RwLock::new(SessionStore::new())),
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
    let app = init_service(App::new().configure(attach_graphql_schema(schema))).await;

    let listed: BTreeMap<&str, &str> = ANSWERS_WITHOUT_SIGNING_IN.iter().copied().collect();
    let mut answered_unlisted = Vec::new();
    let mut refused_listed = Vec::new();
    let operations = operations();
    for operation in &operations {
        let request = TestRequest::post()
            .uri("/graphql")
            .set_json(json!({ "query": operation.document }))
            .to_request();
        let response: Value = call_and_read_body_json(&app, request).await;
        let is_listed = listed.contains_key(operation.name.as_str());
        match answer(response) {
            Answer::Refused if is_listed => refused_listed.push(operation.name.clone()),
            Answer::Answered(response) if !is_listed => answered_unlisted.push(format!(
                "    {}\n      {}\n      {}",
                operation.name, operation.document, response
            )),
            _ => {}
        }
    }

    let names: Vec<&str> = operations.iter().map(|o| o.name.as_str()).collect();
    let not_in_schema: Vec<&&str> = listed.keys().filter(|name| !names.contains(name)).collect();
    assert!(
        not_in_schema.is_empty(),
        "Listed as answering without signing in, but not in the schema: {not_in_schema:?}"
    );
    assert!(
        refused_listed.is_empty(),
        "Listed as answering without signing in, but refused (take them off the list): {refused_listed:?}"
    );
    assert!(
        answered_unlisted.is_empty(),
        "{} operation(s) answered without signing in. Check for a session (validate_auth), or \
         list the operation in ANSWERS_WITHOUT_SIGNING_IN with the reason:\n{}",
        answered_unlisted.len(),
        answered_unlisted.join("\n")
    );
}

/// The subscription root's fields, from the schema, each as a document that subscribes to it
fn subscriptions() -> Vec<(String, String)> {
    let document = parse_schema(operational_schema_sdl()).expect("the schema parses");
    let mut root = "Subscription".to_string();
    let mut types = HashMap::new();
    for definition in document.definitions {
        match definition {
            TypeSystemDefinition::Schema(schema) => {
                if let Some(name) = &schema.node.subscription {
                    root = name.node.to_string();
                }
            }
            TypeSystemDefinition::Type(definition) => {
                let definition = definition.node;
                types.insert(definition.name.node.to_string(), definition.kind);
            }
            TypeSystemDefinition::Directive(_) => {}
        }
    }
    let Some(TypeKind::Object(object)) = types.remove(&root) else {
        panic!("{root} is not an object type");
    };
    object
        .fields
        .iter()
        .map(|field| {
            let name = field.node.name.node.to_string();
            let composite = matches!(
                types.get(&SchemaTypes::named(&field.node.ty.node)),
                Some(TypeKind::Object(_) | TypeKind::Interface(_) | TypeKind::Union(_))
            );
            let document = if composite {
                format!("subscription {{ {name} {{ __typename }} }}")
            } else {
                format!("subscription {{ {name} }}")
            };
            (name, document)
        })
        .collect()
}

#[actix_rt::test]
async fn every_subscription_needs_a_session_unless_listed() {
    let (_, _, connection_manager, database_settings) =
        setup_all("subscription_sign_in_required", MockDataInserts::none()).await;
    let base_dir = tempfile::tempdir().unwrap();
    let mut settings = service::settings::test_settings(database_settings, None);
    settings.server.base_dir = base_dir.path().to_string_lossy().to_string();
    let service_provider = Data::new(ServiceProvider::new(connection_manager.clone()));
    let loaders = get_loaders(&connection_manager, service_provider.clone()).await;
    // The data the server gives the operational schema, without a session: the WebSocket adds
    // one only when the connection carries a token
    let schema =
        OperationalSchema::build(Queries::new(), Mutations::new(), Subscriptions::default())
            .data(Data::new(connection_manager.clone()))
            .data(Data::new(LoaderRegistry { loaders }))
            .data(service_provider)
            .data(Data::new(AuthData {
                session_store: Arc::new(RwLock::new(SessionStore::new())),
                cookie_suffix: "test".to_string(),
                no_ssl: true,
                debug_no_access_control: false,
            }))
            .data(Data::new(settings.clone()))
            .data(Data::new(Mutex::new(
                ValidatedPluginBucket::new(&settings.server.base_dir).unwrap(),
            )))
            .data(Data::new(
                tokio::sync::broadcast::channel::<service::subscription::ResolvedSubscription>(1).0,
            ))
            .finish();

    let listed: BTreeMap<&str, &str> = SUBSCRIBES_WITHOUT_SIGNING_IN.iter().copied().collect();
    let subscriptions = subscriptions();
    let mut answered_unlisted = Vec::new();
    let mut refused_listed = Vec::new();
    for (name, document) in &subscriptions {
        // A refused subscription answers with its error at once. One that let the caller in
        // waits for an update, which never comes here, so silence counts as answering
        let first = tokio::time::timeout(
            Duration::from_secs(2),
            schema.execute_stream(document.as_str()).next(),
        )
        .await;
        let refused = matches!(
            &first,
            Ok(Some(response)) if response.errors.iter().any(|error| error.message == "Unauthenticated")
        );
        let is_listed = listed.contains_key(name.as_str());
        if refused && is_listed {
            refused_listed.push(name.clone());
        }
        if !refused && !is_listed {
            answered_unlisted.push(format!("    {name}: {first:?}"));
        }
    }

    let not_in_schema: Vec<&&str> = listed
        .keys()
        .filter(|name| !subscriptions.iter().any(|(s, _)| s == *name))
        .collect();
    assert!(
        not_in_schema.is_empty(),
        "Listed as subscribing without signing in, but not in the schema: {not_in_schema:?}"
    );
    assert!(
        refused_listed.is_empty(),
        "Listed as subscribing without signing in, but refused (take them off the list): {refused_listed:?}"
    );
    assert!(
        answered_unlisted.is_empty(),
        "Subscriptions that let a caller in without signing in. Check for a session \
         (validate_auth), or list the subscription in SUBSCRIBES_WITHOUT_SIGNING_IN with the \
         reason:\n{}",
        answered_unlisted.join("\n")
    );
}
