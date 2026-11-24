//! The central server's Health Supply Hub connection settings (spec/procurement/hsh/rules.md,
//! "Connecting to HSH"). Kept in the key value store, which never leaves this server.

use std::fmt;

use repository::{KeyType, KeyValueStoreRepository, RepositoryError, StorageConnection};
use serde::{Deserialize, Serialize};

use crate::sync::CentralServerConfig;

#[derive(Serialize, Deserialize, Clone, PartialEq, Default)]
pub struct HshSettings {
    /// Whether tenders may use HSH. Off keeps the details so the connection can be turned
    /// back on without entering them again.
    pub is_enabled: bool,
    /// HSH's address, without the `/graphql` path
    pub url: String,
    pub username: String,
    pub password: String,
    /// The address of HSH's web app, where a tender's link opens. Blank when it is the same as
    /// `url`, as in every deployed HSH; a development HSH runs its web app on another port.
    /// Missing from settings saved before it was added, which read as blank.
    #[serde(default)]
    pub web_url: String,
}

/// Hand-written so the password never reaches a log through `{:?}`
impl fmt::Debug for HshSettings {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("HshSettings")
            .field("is_enabled", &self.is_enabled)
            .field("url", &self.url)
            .field("username", &self.username)
            .field("password", &REDACTED)
            .field("web_url", &self.web_url)
            .finish()
    }
}

/// What `{:?}` shows in place of a password
pub(crate) const REDACTED: &str = "***";

impl HshSettings {
    /// Every detail needed to sign in is filled in
    pub fn is_complete(&self) -> bool {
        !self.url.trim().is_empty() && !self.username.is_empty() && !self.password.is_empty()
    }

    fn base_url(&self) -> &str {
        self.url.trim().trim_end_matches('/')
    }

    /// The address of HSH's GraphQL API
    pub fn graphql_url(&self) -> String {
        format!("{}/graphql", self.base_url())
    }

    /// HSH's route for a tender request's documents for suppliers
    pub fn tender_request_files_url(&self, tender_request_id: &str) -> String {
        format!(
            "{}/files/tender_requests/{}",
            self.base_url(),
            path_segment(tender_request_id)
        )
    }

    /// The address of HSH's web app: the web address when one is saved, otherwise HSH's
    /// address, as a deployed HSH serves its web app and its API at one address
    fn web_base_url(&self) -> &str {
        let web_url = self.web_url.trim().trim_end_matches('/');
        if web_url.is_empty() {
            self.base_url()
        } else {
            web_url
        }
    }

    /// The purchaser's page for a tender request on HSH's web app, the route HSH's own emails
    /// link to
    pub fn tender_request_page_url(&self, tender_request_id: &str) -> String {
        format!(
            "{}/tenders/{}",
            self.web_base_url(),
            path_segment(tender_request_id)
        )
    }
}

/// An id made safe to put in an address's path
fn path_segment(id: &str) -> String {
    url::form_urlencoded::byte_serialize(id.as_bytes()).collect()
}

pub fn get_hsh_settings(
    connection: &StorageConnection,
) -> Result<Option<HshSettings>, RepositoryError> {
    let stored = KeyValueStoreRepository::new(connection).get_string(KeyType::SettingsHsh)?;
    // A value that no longer reads back is treated as no settings, so the page can save new ones
    Ok(stored.and_then(|value| serde_json::from_str(&value).ok()))
}

pub fn set_hsh_settings(
    connection: &StorageConnection,
    settings: &HshSettings,
) -> Result<(), RepositoryError> {
    let value = serde_json::to_string(settings)
        .map_err(|error| RepositoryError::as_db_error(&error.to_string(), ""))?;
    KeyValueStoreRepository::new(connection).set_string(KeyType::SettingsHsh, Some(value))
}

/// Whether the central server is connected to Health Supply Hub: it is the central server, and
/// the connection is turned on with every detail filled in. Reads only what is saved, so it
/// never waits on HSH; "Test connection" is how a user checks HSH accepts the details.
pub fn is_central_server_connected_to_hsh(
    connection: &StorageConnection,
) -> Result<bool, RepositoryError> {
    if !CentralServerConfig::is_central_server() {
        return Ok(false);
    }
    Ok(get_hsh_settings(connection)?
        .map(|settings| settings.is_enabled && settings.is_complete())
        .unwrap_or(false))
}
