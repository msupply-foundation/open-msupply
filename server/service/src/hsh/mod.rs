//! Health Supply Hub (HSH): the central server's connection to it, and a client for its API
//! (spec/procurement/hsh/).

use std::fmt;

use repository::{RepositoryError, StorageConnection};

use crate::sync::CentralServerConfig;
use settings::REDACTED;

pub mod client;
pub mod settings;
pub mod suppliers;
pub mod types;

#[cfg(test)]
mod test;

pub use client::{HshClient, HshError};
pub use settings::{HshSettings, get_hsh_settings, is_central_server_connected_to_hsh};
pub use suppliers::suppliers_by_hsh_id;

/// The saved connection as the set-up page shows it. The password is never sent back.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct HshConnection {
    pub is_enabled: bool,
    pub url: String,
    pub username: String,
    pub has_password: bool,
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
        has_password: !settings.password.is_empty(),
        is_connected: is_central_server_connected_to_hsh(connection)?,
    })
}

/// The details a user enters on the set-up page. No password keeps the saved one.
#[derive(Clone, PartialEq, Default)]
pub struct HshSettingsInput {
    pub is_enabled: bool,
    pub url: String,
    pub username: String,
    pub password: Option<String>,
}

/// Hand-written so the password never reaches a log through `{:?}`
impl fmt::Debug for HshSettingsInput {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("HshSettingsInput")
            .field("is_enabled", &self.is_enabled)
            .field("url", &self.url)
            .field("username", &self.username)
            .field("password", &self.password.as_ref().map(|_| REDACTED))
            .finish()
    }
}

#[derive(Debug, PartialEq)]
pub enum UpdateHshSettingsError {
    /// HSH is set up on the central server only, where tenders are run
    NotACentralServer,
    /// The address isn't an http or https web address
    InvalidUrl,
    /// Turning the connection on needs the address, user name and password
    MissingDetails,
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for UpdateHshSettingsError {
    fn from(error: RepositoryError) -> Self {
        UpdateHshSettingsError::DatabaseError(error)
    }
}

/// The input, with the saved password in place of a missing one. The saved password stands in
/// only while the address and user name are the saved ones, so it is never sent to another
/// address or tried for another user; changing either needs the password again.
fn settings_from_input(
    connection: &StorageConnection,
    input: HshSettingsInput,
) -> Result<HshSettings, RepositoryError> {
    let url = input.url.trim().trim_end_matches('/').to_string();
    let username = input.username.trim().to_string();
    let password = match input.password {
        Some(password) => password,
        None => get_hsh_settings(connection)?
            .filter(|saved| saved.url == url && saved.username == username)
            .map(|saved| saved.password)
            .unwrap_or_default(),
    };
    Ok(HshSettings {
        is_enabled: input.is_enabled,
        url,
        username,
        password,
    })
}

fn is_valid_url(url: &str) -> bool {
    url::Url::parse(url)
        .map(|url| matches!(url.scheme(), "http" | "https") && url.host().is_some())
        .unwrap_or(false)
}

/// Saves the connection. It doesn't sign in to HSH: "Test connection" does that.
pub fn update_hsh_settings(
    connection: &StorageConnection,
    input: HshSettingsInput,
) -> Result<HshConnection, UpdateHshSettingsError> {
    if !CentralServerConfig::is_central_server() {
        return Err(UpdateHshSettingsError::NotACentralServer);
    }
    let settings = settings_from_input(connection, input)?;
    if !settings.url.is_empty() && !is_valid_url(&settings.url) {
        return Err(UpdateHshSettingsError::InvalidUrl);
    }
    if settings.is_enabled && !settings.is_complete() {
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

/// The details to test: the input, with the saved password in place of a missing one. Read
/// before the test, so no database connection is held while HSH answers.
pub fn hsh_settings_to_test(
    connection: &StorageConnection,
    input: HshSettingsInput,
) -> Result<HshSettings, TestHshConnectionError> {
    if !CentralServerConfig::is_central_server() {
        return Err(TestHshConnectionError::NotACentralServer);
    }
    let settings = settings_from_input(connection, input)?;
    if settings.url.is_empty() || settings.username.is_empty() || settings.password.is_empty() {
        return Err(TestHshConnectionError::MissingDetails);
    }
    if !is_valid_url(&settings.url) {
        return Err(TestHshConnectionError::InvalidUrl);
    }
    Ok(settings)
}

/// Signs in to HSH with the given details, saved or not, and returns the HSH user and its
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
