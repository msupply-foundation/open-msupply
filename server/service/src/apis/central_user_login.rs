use std::time::Duration;

use reqwest::{StatusCode, Url, header::HeaderMap};
use serde::{Deserialize, Serialize};

const CONNECTION_TIMEOUT_SEC: u64 = 10;
const REQUEST_TIMEOUT_SEC: u64 = 10;

#[derive(Debug)]
pub enum CentralUserLoginError {
    /// Central responded that the credentials are wrong (HTTP 401).
    InvalidCredentials,
    /// Anything else — network failure, 4xx/5xx other than 401, etc.
    /// The caller should fall back to local hash verification.
    Unreachable(String),
}

/// Request body for `POST /central/user/login`. Shared between the reqwest
/// client below and the actix handler on the central server side so the wire
/// shape only has to be defined once.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserLoginInput {
    pub username: String,
    pub password: String,
}

/// POSTs to `{central_server_url}/central/user/login`.
///
/// `Ok(())` means credentials are valid; `Err` distinguishes "central said no"
/// from "couldn't ask central." The verdict is carried by the HTTP status
/// alone — the response body is ignored.
///
/// `site_headers` are the site's sync v7 auth headers, when it has them. Central
/// doesn't need them to check the user; it uses them to name the site in its
/// request log. They go to the same server sync sends them to.
pub async fn central_user_login(
    central_server_url: &str,
    username: &str,
    password: &str,
    site_headers: Option<HeaderMap>,
) -> Result<(), CentralUserLoginError> {
    let url = Url::parse(central_server_url)
        .and_then(|u| u.join("/central/user/login"))
        .map_err(|e| CentralUserLoginError::Unreachable(format!("invalid central url: {e}")))?;

    let client = util::https_client_builder()
        .connect_timeout(Duration::from_secs(CONNECTION_TIMEOUT_SEC))
        .timeout(Duration::from_secs(REQUEST_TIMEOUT_SEC))
        .build()
        .map_err(|e| CentralUserLoginError::Unreachable(format!("client build failed: {e:?}")))?;

    let mut request = client.post(url);
    if let Some(site_headers) = site_headers {
        request = request.headers(site_headers);
    }
    let response = request
        .json(&UserLoginInput {
            username: username.to_string(),
            password: password.to_string(),
        })
        .send()
        .await
        .map_err(|e| CentralUserLoginError::Unreachable(format!("send failed: {e}")))?;

    match response.status() {
        StatusCode::OK => Ok(()),
        StatusCode::UNAUTHORIZED => Err(CentralUserLoginError::InvalidCredentials),
        other => Err(CentralUserLoginError::Unreachable(format!(
            "unexpected status: {other}"
        ))),
    }
}
