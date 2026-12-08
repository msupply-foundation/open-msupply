//! Health Supply Hub (HSH): the central server's connection to it, and a client for its API
//! (spec/procurement/hsh/).

use std::fmt;

use repository::{RepositoryError, StorageConnection};

use crate::{service_provider::ServiceProvider, sync::CentralServerConfig};
use settings::REDACTED;

pub mod check;
pub mod client;
pub mod download;
pub mod settings;
pub mod suppliers;
pub mod types;
pub mod upload;

#[cfg(test)]
mod check_test;
#[cfg(test)]
mod download_test;
#[cfg(test)]
mod test;
#[cfg(test)]
mod upload_test;

pub use check::{
    CheckTenderOnHshError, HshTenderCheck, HshTenderFound, HshTenderState, check_tender_on_hsh,
};
pub use client::{HshClient, HshError};
pub use download::{
    DownloadHshQuotesError, HshNotLoaded, HshQuotesDownload, download_hsh_quotes,
    hsh_download_not_loaded,
};
pub use settings::{
    DEFAULT_HSH_URL, HshSettings, get_hsh_settings, is_central_server_connected_to_hsh,
};
pub use suppliers::suppliers_by_hsh_id;
pub use upload::{HshUploadStep, UploadTenderToHshError, upload_tender_to_hsh};

/// The saved connection as the set-up page shows it. The password is never sent back.
#[derive(Debug, Clone, PartialEq)]
pub struct HshConnection {
    pub is_enabled: bool,
    /// HSH's address: the live HSH when none is saved
    pub url: String,
    pub username: String,
    /// Whether tenders can use HSH (see `is_central_server_connected_to_hsh`)
    pub is_connected: bool,
    /// The HSH organisation the user belonged to when the connection was last saved turned on.
    /// None for a connection saved before it was kept, or never saved turned on.
    pub organisation_name: Option<String>,
}

impl Default for HshConnection {
    fn default() -> Self {
        HshConnection {
            is_enabled: false,
            url: DEFAULT_HSH_URL.to_string(),
            username: String::new(),
            is_connected: false,
            organisation_name: None,
        }
    }
}

pub fn get_hsh_connection(
    connection: &StorageConnection,
) -> Result<HshConnection, RepositoryError> {
    let settings = get_hsh_settings(connection)?.unwrap_or_default();
    Ok(HshConnection {
        is_enabled: settings.is_enabled,
        url: settings.address().to_string(),
        username: settings.username.clone(),
        is_connected: is_central_server_connected_to_hsh(connection)?,
        organisation_name: settings.organisation_name.clone(),
    })
}

/// The details a user enters on the set-up page. A blank address is the live HSH's. The
/// password is entered for every save turned on and every test, as the sync settings' is: the
/// saved one is never sent back, so it can't stand in.
#[derive(Clone, PartialEq, Default)]
pub struct HshSettingsInput {
    pub is_enabled: bool,
    pub url: String,
    pub username: String,
    pub password: String,
}

/// Hand-written so the password never reaches a log through `{:?}`
impl fmt::Debug for HshSettingsInput {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("HshSettingsInput")
            .field("is_enabled", &self.is_enabled)
            .field("url", &self.url)
            .field("username", &self.username)
            .field("password", &REDACTED)
            .finish()
    }
}

#[derive(Debug, PartialEq)]
pub enum UpdateHshSettingsError {
    /// HSH is set up on the central server only, where tenders are run
    NotACentralServer,
    /// The address isn't a plain https web address (http only for this computer)
    InvalidUrl,
    /// Saving the connection turned on needs the user name and password
    MissingDetails,
    /// Signing in with the details failed: unreachable, refused, no organisation, or not an
    /// integration user
    Hsh(HshError),
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for UpdateHshSettingsError {
    fn from(error: RepositoryError) -> Self {
        UpdateHshSettingsError::DatabaseError(error)
    }
}

fn settings_from_input(input: HshSettingsInput) -> HshSettings {
    let settings = HshSettings {
        is_enabled: input.is_enabled,
        url: input.url,
        username: input.username.trim().to_string(),
        password: input.password,
        organisation_id: None,
        organisation_name: None,
    };
    HshSettings {
        url: settings.address().to_string(),
        ..settings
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

/// Saves the connection.
///
/// Turned on, it signs in to HSH first, as "Test connection" does, and saves only details HSH
/// accepts for an integration user, keeping the user's organisation with them.
///
/// Turned off, it doesn't sign in. While the address and user name are unchanged, a blank
/// password keeps the saved one and the organisation is kept too. Once either changes, both
/// are dropped, so a password is never kept for another address or user.
pub async fn update_hsh_settings(
    service_provider: &ServiceProvider,
    input: HshSettingsInput,
) -> Result<HshConnection, UpdateHshSettingsError> {
    if !CentralServerConfig::is_central_server() {
        return Err(UpdateHshSettingsError::NotACentralServer);
    }
    let settings = settings_from_input(input);
    if !is_valid_url(&settings.url) {
        return Err(UpdateHshSettingsError::InvalidUrl);
    }
    let settings = if settings.is_enabled {
        if !settings.is_complete() {
            return Err(UpdateHshSettingsError::MissingDetails);
        }
        let signed_in = sign_in(settings.clone())
            .await
            .map_err(UpdateHshSettingsError::Hsh)?;
        HshSettings {
            organisation_id: Some(signed_in.organisation.id),
            organisation_name: Some(signed_in.organisation.name),
            ..settings
        }
    } else {
        let saved = get_hsh_settings(&service_provider.connection()?)?.unwrap_or_default();
        let same_user = saved.address() == settings.url && saved.username == settings.username;
        HshSettings {
            password: match settings.password.is_empty() && same_user {
                true => saved.password,
                false => settings.password,
            },
            organisation_id: saved.organisation_id.filter(|_| same_user),
            organisation_name: saved.organisation_name.filter(|_| same_user),
            ..settings
        }
    };
    let connection = service_provider.connection()?;
    settings::set_hsh_settings(&connection, &settings)?;
    Ok(get_hsh_connection(&connection)?)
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

/// The details to test, checked. Testing needs the user name and password; a blank address is
/// the live HSH's.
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
    sign_in(settings).await.map_err(TestHshConnectionError::Hsh)
}

/// Signs in, and checks the user is an integration user of an organisation
async fn sign_in(settings: HshSettings) -> Result<types::HshConnectionTest, HshError> {
    HshClient::new(settings)?.test_connection().await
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
