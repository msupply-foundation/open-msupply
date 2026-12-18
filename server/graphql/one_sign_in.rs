//! Refuses a GraphQL request that holds more than one `authToken`, before any password is
//! checked (#2839). Without this, aliases let one request try many passwords.
//!
//! Runs on the parsed document, before validation and execution, so it covers every way a
//! request reaches a schema (`execute` and `execute_stream` both parse through the extensions).
//! Batched HTTP requests are already refused by the actix `GraphQLRequest` extractor.
//!
//! Over the WebSocket every message is its own request, and one connection can send any number
//! at once, so there `authToken` is refused altogether. No client signs in that way: they sign in
//! over HTTP and use the WebSocket for subscriptions.

use std::{
    collections::{HashMap, HashSet},
    sync::{Arc, Mutex},
};

use async_graphql::{
    Name, Positioned, Request, ServerError, ServerResult, Variables,
    extensions::{
        Extension, ExtensionContext, ExtensionFactory, NextParseQuery, NextPrepareRequest,
    },
    parser::types::{
        DocumentOperations, ExecutableDocument, FragmentDefinition, OperationDefinition, Selection,
        SelectionSet,
    },
};

/// The sign-in query. It's only on the query root today, but it's counted at any depth, so a
/// type that returns the root can't open a way round the count.
const SIGN_IN_FIELD: &str = "authToken";

pub const ONE_SIGN_IN_PER_REQUEST: &str = "A request may contain only one authToken";

pub const NO_SIGN_IN_OVER_WEBSOCKET: &str =
    "Sign in over HTTP: authToken isn't accepted over the WebSocket";

/// Put in a WebSocket connection's data, so requests on it can't sign in
pub struct WebSocketConnection;

pub struct OneSignInPerRequest;

impl ExtensionFactory for OneSignInPerRequest {
    fn create(&self) -> Arc<dyn Extension> {
        Arc::new(OneSignInExtension::default())
    }
}

#[derive(Default)]
struct OneSignInExtension {
    /// The request's `operationName`, kept for `parse_query`, which isn't given it
    operation_name: Mutex<Option<String>>,
}

#[async_trait::async_trait]
impl Extension for OneSignInExtension {
    async fn prepare_request(
        &self,
        ctx: &ExtensionContext<'_>,
        request: Request,
        next: NextPrepareRequest<'_>,
    ) -> ServerResult<Request> {
        let request = next.run(ctx, request).await?;
        *self.operation_name.lock().unwrap() = request.operation_name.clone();
        Ok(request)
    }

    async fn parse_query(
        &self,
        ctx: &ExtensionContext<'_>,
        query: &str,
        variables: &Variables,
        next: NextParseQuery<'_>,
    ) -> ServerResult<ExecutableDocument> {
        let document = next.run(ctx, query, variables).await?;
        let operation_name = self.operation_name.lock().unwrap().clone();
        let sign_ins = sign_ins(&document, operation_name.as_deref());
        if sign_ins > 0 && ctx.data_opt::<WebSocketConnection>().is_some() {
            log::warn!("Refused a GraphQL request holding {SIGN_IN_FIELD} over the WebSocket");
            return Err(ServerError::new(NO_SIGN_IN_OVER_WEBSOCKET, None));
        }
        if sign_ins > 1 {
            log::warn!("Refused a GraphQL request holding more than one {SIGN_IN_FIELD}");
            return Err(ServerError::new(ONE_SIGN_IN_PER_REQUEST, None));
        }
        Ok(document)
    }
}

/// How many `authToken` fields the operation the request runs would resolve, up to 2.
///
/// Follows fragment spreads, inline fragments and fields' own selections, so aliases,
/// fragments, the same fragment spread twice and sign-ins below the root all count. Fields under
/// `@skip`/`@include` count too: this runs before those are applied.
fn sign_ins(document: &ExecutableDocument, operation_name: Option<&str>) -> usize {
    let Some(operation) = executed_operation(document, operation_name) else {
        // No operation to run: async-graphql refuses the request itself
        return 0;
    };
    let mut counter = Counter {
        fragments: &document.fragments,
        counted: HashMap::new(),
        counting: HashSet::new(),
    };
    counter.count(&operation.node.selection_set.node)
}

/// The operation async-graphql picks for `operation_name`, or `None` when it would refuse the
/// request. An anonymous operation is counted even when a name is given.
fn executed_operation<'a>(
    document: &'a ExecutableDocument,
    operation_name: Option<&str>,
) -> Option<&'a Positioned<OperationDefinition>> {
    match (&document.operations, operation_name) {
        (DocumentOperations::Single(operation), _) => Some(operation),
        (DocumentOperations::Multiple(operations), Some(name)) => operations.get(name),
        (DocumentOperations::Multiple(operations), None) if operations.len() == 1 => {
            operations.values().next()
        }
        (DocumentOperations::Multiple(_), None) => None,
    }
}

struct Counter<'a> {
    fragments: &'a HashMap<Name, Positioned<FragmentDefinition>>,
    /// Each fragment's count, so a document of fragments that spread each other many times is
    /// counted once per fragment, not once per spread
    counted: HashMap<&'a str, usize>,
    /// Fragments being counted, so a cycle (refused later, by validation) can't loop here
    counting: HashSet<&'a str>,
}

impl<'a> Counter<'a> {
    fn count(&mut self, selection_set: &'a SelectionSet) -> usize {
        let mut total = 0;
        for selection in &selection_set.items {
            let count = match &selection.node {
                Selection::Field(field) => {
                    usize::from(field.node.name.node == SIGN_IN_FIELD)
                        + self.count(&field.node.selection_set.node)
                }
                Selection::InlineFragment(fragment) => {
                    self.count(&fragment.node.selection_set.node)
                }
                Selection::FragmentSpread(spread) => {
                    self.count_fragment(spread.node.fragment_name.node.as_str())
                }
            };
            // Capped: only "more than one" matters, and repeated spreads could overflow
            total = (total + count).min(2);
        }
        total
    }

    fn count_fragment(&mut self, name: &'a str) -> usize {
        if let Some(count) = self.counted.get(name) {
            return *count;
        }
        let Some(fragment) = self.fragments.get(name) else {
            // Unknown fragment: refused later, by validation
            return 0;
        };
        if !self.counting.insert(name) {
            return 0;
        }
        let count = self.count(&fragment.node.selection_set.node);
        self.counting.remove(name);
        self.counted.insert(name, count);
        count
    }
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicUsize, Ordering};

    use async_graphql::{EmptyMutation, EmptySubscription, Object, Schema};
    use futures::StreamExt;

    use super::*;

    /// Stands in for the real query root: `authToken` counts how often it ran.
    struct Query;

    struct SignInsRun(AtomicUsize);

    #[Object]
    impl Query {
        async fn auth_token(
            &self,
            ctx: &async_graphql::Context<'_>,
            username: String,
            password: String,
        ) -> String {
            ctx.data_unchecked::<Arc<SignInsRun>>()
                .0
                .fetch_add(1, Ordering::SeqCst);
            format!("{username}:{password}")
        }

        async fn server_version(&self) -> &str {
            "1"
        }

        async fn nested(&self) -> Query {
            Query
        }
    }

    fn schema() -> (
        Schema<Query, EmptyMutation, EmptySubscription>,
        Arc<SignInsRun>,
    ) {
        let runs = Arc::new(SignInsRun(AtomicUsize::new(0)));
        let schema = Schema::build(Query, EmptyMutation, EmptySubscription)
            .data(runs.clone())
            .extension(OneSignInPerRequest)
            .finish();
        (schema, runs)
    }

    async fn assert_refused(request: impl Into<Request>) {
        let (schema, runs) = schema();
        let response = schema.execute(request).await;
        assert_eq!(
            response
                .errors
                .iter()
                .map(|e| e.message.as_str())
                .collect::<Vec<_>>(),
            vec![ONE_SIGN_IN_PER_REQUEST],
            "{response:?}"
        );
        assert_eq!(response.data, async_graphql::Value::Null);
        assert_eq!(runs.0.load(Ordering::SeqCst), 0, "a sign-in ran");
    }

    async fn assert_allowed(request: impl Into<Request>, sign_ins_run: usize) {
        let (schema, runs) = schema();
        let response = schema.execute(request).await;
        assert!(response.errors.is_empty(), "{response:?}");
        assert_eq!(runs.0.load(Ordering::SeqCst), sign_ins_run);
    }

    #[actix_rt::test]
    async fn two_aliased_sign_ins_are_refused() {
        assert_refused(
            r#"{
                first: authToken(username: "u", password: "a")
                second: authToken(username: "u", password: "b")
            }"#,
        )
        .await;
    }

    #[actix_rt::test]
    async fn the_same_field_twice_is_refused() {
        // Merged into one field by GraphQL, but still refused
        assert_refused(
            r#"{
                authToken(username: "u", password: "a")
                authToken(username: "u", password: "a")
            }"#,
        )
        .await;
    }

    #[actix_rt::test]
    async fn a_fragment_spread_twice_is_refused() {
        assert_refused(
            r#"
            query { ...SignIn ...SignIn }
            fragment SignIn on Query { authToken(username: "u", password: "a") }
            "#,
        )
        .await;
    }

    #[actix_rt::test]
    async fn a_sign_in_beside_a_fragment_holding_one_is_refused() {
        assert_refused(
            r#"
            query { a: authToken(username: "u", password: "a") ...Inner }
            fragment Inner on Query { ...SignIn }
            fragment SignIn on Query { b: authToken(username: "u", password: "b") }
            "#,
        )
        .await;
    }

    #[actix_rt::test]
    async fn an_inline_fragment_is_refused() {
        assert_refused(
            r#"{
                a: authToken(username: "u", password: "a")
                ... on Query { b: authToken(username: "u", password: "b") }
            }"#,
        )
        .await;
        assert_refused(
            r#"{
                ... { a: authToken(username: "u", password: "a") }
                ... { b: authToken(username: "u", password: "b") }
            }"#,
        )
        .await;
    }

    #[actix_rt::test]
    async fn sign_ins_below_the_root_count() {
        assert_refused(
            r#"{
                a: nested { authToken(username: "u", password: "a") }
                b: nested { authToken(username: "u", password: "b") }
            }"#,
        )
        .await;
        assert_refused(
            r#"{
                authToken(username: "u", password: "a")
                nested { nested { b: authToken(username: "u", password: "b") } }
            }"#,
        )
        .await;
        assert_allowed(
            r#"{ nested { authToken(username: "u", password: "a") } }"#,
            1,
        )
        .await;
    }

    #[actix_rt::test]
    async fn skipped_sign_ins_still_count() {
        assert_refused(
            r#"{
                a: authToken(username: "u", password: "a")
                b: authToken(username: "u", password: "b") @skip(if: true)
            }"#,
        )
        .await;
    }

    #[actix_rt::test]
    async fn only_the_executed_operation_counts() {
        let document = r#"
            query First { authToken(username: "u", password: "a") }
            query Second { authToken(username: "u", password: "b") }
            query Both { a: authToken(username: "u", password: "a") b: authToken(username: "u", password: "b") }
        "#;
        assert_allowed(Request::new(document).operation_name("First"), 1).await;
        assert_refused(Request::new(document).operation_name("Both")).await;
    }

    #[actix_rt::test]
    async fn variables_are_refused_the_same() {
        assert_refused(
            Request::new(
                r#"query ($u: String!, $a: String!, $b: String!) {
                    a: authToken(username: $u, password: $a)
                    b: authToken(username: $u, password: $b)
                }"#,
            )
            .variables(Variables::from_json(
                serde_json::json!({ "u": "u", "a": "a", "b": "b" }),
            )),
        )
        .await;
    }

    #[actix_rt::test]
    async fn one_sign_in_beside_other_fields_runs() {
        assert_allowed(
            r#"{ serverVersion authToken(username: "u", password: "a") nested { serverVersion } }"#,
            1,
        )
        .await;
        assert_allowed(
            r#"
            query { ...SignIn serverVersion }
            fragment SignIn on Query { authToken(username: "u", password: "a") }
            "#,
            1,
        )
        .await;
    }

    #[actix_rt::test]
    async fn requests_without_a_sign_in_run() {
        assert_allowed("{ serverVersion nested { serverVersion } }", 0).await;
    }

    #[actix_rt::test]
    async fn a_fragment_cycle_is_left_to_validation() {
        let (schema, runs) = schema();
        let response = schema
            .execute(
                r#"
                query { ...A }
                fragment A on Query { serverVersion ...B }
                fragment B on Query { ...A }
                "#,
            )
            .await;
        assert!(!response.errors.is_empty());
        assert!(
            response
                .errors
                .iter()
                .all(|e| e.message != ONE_SIGN_IN_PER_REQUEST)
        );
        assert_eq!(runs.0.load(Ordering::SeqCst), 0);
    }

    /// Fragments `F0`..`F{levels}`, each spreading the next twice, the last holding one sign-in
    fn nested_spreads(levels: usize) -> String {
        let mut document = String::from("query { ...F0 }\n");
        for level in 0..levels {
            document.push_str(&format!(
                "fragment F{level} on Query {{ ...F{next} ...F{next} }}\n",
                next = level + 1
            ));
        }
        document.push_str(&format!(
            r#"fragment F{levels} on Query {{ authToken(username: "u", password: "a") }}"#
        ));
        document
    }

    #[actix_rt::test]
    async fn nested_fragment_spreads_are_refused() {
        assert_refused(nested_spreads(10).as_str()).await;
    }

    #[test]
    fn nested_spreads_are_counted_once_per_fragment() {
        // 2^40 spreads if expanded. Past async-graphql's depth limit, so counted directly. On a
        // thread with a time limit, so counting every spread fails the test instead of hanging.
        let (sender, receiver) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let document = async_graphql::parser::parse_query(nested_spreads(40)).unwrap();
            sender.send(sign_ins(&document, None)).unwrap();
        });
        let count = receiver
            .recv_timeout(std::time::Duration::from_secs(10))
            .expect("counting took too long: fragments aren't counted once each");
        assert_eq!(count, 2);
    }

    /// The WebSocket transport runs queries through `execute_stream`
    #[actix_rt::test]
    async fn the_stream_path_is_refused_too() {
        let (schema, runs) = schema();
        let responses: Vec<_> = schema
            .execute_stream(
                r#"{
                    first: authToken(username: "u", password: "a")
                    second: authToken(username: "u", password: "b")
                }"#,
            )
            .collect()
            .await;
        assert_eq!(responses.len(), 1);
        assert_eq!(responses[0].errors[0].message, ONE_SIGN_IN_PER_REQUEST);
        assert_eq!(runs.0.load(Ordering::SeqCst), 0);

        let responses: Vec<_> = schema
            .execute_stream(r#"{ authToken(username: "u", password: "a") }"#)
            .collect()
            .await;
        assert!(responses[0].errors.is_empty(), "{:?}", responses[0]);
        assert_eq!(runs.0.load(Ordering::SeqCst), 1);
    }

    /// A request on a WebSocket connection can't sign in at all
    #[actix_rt::test]
    async fn a_sign_in_over_the_websocket_is_refused() {
        let (schema, runs) = schema();
        for query in [
            r#"{ authToken(username: "u", password: "a") }"#,
            r#"{ a: authToken(username: "u", password: "a") b: authToken(username: "u", password: "b") }"#,
        ] {
            let responses: Vec<_> = schema
                .execute_stream(Request::new(query).data(WebSocketConnection))
                .collect()
                .await;
            assert_eq!(responses.len(), 1);
            assert_eq!(responses[0].errors[0].message, NO_SIGN_IN_OVER_WEBSOCKET);
        }
        assert_eq!(runs.0.load(Ordering::SeqCst), 0);

        let response = schema
            .execute(Request::new("{ serverVersion }").data(WebSocketConnection))
            .await;
        assert!(response.errors.is_empty(), "{response:?}");
    }
}
