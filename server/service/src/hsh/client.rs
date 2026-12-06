//! A client for Health Supply Hub's GraphQL API, signed in as the central server's HSH user
//! (spec/procurement/hsh/rules.md, "Connecting to HSH"). It makes the calls legacy mSupply (4D)
//! makes (its `HSH_*` methods), against HSH's current schema.

use std::time::Duration;

use reqwest::{StatusCode, header::AUTHORIZATION};
use serde::{Deserialize, de::DeserializeOwned};
use serde_json::{Value, json};
use tokio::sync::Mutex;

use super::{settings::HshSettings, types::*};

/// The most rows HSH is asked for in one page, as 4D asks
pub const HSH_PAGE_SIZE: u32 = 256;
const TIMEOUT: Duration = Duration::from_secs(60);
/// So an address nothing answers at fails quickly, rather than after the full timeout
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);

const TENDER_REQUEST_FRAGMENT: &str = include_str!("operations/tender_request_fragment.graphql");
const ORGANISATION_FRAGMENT: &str = include_str!("operations/organisation_fragment.graphql");
const AUTHENTICATE: &str = include_str!("operations/authenticate.graphql");
const ME: &str = include_str!("operations/me.graphql");
const INSERT_TENDER_REQUEST: &str = include_str!("operations/insert_tender_request.graphql");
const INSERT_TENDER_REQUEST_LINE: &str =
    include_str!("operations/insert_tender_request_line.graphql");
const INVITE_SUPPLIER: &str = include_str!("operations/invite_supplier.graphql");
const UPDATE_TENDER_REQUEST: &str = include_str!("operations/update_tender_request.graphql");
const TENDER_REQUESTS: &str = include_str!("operations/tender_requests.graphql");
const QUOTES: &str = include_str!("operations/quotes.graphql");
const QUOTE_LINES: &str = include_str!("operations/quote_lines.graphql");
const QUOTE_SUMMARY: &str = include_str!("operations/quote_summary.graphql");
const ORGANISATIONS_BY_TENDER_REQUEST: &str =
    include_str!("operations/organisations_by_tender_request.graphql");
const SEARCH_SUPPLIERS: &str = include_str!("operations/search_suppliers.graphql");
const TENDER_REQUEST_UPLOADS: &str = include_str!("operations/tender_request_uploads.graphql");
const QUOTE_UPLOADS: &str = include_str!("operations/quote_uploads.graphql");

#[derive(Debug, Clone, PartialEq)]
pub enum HshError {
    /// Nothing answered at the address, it redirected elsewhere, or it answered with an error
    /// of its own, such as HSH being down behind a proxy
    CannotReach(String),
    /// HSH refused the user name and password
    InvalidCredentials(String),
    /// The HSH user belongs to no organisation, so it can't act as a purchaser
    NoOrganisation,
    /// The HSH user isn't its organisation's integration user, such as a person's own account
    NotIntegrationUser,
    /// HSH refused the request. `details` is HSH's code for why, such as
    /// `TenderRequestAlreadyExists`, when it gives one.
    Rejected {
        message: String,
        details: Option<String>,
    },
    /// Something answered at the address, but not as HSH's API does: a web page, nothing at
    /// that path, or JSON without HSH's fields
    UnexpectedResponse(String),
}

impl HshError {
    /// HSH's code for why it refused a request
    pub fn details(&self) -> Option<&str> {
        match self {
            HshError::Rejected { details, .. } => details.as_deref(),
            _ => None,
        }
    }
}

impl std::fmt::Display for HshError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            HshError::CannotReach(reason) => {
                write!(f, "Health Supply Hub can't be reached: {reason}")
            }
            HshError::InvalidCredentials(reason) => {
                write!(f, "Health Supply Hub refused the sign-in: {reason}")
            }
            HshError::NoOrganisation => {
                write!(f, "The Health Supply Hub user belongs to no organisation")
            }
            HshError::NotIntegrationUser => {
                write!(f, "The Health Supply Hub user isn't an integration user")
            }
            HshError::Rejected { message, details } => match details {
                Some(details) => write!(
                    f,
                    "Health Supply Hub refused the request: {message} ({details})"
                ),
                None => write!(f, "Health Supply Hub refused the request: {message}"),
            },
            HshError::UnexpectedResponse(reason) => {
                write!(f, "Health Supply Hub sent an unexpected response: {reason}")
            }
        }
    }
}

#[derive(Deserialize)]
struct GraphqlResponse {
    data: Option<Value>,
    errors: Option<Vec<GraphqlError>>,
}

#[derive(Deserialize)]
struct GraphqlError {
    message: String,
    extensions: Option<Value>,
}

impl From<GraphqlError> for HshError {
    fn from(error: GraphqlError) -> Self {
        let details = error
            .extensions
            .as_ref()
            .and_then(|extensions| extensions.get("details"))
            .and_then(Value::as_str)
            .map(str::to_string);
        HshError::Rejected {
            message: error.message,
            details,
        }
    }
}

pub struct HshClient {
    http: reqwest::Client,
    settings: HshSettings,
    /// The bearer token from the last sign-in, reused until HSH says it has expired
    token: Mutex<Option<String>>,
}

impl HshClient {
    pub fn new(settings: HshSettings) -> Result<Self, HshError> {
        // Redirects aren't followed: on a 307 or 308 the sign-in, with its password, would be
        // sent again to wherever HSH's address points
        let http = util::https_client_builder()
            .connect_timeout(CONNECT_TIMEOUT)
            .timeout(TIMEOUT)
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map_err(|error| HshError::CannotReach(error.to_string()))?;
        Ok(HshClient {
            http,
            settings,
            token: Mutex::new(None),
        })
    }

    async fn post(
        &self,
        query: &str,
        variables: Value,
        token: Option<&str>,
    ) -> Result<GraphqlResponse, HshError> {
        let mut request = self
            .http
            .post(self.settings.graphql_url())
            .json(&json!({ "query": query, "variables": variables }));
        if let Some(token) = token {
            request = request.header(AUTHORIZATION, format!("Bearer {token}"));
        }
        let response = request
            .send()
            .await
            .map_err(|error| HshError::CannotReach(error.to_string()))?;
        let status = response.status();
        // Nothing at that path, or a path that takes no POST (a web server serving pages), means
        // the address is wrong rather than HSH being down
        if status == StatusCode::NOT_FOUND || status == StatusCode::METHOD_NOT_ALLOWED {
            return Err(HshError::UnexpectedResponse(format!(
                "HTTP status {status}"
            )));
        }
        if !status.is_success() {
            return Err(HshError::CannotReach(format!("HTTP status {status}")));
        }
        let body = response
            .bytes()
            .await
            .map_err(|error| HshError::CannotReach(error.to_string()))?;
        // A 200 that isn't JSON is a web page, such as HSH's web app, not its API
        serde_json::from_slice::<GraphqlResponse>(&body).map_err(|error| {
            HshError::UnexpectedResponse(format!("not a GraphQL response: {error}"))
        })
    }

    /// Signs in with the saved user name and password, and keeps the token for later calls
    pub async fn authenticate(&self) -> Result<String, HshError> {
        let variables = json!({
            "username": self.settings.username,
            "password": self.settings.password,
        });
        let response = self.post(AUTHENTICATE, variables, None).await?;
        if let Some(error) = response.errors.and_then(|errors| errors.into_iter().next()) {
            return Err(error.into());
        }
        let result = response
            .data
            .as_ref()
            .and_then(|data| data.get("authToken"))
            .ok_or_else(|| HshError::UnexpectedResponse("no authToken".to_string()))?;
        if let Some(token) = result.get("token").and_then(Value::as_str) {
            *self.token.lock().await = Some(token.to_string());
            return Ok(token.to_string());
        }
        let reason = result
            .pointer("/error/description")
            .and_then(Value::as_str)
            .unwrap_or("no reason given");
        Err(HshError::InvalidCredentials(reason.to_string()))
    }

    /// Runs a query as the signed-in user, signing in first if needed, and once more if HSH
    /// says the token has expired (as 4D's `HSH_gqlRequest` does). Returns `data`.
    async fn request(&self, query: &str, variables: Value) -> Result<Value, HshError> {
        let saved_token = self.token.lock().await.clone();
        let token = match saved_token {
            Some(token) => token,
            None => self.authenticate().await?,
        };
        let mut response = self.post(query, variables.clone(), Some(&token)).await?;
        if is_unauthenticated(&response) {
            let token = self.authenticate().await?;
            response = self.post(query, variables, Some(&token)).await?;
        }
        if let Some(error) = response.errors.and_then(|errors| errors.into_iter().next()) {
            return Err(error.into());
        }
        response
            .data
            .ok_or_else(|| HshError::UnexpectedResponse("no data".to_string()))
    }

    /// Runs a query and reads the value at `field` of its data
    async fn request_field<T: DeserializeOwned>(
        &self,
        query: &str,
        variables: Value,
        field: &str,
    ) -> Result<T, HshError> {
        let mut data = self.request(query, variables).await?;
        let value = data
            .get_mut(field)
            .map(Value::take)
            .ok_or_else(|| HshError::UnexpectedResponse(format!("no {field}")))?;
        serde_json::from_value(value)
            .map_err(|error| HshError::UnexpectedResponse(format!("{field}: {error}")))
    }

    /// The HSH user open mSupply signs in as
    pub async fn me(&self) -> Result<HshUser, HshError> {
        self.request_field(ME, json!({}), "me").await
    }

    /// The organisation open mSupply acts for on HSH: the HSH user's own
    pub async fn organisation(&self) -> Result<HshOrganisationRef, HshError> {
        self.me()
            .await?
            .organisation
            .ok_or(HshError::NoOrganisation)
    }

    /// Signs in and reads who HSH says the user is. A connection is good when this succeeds: the
    /// user is its organisation's integration user.
    pub async fn test_connection(&self) -> Result<HshConnectionTest, HshError> {
        self.authenticate().await?;
        let user = self.me().await?;
        let is_integration_user = user.is_integration_user();
        let organisation = user.organisation.ok_or(HshError::NoOrganisation)?;
        if !is_integration_user {
            return Err(HshError::NotIntegrationUser);
        }
        Ok(HshConnectionTest {
            username: user.username,
            display_name: user.display_name,
            organisation,
        })
    }

    /// Creates the tender request, as a draft only the organisation sees
    pub async fn insert_tender_request(
        &self,
        input: &HshInsertTenderRequest,
    ) -> Result<HshTenderRequest, HshError> {
        let query = format!("{INSERT_TENDER_REQUEST}\n{TENDER_REQUEST_FRAGMENT}");
        self.request_field(&query, json!({ "input": input }), "insertTenderRequest")
            .await
    }

    pub async fn insert_tender_request_line(
        &self,
        input: &HshInsertTenderRequestLine,
    ) -> Result<String, HshError> {
        let line: Value = self
            .request_field(
                INSERT_TENDER_REQUEST_LINE,
                json!({ "input": input }),
                "insertTenderRequestLine",
            )
            .await?;
        id_of(&line)
    }

    /// Invites a supplier, by its HSH organisation id, to the tender request
    pub async fn invite_supplier(
        &self,
        tender_request_id: &str,
        organisation_id: &str,
    ) -> Result<String, HshError> {
        let invite: Value = self
            .request_field(
                INVITE_SUPPLIER,
                json!({
                    "tenderRequestId": tender_request_id,
                    "invitedOrganisationId": organisation_id,
                }),
                "inviteSupplier",
            )
            .await?;
        id_of(&invite)
    }

    pub async fn update_tender_request(
        &self,
        input: &HshUpdateTenderRequest,
    ) -> Result<HshTenderRequest, HshError> {
        let query = format!("{UPDATE_TENDER_REQUEST}\n{TENDER_REQUEST_FRAGMENT}");
        self.request_field(&query, json!({ "input": input }), "updateTenderRequest")
            .await
    }

    /// Publishes the tender request with its workflow, as HSH's own Publish Tender button does,
    /// so suppliers can see it and invited ones are emailed. 4D's `HSH_publishTenderRequest`
    /// does the same.
    pub async fn publish_tender_request(
        &self,
        id: &str,
        workflow_type: HshWorkflowTypeInput,
    ) -> Result<HshTenderRequest, HshError> {
        self.update_tender_request(&HshUpdateTenderRequest {
            id: id.to_string(),
            status: Some(HshTenderRequestStatusInput::Open),
            workflow_type: Some(workflow_type),
            ..Default::default()
        })
        .await
    }

    /// The organisation's tender request with this id, if HSH has it
    pub async fn tender_request(
        &self,
        organisation_id: &str,
        tender_request_id: &str,
    ) -> Result<Option<HshTenderRequest>, HshError> {
        let query = format!("{TENDER_REQUESTS}\n{TENDER_REQUEST_FRAGMENT}");
        let connector: HshConnector<HshTenderRequest> = self
            .request_field(
                &query,
                json!({
                    "organisationId": organisation_id,
                    "tenderRequestId": tender_request_id,
                }),
                "tenderRequests",
            )
            .await?;
        Ok(connector.nodes.into_iter().next())
    }

    /// One page of the quotes on the tender request
    pub async fn quotes(
        &self,
        organisation_id: &str,
        tender_request_id: &str,
        first: u32,
        offset: u32,
    ) -> Result<HshConnector<HshQuote>, HshError> {
        self.request_field(
            QUOTES,
            json!({
                "organisationId": organisation_id,
                "tenderRequestId": tender_request_id,
                "first": first,
                "offset": offset,
            }),
            "quotes",
        )
        .await
    }

    /// Every quote on the tender request, page by page
    pub async fn all_quotes(
        &self,
        organisation_id: &str,
        tender_request_id: &str,
    ) -> Result<Vec<HshQuote>, HshError> {
        let mut quotes = Vec::new();
        loop {
            let page = self
                .quotes(
                    organisation_id,
                    tender_request_id,
                    HSH_PAGE_SIZE,
                    quotes.len() as u32,
                )
                .await?;
            let done = page.nodes.is_empty()
                || quotes.len() + page.nodes.len() >= page.total_count as usize;
            quotes.extend(page.nodes);
            if done {
                return Ok(quotes);
            }
        }
    }

    /// One page of the lines of the given quotes
    pub async fn quote_lines(
        &self,
        organisation_id: &str,
        quote_ids: &[String],
        first: u32,
        offset: u32,
    ) -> Result<HshConnector<HshQuoteLine>, HshError> {
        self.request_field(
            QUOTE_LINES,
            json!({
                "organisationId": organisation_id,
                "quoteIds": quote_ids,
                "first": first,
                "offset": offset,
            }),
            "quoteLines",
        )
        .await
    }

    /// Every line of the given quotes, page by page
    pub async fn all_quote_lines(
        &self,
        organisation_id: &str,
        quote_ids: &[String],
    ) -> Result<Vec<HshQuoteLine>, HshError> {
        let mut lines = Vec::new();
        loop {
            let page = self
                .quote_lines(
                    organisation_id,
                    quote_ids,
                    HSH_PAGE_SIZE,
                    lines.len() as u32,
                )
                .await?;
            let done = page.nodes.is_empty()
                || lines.len() + page.nodes.len() >= page.total_count as usize;
            lines.extend(page.nodes);
            if done {
                return Ok(lines);
            }
        }
    }

    /// Each invited supplier's progress on the tender request
    pub async fn quote_summaries(
        &self,
        tender_request_id: &str,
    ) -> Result<Vec<HshQuoteSummary>, HshError> {
        let connector: HshConnector<HshQuoteSummary> = self
            .request_field(
                QUOTE_SUMMARY,
                json!({ "tenderRequestId": tender_request_id }),
                "quoteSummary",
            )
            .await?;
        Ok(connector.nodes)
    }

    /// The suppliers invited to the tender request, and the manufacturers on its quotes
    pub async fn tender_request_organisations(
        &self,
        tender_request_id: &str,
    ) -> Result<HshTenderOrganisations, HshError> {
        let query = format!("{ORGANISATIONS_BY_TENDER_REQUEST}\n{ORGANISATION_FRAGMENT}");
        let result: Value = self
            .request_field(
                &query,
                json!({ "tenderRequestId": tender_request_id }),
                "organisationsByTenderRequest",
            )
            .await?;
        if result.get("__typename").and_then(Value::as_str) == Some("NodeError") {
            let message = result
                .pointer("/error/description")
                .and_then(Value::as_str)
                .unwrap_or("not found")
                .to_string();
            return Err(HshError::Rejected {
                message,
                details: None,
            });
        }
        serde_json::from_value(result).map_err(|error| {
            HshError::UnexpectedResponse(format!("organisationsByTenderRequest: {error}"))
        })
    }

    /// The documents for suppliers already on the tender request
    pub async fn tender_request_uploads(
        &self,
        organisation_id: &str,
        tender_request_id: &str,
    ) -> Result<Vec<HshTenderRequestUpload>, HshError> {
        let connector: HshConnector<HshTenderRequestUpload> = self
            .request_field(
                TENDER_REQUEST_UPLOADS,
                json!({
                    "organisationId": organisation_id,
                    "tenderRequestId": tender_request_id,
                }),
                "tenderRequestUploads",
            )
            .await?;
        Ok(connector.nodes)
    }

    /// Adds a document for suppliers to the tender request, through HSH's file route rather than
    /// its GraphQL. HSH gives the file its own id, and shows `description` with it.
    pub async fn upload_tender_request_file(
        &self,
        tender_request_id: &str,
        file: &HshFile,
    ) -> Result<Vec<HshTenderRequestUpload>, HshError> {
        let url = self.settings.tender_request_files_url(tender_request_id);
        let saved_token = self.token.lock().await.clone();
        let token = match saved_token {
            Some(token) => token,
            None => self.authenticate().await?,
        };
        let mut response = self.post_file(&url, file, &token).await?;
        // HSH answers an expired or unknown token on its file routes with 401
        if response.status() == reqwest::StatusCode::UNAUTHORIZED {
            let token = self.authenticate().await?;
            response = self.post_file(&url, file, &token).await?;
        }
        let status = response.status();
        if !status.is_success() {
            let message = response.text().await.unwrap_or_default();
            let message = match message.trim() {
                "" => format!("HTTP status {status}"),
                message => format!("{message} (HTTP status {status})"),
            };
            return Err(HshError::Rejected {
                message,
                details: None,
            });
        }
        let uploaded: Vec<HshUploadedFile> = response
            .json()
            .await
            .map_err(|error| HshError::UnexpectedResponse(format!("file upload: {error}")))?;
        Ok(uploaded
            .into_iter()
            .map(|file| HshTenderRequestUpload {
                id: file.id,
                file_name: file.filename,
                description: file.name,
            })
            .collect())
    }

    async fn post_file(
        &self,
        url: &str,
        file: &HshFile,
        token: &str,
    ) -> Result<reqwest::Response, HshError> {
        // The bytes are shared, not copied, so a retry after a new sign-in costs nothing more
        let mut part = reqwest::multipart::Part::stream_with_length(
            reqwest::Body::from(file.bytes.clone()),
            file.bytes.len() as u64,
        )
        .file_name(file.file_name.clone());
        if let Some(mime_type) = &file.mime_type {
            part = part
                .mime_str(mime_type)
                .map_err(|error| HshError::UnexpectedResponse(error.to_string()))?;
        }
        // HSH keeps the part's name as the file's description. Percent-encoding is off because
        // reqwest writes a name with a space or accent as `name*=utf-8''…`, which HSH doesn't
        // read, so the name goes out as written inside `name="…"`, as a browser sends it.
        let form = reqwest::multipart::Form::new()
            .percent_encode_noop()
            .part(quoted_part_name(&file.description), part);
        self.http
            .post(url)
            .header(AUTHORIZATION, format!("Bearer {token}"))
            .multipart(form)
            .send()
            .await
            .map_err(|error| HshError::CannotReach(error.to_string()))
    }

    /// The attachments to the tender request's submitted quotes. HSH gives them only once the
    /// tender request has closed.
    pub async fn quote_uploads(
        &self,
        organisation_id: &str,
        tender_request_id: &str,
    ) -> Result<Vec<HshQuoteUpload>, HshError> {
        let connector: HshConnector<HshQuoteUpload> = self
            .request_field(
                QUOTE_UPLOADS,
                json!({
                    "organisationId": organisation_id,
                    "tenderRequestId": tender_request_id,
                }),
                "quoteUploadsByTenderRequestId",
            )
            .await?;
        Ok(connector.nodes)
    }

    /// The file of a supplier's attachment to its quote, through HSH's file route
    pub async fn quote_file(&self, quote_id: &str, file_id: &str) -> Result<Vec<u8>, HshError> {
        let url = self.settings.quote_file_url(quote_id, file_id);
        let saved_token = self.token.lock().await.clone();
        let token = match saved_token {
            Some(token) => token,
            None => self.authenticate().await?,
        };
        let mut response = self.get_file(&url, &token).await?;
        if response.status() == reqwest::StatusCode::UNAUTHORIZED {
            let token = self.authenticate().await?;
            response = self.get_file(&url, &token).await?;
        }
        let status = response.status();
        if !status.is_success() {
            return Err(HshError::Rejected {
                message: format!("HTTP status {status} for a quote attachment"),
                details: None,
            });
        }
        response
            .bytes()
            .await
            .map(|bytes| bytes.to_vec())
            .map_err(|error| HshError::CannotReach(error.to_string()))
    }

    async fn get_file(&self, url: &str, token: &str) -> Result<reqwest::Response, HshError> {
        self.http
            .get(url)
            .header(AUTHORIZATION, format!("Bearer {token}"))
            .send()
            .await
            .map_err(|error| HshError::CannotReach(error.to_string()))
    }

    /// One page of HSH's suppliers whose name, code or details match the search, for linking
    /// a supplier to its HSH organisation
    pub async fn search_suppliers(
        &self,
        search: Option<&str>,
        first: u32,
        offset: u32,
    ) -> Result<HshConnector<HshOrganisation>, HshError> {
        let query = format!("{SEARCH_SUPPLIERS}\n{ORGANISATION_FRAGMENT}");
        self.request_field(
            &query,
            json!({ "search": search, "first": first, "offset": offset }),
            "suppliers",
        )
        .await
    }
}

/// HSH answers a missing, expired or invalid token with an "Unauthenticated" error
fn is_unauthenticated(response: &GraphqlResponse) -> bool {
    response.errors.as_ref().is_some_and(|errors| {
        errors
            .iter()
            .any(|error| error.message.contains("Unauthenticated"))
    })
}

fn id_of(value: &Value) -> Result<String, HshError> {
    value
        .get("id")
        .and_then(Value::as_str)
        .map(str::to_string)
        .ok_or_else(|| HshError::UnexpectedResponse("no id".to_string()))
}

/// A multipart part's name, ready to go out unencoded inside `name="…"`. `\` and `"` are escaped
/// as an RFC quoted string, the way reqwest escapes a file name. A browser percent-encodes `"`
/// instead, but HSH reads its uploads with actix-web, which unescapes a quoted string, so it reads
/// this form back as written, and would keep a browser's `%22` as it is. A line break, which
/// would end the header, is made a space.
fn quoted_part_name(name: &str) -> String {
    name.replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace(['\r', '\n'], " ")
}
