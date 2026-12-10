use async_graphql::{
    Response, ServerError, ServerResult, ValidationResult, Variables,
    extensions::{
        Extension, ExtensionContext, ExtensionFactory, NextExecute, NextParseQuery, NextValidation,
    },
    parser::types::{ExecutableDocument, Selection},
};
use rand::RngExt;
use std::{sync::Arc, time::Instant};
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
