use async_graphql::{
    Response, ServerError, ServerResult, ValidationResult, Variables,
    extensions::{
        Extension, ExtensionContext, ExtensionFactory, NextExecute, NextParseQuery, NextValidation,
    },
    parser::types::{ExecutableDocument, Selection},
};
use rand::RngExt;
use service::request_log;
use std::{
    sync::Arc,
    time::{Duration, Instant},
};
use tokio::sync::Mutex;

fn mask_password_entry(key: &str, value: &mut async_graphql::Value) {
    if key == "password" {
        *value = "****".into();
    } else {
        mask_passwords(value);
    }
}

fn mask_passwords(value: &mut async_graphql::Value) {
    if let async_graphql::Value::Object(map) = value {
        for (key, value) in map.iter_mut() {
            mask_password_entry(key.as_str(), value);
        }
    }
}

pub struct GraphQLRequestLogger;

impl ExtensionFactory for GraphQLRequestLogger {
    fn create(&self) -> Arc<dyn Extension> {
        Arc::new(LoggerExtension {})
    }
}

struct LoggerExtension {}

#[derive(Debug, Clone)]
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
                duration: None,
            })),
        }
    }

    /// Logs the request's duration line, once the response has been serialised to `response_size`
    /// bytes, so production logs (which run at info) can be used to find slow and frequently-run
    /// operations. Names the operation, so a slow line can be read without finding its request
    /// line, but not the root fields or variables: busy central servers rotate their logs within
    /// days. Adds the signed-in user's id, when the request checked a session, so load can be put
    /// down to users. Requests that fail to parse or validate get no duration line.
    ///
    /// `JSON` is the response as the server built it, before compression: how much it had to
    /// produce. It is a different measure from the request log's `SENT`, the compressed bytes that
    /// went over the network, which this line can't know: `Duration` stops before sending.
    pub async fn log_duration(&self, response_size: Option<usize>) {
        let info = self.inner.lock().await;
        let Some(duration) = info.duration else {
            return;
        };
        let operation = info.operation.as_deref().unwrap_or("query");
        let size = response_size
            .map(|size| format!(" JSON: {size}B"))
            .unwrap_or_default();
        let user = request_log::current_caller()
            .and_then(|caller| caller.user_id)
            .map(|user_id| format!(" User: {user_id}"))
            .unwrap_or_default();
        // One decimal so the many sub-millisecond queries don't all log as 0ms
        log::info!(target: "gql_logger",
                   "[QueryID: {}] {operation} Duration: {:.1}ms{size}{user}",
                   info.id,
                   duration.as_secs_f64() * 1000.0
        );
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
    /// when the client didn't name it. Set while parsing, and again by `execute` when the
    /// request names one of several operations.
    operation: Option<String>,
    /// Server work only: from when the handler gets the request (body already read) to the end
    /// of execution, so not serialising, compressing or sending the response. Set by `execute`.
    duration: Option<Duration>,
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

            let mut variables = variables.clone();
            for (key, value) in variables.iter_mut() {
                mask_password_entry(key.as_str(), value);
            }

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

            log::trace!(target: "gql_logger", "[QueryID: {}] Full request: {}", info.id, ctx.stringify_execute_doc(&document, &variables));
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
            let mut info = info.inner.lock().await;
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
            // Logged by `QueryLogInfo::log_duration` once the response size is known
            info.duration = Some(info.start.elapsed());
            if let Some(operation_name) = operation_name {
                info.operation = Some(operation_name.to_string());
            }
            log::debug!(target: "gql_logger",
                        "[QueryID: {query_id}] Response: {}",
                        resp.data
            );
        }

        resp
    }
}

#[cfg(test)]
mod test {
    use std::sync::Mutex;

    use async_graphql::{EmptyMutation, EmptySubscription, Object, Request, Schema};
    use service::request_log::{self, RequestLogFields};

    use super::{GraphQLRequestLogger, QueryLogInfo};

    static GQL_LOG: Mutex<Vec<String>> = Mutex::new(Vec::new());

    struct CaptureGqlLog;
    impl log::Log for CaptureGqlLog {
        fn enabled(&self, metadata: &log::Metadata) -> bool {
            metadata.target() == "gql_logger" && metadata.level() <= log::Level::Info
        }
        fn log(&self, record: &log::Record) {
            if self.enabled(record.metadata()) {
                GQL_LOG.lock().unwrap().push(record.args().to_string());
            }
        }
        fn flush(&self) {}
    }

    struct Query;

    #[Object]
    impl Query {
        /// Checks a session, as resolvers do through `validate_auth`
        async fn signed_in(&self) -> bool {
            request_log::record_user("user_a");
            true
        }

        async fn public(&self) -> bool {
            true
        }
    }

    /// The duration line logged for `query`, given the response came to `size` bytes
    async fn duration_line(query: &str, size: usize) -> String {
        let schema = Schema::build(Query, EmptyMutation, EmptySubscription)
            .extension(GraphQLRequestLogger)
            .finish();
        let log_info = QueryLogInfo::new();
        let id = log_info.inner.lock().await.id;

        request_log::scope(RequestLogFields::default(), async {
            schema
                .execute(Request::new(query).data(log_info.clone()))
                .await;
            log_info.log_duration(Some(size)).await;
        })
        .await;

        let prefix = format!("[QueryID: {id}] ");
        let lines = GQL_LOG.lock().unwrap();
        let matching: Vec<_> = lines
            .iter()
            .filter(|l| l.starts_with(&prefix) && l.contains(" Duration: "))
            .collect();
        assert_eq!(matching.len(), 1, "one duration line in {lines:?}");
        matching[0].strip_prefix(&prefix).unwrap().to_string()
    }

    /// #3385: the duration line names the user whose session the request used, and says how big
    /// the response JSON was, so load can be put down to users and big responses
    #[actix_rt::test]
    async fn duration_line_names_the_user_and_response_size() {
        // nextest runs each test in its own process, so this is the only logger
        let _ = log::set_logger(&CaptureGqlLog);
        log::set_max_level(log::LevelFilter::Info);

        let line = duration_line("query me { signedIn }", 1234).await;
        assert!(line.starts_with("me Duration: "), "{line}");
        assert!(line.ends_with("ms JSON: 1234B User: user_a"), "{line}");

        let line = duration_line("{ public }", 56).await;
        assert!(line.starts_with("query Duration: "), "{line}");
        assert!(line.ends_with("ms JSON: 56B"), "{line}");
    }
}
