//! Health Supply Hub (HSH): the central server's connection to it, and a client for its API
//! (spec/procurement/hsh/).

use std::fmt;

use repository::{RepositoryError, StorageConnection};

use crate::sync::CentralServerConfig;
use settings::REDACTED;

pub mod check;
pub mod client;
pub mod settings;
pub mod suppliers;
pub mod types;
pub mod upload;

#[cfg(test)]
mod check_test;
#[cfg(test)]
mod test;
#[cfg(test)]
mod upload_test;

pub use check::{
    CheckTenderOnHshError, HshTenderCheck, HshTenderFound, HshTenderState, check_tender_on_hsh,
};
pub use client::{HshClient, HshError};
pub use settings::{HshSettings, get_hsh_settings, is_central_server_connected_to_hsh};
pub use suppliers::suppliers_by_hsh_id;
pub use upload::{UploadTenderToHshError, upload_tender_to_hsh};

/// The saved connection as the set-up page shows it. The password is never sent back.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct HshConnection {
    pub is_enabled: bool,
    pub url: String,
    pub username: String,
    /// The address of HSH's web app, blank when it is the same as `url`
    pub web_url: String,
    /// Whether tenders can use HSH (see `is_central_server_connected_to_hsh`)
    pub is_connected: bool,
}

pub fn get_hsh_connection(
    connection: &StorageConnection,
) -> Result<HshConnection, RepositoryError> {
    let settings = get_hsh_settings(connection)?.unwrap_or_default();
    Ok(HshConnection {
        is_enabled: settings.is_enabled,
        url: settings.url.clone(),
        username: settings.username.clone(),
        web_url: settings.web_url.clone(),
        is_connected: is_central_server_connected_to_hsh(connection)?,
    })
}

/// The details a user enters on the set-up page. The password is entered every time, as the
/// sync settings' is: the saved one is never sent back, so it can't stand in.
#[derive(Clone, PartialEq, Default)]
pub struct HshSettingsInput {
    pub is_enabled: bool,
    pub url: String,
    pub username: String,
    pub password: String,
    /// The address of HSH's web app, blank when it is the same as `url`
    pub web_url: String,
}

/// Hand-written so the password never reaches a log through `{:?}`
impl fmt::Debug for HshSettingsInput {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("HshSettingsInput")
            .field("is_enabled", &self.is_enabled)
            .field("url", &self.url)
            .field("username", &self.username)
            .field("password", &REDACTED)
            .field("web_url", &self.web_url)
            .finish()
    }
}

#[derive(Debug, PartialEq)]
pub enum UpdateHshSettingsError {
    /// HSH is set up on the central server only, where tenders are run
    NotACentralServer,
    /// The address isn't a plain https web address (http only for this computer)
    InvalidUrl,
    /// The web address isn't a plain http or https web address
    InvalidWebUrl,
    /// Saving needs the password, and turning the connection on also needs the address and
    /// user name
    MissingDetails,
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for UpdateHshSettingsError {
    fn from(error: RepositoryError) -> Self {
        UpdateHshSettingsError::DatabaseError(error)
    }
}

fn settings_from_input(input: HshSettingsInput) -> HshSettings {
    HshSettings {
        is_enabled: input.is_enabled,
        url: input.url.trim().trim_end_matches('/').to_string(),
        username: input.username.trim().to_string(),
        password: input.password,
        web_url: input.web_url.trim().trim_end_matches('/').to_string(),
    }
}

/// An http or https address with a host and nothing after the path. Plain http sends the
/// password unencrypted, so it is only for an HSH on this computer.
fn is_valid_url(url: &str) -> bool {
    let Ok(url) = url::Url::parse(url) else {
        return false;
    };
    let is_local = matches!(
        url.host(),
        Some(url::Host::Domain("localhost"))
            | Some(url::Host::Ipv4(std::net::Ipv4Addr::LOCALHOST))
            | Some(url::Host::Ipv6(std::net::Ipv6Addr::LOCALHOST))
    );
    let is_secure = match url.scheme() {
        "https" => true,
        "http" => is_local,
        _ => false,
    };
    is_secure
        && url.host().is_some()
        && url.username().is_empty()
        && url.password().is_none()
        && url.query().is_none()
        && url.fragment().is_none()
}

/// An http or https address with a host and nothing after the path. The web address is only
/// opened in the user's browser, and carries no password, so plain http is allowed anywhere.
fn is_valid_web_url(url: &str) -> bool {
    let Ok(url) = url::Url::parse(url) else {
        return false;
    };
    matches!(url.scheme(), "http" | "https")
        && url.host().is_some()
        && url.username().is_empty()
        && url.password().is_none()
        && url.query().is_none()
        && url.fragment().is_none()
}

/// Saves the connection. It doesn't sign in to HSH: "Test connection" does that.
pub fn update_hsh_settings(
    connection: &StorageConnection,
    input: HshSettingsInput,
) -> Result<HshConnection, UpdateHshSettingsError> {
    if !CentralServerConfig::is_central_server() {
        return Err(UpdateHshSettingsError::NotACentralServer);
    }
    let settings = settings_from_input(input);
    if !settings.url.is_empty() && !is_valid_url(&settings.url) {
        return Err(UpdateHshSettingsError::InvalidUrl);
    }
    if !settings.web_url.is_empty() && !is_valid_web_url(&settings.web_url) {
        return Err(UpdateHshSettingsError::InvalidWebUrl);
    }
    if settings.password.is_empty() || (settings.is_enabled && !settings.is_complete()) {
        return Err(UpdateHshSettingsError::MissingDetails);
    }
    settings::set_hsh_settings(connection, &settings)?;
    Ok(get_hsh_connection(connection)?)
}

#[derive(Debug, PartialEq)]
pub enum TestHshConnectionError {
    NotACentralServer,
    InvalidUrl,
    MissingDetails,
    /// Signing in or reading the user failed: unreachable, refused, or no organisation
    Hsh(HshError),
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for TestHshConnectionError {
    fn from(error: RepositoryError) -> Self {
        TestHshConnectionError::DatabaseError(error)
    }
}

/// The details to test, checked. Testing needs the address, user name and password.
pub fn hsh_settings_to_test(
    input: HshSettingsInput,
) -> Result<HshSettings, TestHshConnectionError> {
    if !CentralServerConfig::is_central_server() {
        return Err(TestHshConnectionError::NotACentralServer);
    }
    let settings = settings_from_input(input);
    if !settings.is_complete() {
        return Err(TestHshConnectionError::MissingDetails);
    }
    if !is_valid_url(&settings.url) {
        return Err(TestHshConnectionError::InvalidUrl);
    }
    Ok(settings)
}

/// Signs in to HSH with the given details, and returns the HSH user and its
/// organisation. Saves nothing.
pub async fn test_hsh_connection(
    settings: HshSettings,
) -> Result<types::HshConnectionTest, TestHshConnectionError> {
    let client = HshClient::new(settings).map_err(TestHshConnectionError::Hsh)?;
    client
        .test_connection()
        .await
        .map_err(TestHshConnectionError::Hsh)
}

/// A client signed in with the saved connection, when the server is connected to HSH
pub fn connected_hsh_client(
    connection: &StorageConnection,
) -> Result<Option<HshClient>, RepositoryError> {
    if !is_central_server_connected_to_hsh(connection)? {
        return Ok(None);
    }
    let Some(settings) = get_hsh_settings(connection)? else {
        return Ok(None);
    };
    Ok(HshClient::new(settings).ok())
}
