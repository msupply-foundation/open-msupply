use async_graphql::{
    Response, ServerError, ServerResult, ValidationResult, Variables,
    extensions::{
        Extension, ExtensionContext, ExtensionFactory, NextExecute, NextParseQuery, NextValidation,
    },
    parser::types::{DocumentOperations, ExecutableDocument, Selection, SelectionSet},
};
use async_graphql_value::{Name, Value};
use rand::RngExt;
use std::{collections::HashSet, sync::Arc, time::Instant};
use tokio::sync::Mutex;

/// `password`, `adminPassword` and the like
fn is_password_key(key: &str) -> bool {
    key.to_ascii_lowercase().contains("password")
}

fn mask_password_entry(key: &str, value: &mut async_graphql::Value) {
    if is_password_key(key) {
        *value = "****".into();
    } else {
        mask_passwords(value);
    }
}

fn mask_passwords(value: &mut async_graphql::Value) {
    match value {
        async_graphql::Value::Object(map) => {
            for (key, value) in map.iter_mut() {
                mask_password_entry(key.as_str(), value);
            }
        }
        async_graphql::Value::List(items) => items.iter_mut().for_each(mask_passwords),
        _ => {}
    }
}

/// The variables a password is passed in: any variable given to an argument or input field called
/// `password` (or `adminPassword` and the like), whatever the variable itself is called (#2839).
/// A request can name its variables anything, as in `authToken(username: $u, password: $first)`.
fn password_variables(document: &ExecutableDocument) -> HashSet<Name> {
    fn collect(key: &str, value: &Value, found: &mut HashSet<Name>) {
        match value {
            Value::Variable(name) if is_password_key(key) => {
                found.insert(name.clone());
            }
            Value::Object(fields) => {
                for (key, value) in fields {
                    collect(key.as_str(), value, found);
                }
            }
            Value::List(items) => {
                for item in items {
                    collect(key, item, found);
                }
            }
            _ => {}
        }
    }

    let mut found = HashSet::new();
    // Every operation and every fragment, each once, without recursion
    let mut selection_sets: Vec<&SelectionSet> = document
        .operations
        .iter()
        .map(|(_, operation)| &operation.node.selection_set.node)
        .chain(
            document
                .fragments
                .values()
                .map(|fragment| &fragment.node.selection_set.node),
        )
        .collect();
    while let Some(selection_set) = selection_sets.pop() {
        for selection in &selection_set.items {
            match &selection.node {
                Selection::Field(field) => {
                    for (name, value) in &field.node.arguments {
                        collect(name.node.as_str(), &value.node, &mut found);
                    }
                    selection_sets.push(&field.node.selection_set.node);
                }
                Selection::InlineFragment(fragment) => {
                    selection_sets.push(&fragment.node.selection_set.node)
                }
                Selection::FragmentSpread(_) => {}
            }
        }
    }
    found
}

/// The document with every argument and input field called like a password set to `"****"`,
/// whether it held the password or a variable. For the trace line: async-graphql hides the
/// arguments the schema marks `secret`, but it can't tell which those are inside an inline
/// fragment with no type condition (`... { authToken(…) }`).
fn masked_document(document: &ExecutableDocument) -> ExecutableDocument {
    fn mask(key: &str, value: &mut Value) {
        if is_password_key(key) {
            *value = Value::String("****".to_string());
            return;
        }
        match value {
            Value::Object(fields) => {
                for (key, value) in fields.iter_mut() {
                    mask(key.as_str(), value);
                }
            }
            Value::List(items) => {
                for item in items.iter_mut() {
                    mask(key, item);
                }
            }
            _ => {}
        }
    }

    let mut document = document.clone();
    let ExecutableDocument {
        operations,
        fragments,
    } = &mut document;
    let operations: Vec<&mut SelectionSet> = match operations {
        DocumentOperations::Single(operation) => vec![&mut operation.node.selection_set.node],
        DocumentOperations::Multiple(operations) => operations
            .values_mut()
            .map(|operation| &mut operation.node.selection_set.node)
            .collect(),
    };
    // Every operation and every fragment, each once, without recursion
    let mut selection_sets: Vec<&mut SelectionSet> = operations
        .into_iter()
        .chain(
            fragments
                .values_mut()
                .map(|fragment| &mut fragment.node.selection_set.node),
        )
        .collect();
    while let Some(SelectionSet { items }) = selection_sets.pop() {
        for selection in items {
            match &mut selection.node {
                Selection::Field(field) => {
                    for (name, value) in &mut field.node.arguments {
                        mask(name.node.as_str(), &mut value.node);
                    }
                    selection_sets.push(&mut field.node.selection_set.node);
                }
                Selection::InlineFragment(fragment) => {
                    selection_sets.push(&mut fragment.node.selection_set.node)
                }
                Selection::FragmentSpread(_) => {}
            }
        }
    }
    document
}

/// The request as the trace line prints it, with every password hidden: by the schema's
/// `secret` marks, and by [`masked_document`] where async-graphql can't see them.
fn traced_request(
    ctx: &ExtensionContext<'_>,
    document: &ExecutableDocument,
    variables: &Variables,
) -> String {
    ctx.stringify_execute_doc(&masked_document(document), variables)
}

/// The request's variables with every password masked: those named like a password at any depth,
/// and those passed as a password argument under another name.
fn masked_variables(document: &ExecutableDocument, variables: &Variables) -> Variables {
    let password_variables = password_variables(document);
    let mut variables = variables.clone();
    for (key, value) in variables.iter_mut() {
        if password_variables.contains(key) {
            *value = "****".into();
        } else {
            mask_password_entry(key.as_str(), value);
        }
    }
    variables
}

pub struct GraphQLRequestLogger;

impl ExtensionFactory for GraphQLRequestLogger {
    fn create(&self) -> Arc<dyn Extension> {
        Arc::new(LoggerExtension {})
    }
}

struct LoggerExtension {}

#[derive(Debug)]
pub struct QueryLogInfo {
    inner: Arc<Mutex<QueryInfoInner>>,
}
impl QueryLogInfo {
    pub fn new() -> QueryLogInfo {
        let mut rng = rand::rng();
        QueryLogInfo {
            inner: Arc::new(Mutex::new(QueryInfoInner {
                id: rng.random_range(100_000_000..=999_999_999),
                start: Instant::now(),
                operation: None,
            })),
        }
    }
}
impl Default for QueryLogInfo {
    fn default() -> Self {
        Self::new()
    }
}

#[derive(Debug)]
pub struct QueryInfoInner {
    id: u64,
    /// Monotonic, so a clock change (NTP, a tablet's clock being reset) can't skew durations
    start: Instant,
    /// What the duration line calls the request: the operation name, or `query`/`mutation`
    /// when the client didn't name it. Set while parsing.
    operation: Option<String>,
}

#[async_trait::async_trait]
impl Extension for LoggerExtension {
    // Log any invalid queries received
    async fn validation(
        &self,
        ctx: &ExtensionContext<'_>,
        next: NextValidation<'_>,
    ) -> Result<ValidationResult, Vec<ServerError>> {
        let res = next.run(ctx).await;

        match res {
            Ok(_) => res,
            Err(ref errors) => match ctx.data_opt::<QueryLogInfo>() {
                Some(info) => {
                    let info = info.inner.lock().await;
                    for e in errors {
                        log::info!(
                            target: "gql_logger",
                            "[QueryID: {}] Received invalid query: {}",
                            info.id,
                            e.message
                        )
                    }
                    res
                }
                None => res,
            },
        }
    }

    // Log the received request
    async fn parse_query(
        &self,
        ctx: &ExtensionContext<'_>,
        query: &str,
        variables: &Variables,
        next: NextParseQuery<'_>,
    ) -> ServerResult<ExecutableDocument> {
        let document = next.run(ctx, query, variables).await?;
        if let Some(info) = ctx.data_opt::<QueryLogInfo>() {
            let mut info = info.inner.lock().await;

            // A document with several operations runs the one the request names, which
            // `execute` is given, so only a single operation is recorded here.
            let mut operations = document.operations.iter();
            if let (Some((name, operation)), None) = (operations.next(), operations.next()) {
                info.operation = Some(match name {
                    Some(name) => name.to_string(),
                    None => operation.node.ty.to_string(),
                });
            }

            let variables = masked_variables(&document, variables);

            for (operation_name, operation) in document.operations.iter() {
                let roots_queried = operation
                    .node
                    .selection_set
                    .node
                    .items
                    .iter()
                    .filter_map(|i| {
                        if let Selection::Field(field) = &i.node {
                            Some(field.node.name.node.as_str())
                        } else {
                            None
                        }
                    })
                    .collect::<Vec<_>>();

                // The operation name tells screens apart that query the same root field
                // (several screens query `stockLines`), so slow ones can be traced to a screen.
                let operation_name = operation_name
                    .map(|name| format!(" {name}"))
                    .unwrap_or_default();
                log::info!(
                    target: "gql_logger",
                    "[QueryID: {}] {}{}: {} {}",
                    info.id,
                    operation.node.ty,        // mutation or query
                    operation_name,           // e.g. ` stocktakeDetail`, empty if unnamed
                    roots_queried.join(", "), // e.g. `updateStockLine`, or `locations`
                    if variables.is_empty() {
                       "".to_string()
                    } else {
                        format!(" - variables: {:?}", serde_json::to_value(&variables).unwrap_or(serde_json::Value::Null))
                    }
                );
            }

            // Only when it's logged: it copies the document
            if log::log_enabled!(target: "gql_logger", log::Level::Trace) {
                log::trace!(target: "gql_logger", "[QueryID: {}] Full request: {}", info.id, traced_request(ctx, &document, &variables));
            }
        }
        Ok(document)
    }

    // Log the response
    async fn execute(
        &self,
        ctx: &ExtensionContext<'_>,
        operation_name: Option<&str>,
        next: NextExecute<'_>,
    ) -> Response {
        let resp = next.run(ctx, operation_name).await;
        if let Some(info) = ctx.data_opt::<QueryLogInfo>() {
            let info = info.inner.lock().await;
            let query_id = info.id;

            // TODO: Log our structured errors too!

            // Log errors to the info level
            if resp.is_err() {
                for err in &resp.errors {
                    log::info!(
                        target: "gql_logger",
                        "[QueryID: {query_id}] [Error] {}", err.message,
                    );
                }
            }
            // Durations at info level, so production logs (which run at info) can be used to
            // find slow and frequently-run operations. Names the operation, so a slow line can
            // be read without finding its request line, but not the root fields or variables:
            // busy central servers rotate their logs within days. Measures server work only:
            // from when the handler gets the request (body already read) to the end of
            // execution, so not serialising, compressing or sending the response. Requests that
            // fail to parse or validate get no duration line.
            // One decimal so the many sub-millisecond queries don't all log as 0ms.
            let operation = operation_name
                .or(info.operation.as_deref())
                .unwrap_or("query");
            log::info!(target: "gql_logger",
                       "[QueryID: {query_id}] {operation} Duration: {:.1}ms",
                       info.start.elapsed().as_secs_f64() * 1000.0
            );
            log::debug!(target: "gql_logger",
                        "[QueryID: {query_id}] Response: {}",
                        resp.data
            );
        }

        resp
    }
}

#[cfg(test)]
mod tests {
    use std::sync::{Arc, Mutex};

    use async_graphql::{
        Request, ServerError, ServerResult, Variables,
        extensions::{Extension, ExtensionContext, ExtensionFactory, NextParseQuery},
        parser::{parse_query, types::ExecutableDocument},
    };
    use serde_json::json;

    use super::masked_variables;

    fn masked(query: &str, variables: serde_json::Value) -> serde_json::Value {
        let document = parse_query(query).unwrap();
        let variables = Variables::from_json(variables);
        serde_json::to_value(masked_variables(&document, &variables)).unwrap()
    }

    #[test]
    fn a_variable_named_password_is_masked() {
        assert_eq!(
            masked(
                "query ($username: String!, $password: String!) { authToken(username: $username, password: $password) { __typename } }",
                json!({ "username": "admin", "password": "secret" }),
            ),
            json!({ "username": "admin", "password": "****" })
        );
    }

    #[test]
    fn a_password_argument_is_masked_whatever_its_variable_is_called() {
        // The request from #2839
        assert_eq!(
            masked(
                "query AliasLoginExample($username: String!, $first: String!, $second: String!) {
                    firstAttempt: authToken(username: $username, password: $first) { __typename }
                    secondAttempt: authToken(username: $username, password: $second) { __typename }
                }",
                json!({ "username": "admin", "first": "wrong1", "second": "pass" }),
            ),
            json!({ "username": "admin", "first": "****", "second": "****" })
        );
    }

    #[test]
    fn passwords_in_fragments_and_input_objects_are_masked() {
        assert_eq!(
            masked(
                "query ($a: String!, $b: String!, $c: String!) {
                    ...SignIn
                    ... on Queries { other(input: { nested: { password: $b } }) }
                    list(items: [{ password: $c }])
                }
                fragment SignIn on Queries { authToken(username: \"u\", password: $a) { __typename } }",
                json!({ "a": "one", "b": "two", "c": "three" }),
            ),
            json!({ "a": "****", "b": "****", "c": "****" })
        );
    }

    #[test]
    fn a_password_field_inside_a_variable_is_masked() {
        assert_eq!(
            masked(
                "mutation ($settings: SyncSettingsInput!) { initialiseSite(syncSettings: $settings) { __typename } }",
                json!({ "settings": { "url": "https://central", "password": "secret" } }),
            ),
            json!({ "settings": { "url": "https://central", "password": "****" } })
        );
    }

    #[test]
    fn passwords_inside_lists_are_masked() {
        assert_eq!(
            masked(
                "mutation ($inputs: [Input!]!) { upsert(inputs: $inputs) { __typename } }",
                json!({ "inputs": [{ "name": "a", "password": "x" }, { "password": "y" }] }),
            ),
            json!({ "inputs": [{ "name": "a", "password": "****" }, { "password": "****" }] })
        );
    }

    #[test]
    fn an_admin_password_is_masked() {
        assert_eq!(
            masked(
                "mutation ($input: InitialiseAsCentralServerInputNode!, $secret: String!) {
                    initialiseAsCentralServer(input: $input) { __typename }
                    other(adminPassword: $secret)
                }",
                json!({ "input": { "adminUsername": "admin", "adminPassword": "one" }, "secret": "two" }),
            ),
            json!({ "input": { "adminUsername": "admin", "adminPassword": "****" }, "secret": "****" })
        );
    }

    #[test]
    fn other_variables_are_left_alone() {
        assert_eq!(
            masked(
                "query ($id: String!, $note: String!) { item(id: $id, hint: $note) { __typename } }",
                json!({ "id": "abc", "note": "kept" }),
            ),
            json!({ "id": "abc", "note": "kept" })
        );
    }

    /// Records how the full request would be traced, then stops it before anything runs
    struct TraceCapture(Arc<Mutex<Vec<String>>>);

    impl ExtensionFactory for TraceCapture {
        fn create(&self) -> Arc<dyn Extension> {
            Arc::new(TraceCapture(self.0.clone()))
        }
    }

    #[async_trait::async_trait]
    impl Extension for TraceCapture {
        async fn parse_query(
            &self,
            ctx: &ExtensionContext<'_>,
            query: &str,
            variables: &Variables,
            next: NextParseQuery<'_>,
        ) -> ServerResult<ExecutableDocument> {
            let document = next.run(ctx, query, variables).await?;
            // The variables as sent, unmasked: the schema's `secret` marks must hide the
            // passwords inside them
            self.0
                .lock()
                .unwrap()
                .push(super::traced_request(ctx, &document, variables));
            Err(ServerError::new("stopped", None))
        }
    }

    #[actix_rt::test]
    async fn the_trace_line_hides_every_password_in_the_schema() {
        let traced = Arc::new(Mutex::new(Vec::new()));
        let schema = crate::OperationalSchema::build(
            crate::Queries::new(),
            crate::Mutations::new(),
            crate::Subscriptions::default(),
        )
        .extension(TraceCapture(traced.clone()))
        .finish();

        let requests = [
            Request::new(r#"{ authToken(username: "u", password: "secret-1") { __typename } }"#),
            Request::new(
                "query ($p: String!) { authToken(username: \"u\", password: $p) { __typename } }",
            )
            .variables(Variables::from_json(json!({ "p": "secret-2" }))),
            Request::new(
                "mutation ($s: SyncSettingsInput!) { initialiseSite(input: $s) { __typename } }",
            )
            .variables(Variables::from_json(json!({
                "s": { "url": "https://central", "username": "site", "password": "secret-3", "intervalSeconds": 60 }
            }))),
            Request::new(
                r#"mutation { initialiseAsCentralServer(input: { storeName: "s", adminUsername: "a", adminPassword: "secret-4" }) { __typename } }"#,
            ),
            Request::new(
                r#"mutation { centralServer {
                    site { upsertSite(input: { id: 1, name: "n", password: "secret-5" }) { __typename } }
                    hsh { updateSettings(input: { isEnabled: true, url: "", username: "u", password: "secret-6" }) { __typename } }
                } }"#,
            ),
            // No type condition, so async-graphql can't see the `secret` mark
            Request::new(
                r#"{ ... { authToken(username: "u", password: "secret-7") { __typename } } }"#,
            ),
            Request::new(
                "query ($p: String!) { ... { authToken(username: \"u\", password: $p) { __typename } } }",
            )
            .variables(Variables::from_json(json!({ "p": "secret-8" }))),
        ];
        for request in requests {
            schema.execute(request).await;
        }

        let traced = traced.lock().unwrap();
        assert_eq!(traced.len(), 7);
        for line in traced.iter() {
            assert!(!line.contains("secret-"), "a password was traced: {line}");
            assert!(line.contains("<secret>") || line.contains("****"), "{line}");
        }
    }
}
