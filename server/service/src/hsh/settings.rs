//! The central server's Health Supply Hub connection settings (spec/procurement/hsh/rules.md,
//! "Connecting to HSH"). Kept in the key value store, which never leaves this server.

use std::fmt;

use repository::{KeyType, KeyValueStoreRepository, RepositoryError, StorageConnection};
use serde::{Deserialize, Serialize};

use crate::sync::CentralServerConfig;

/// The live Health Supply Hub, which almost every central server connects to. A custom address
/// is for a test or development HSH.
pub const DEFAULT_HSH_URL: &str = "https://health-supply-hub.msupply.org";

#[derive(Serialize, Deserialize, Clone, PartialEq, Default)]
pub struct HshSettings {
    /// Whether tenders may use HSH. Off keeps the details so the connection can be turned
    /// back on without entering them again.
    pub is_enabled: bool,
    /// HSH's address, without the `/graphql` path. Blank, as a connection saved off before
    /// there was a default can be, means the default.
    pub url: String,
    pub username: String,
    pub password: String,
    /// The HSH organisation the user belonged to when the connection was last saved turned on.
    /// Missing from a connection saved before it was kept.
    #[serde(default)]
    pub organisation_id: Option<String>,
    #[serde(default)]
    pub organisation_name: Option<String>,
}

/// Hand-written so the password never reaches a log through `{:?}`
impl fmt::Debug for HshSettings {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("HshSettings")
            .field("is_enabled", &self.is_enabled)
            .field("url", &self.url)
            .field("username", &self.username)
            .field("password", &REDACTED)
            .field("organisation_id", &self.organisation_id)
            .field("organisation_name", &self.organisation_name)
            .finish()
    }
}

/// What `{:?}` shows in place of a password
pub(crate) const REDACTED: &str = "***";

impl HshSettings {
    /// Every detail needed to sign in is filled in. The address always is: blank is the
    /// default.
    pub fn is_complete(&self) -> bool {
        !self.username.is_empty() && !self.password.is_empty()
    }

    /// HSH's address, without a trailing slash: the default when none is saved
    pub fn address(&self) -> &str {
        match self.url.trim().trim_end_matches('/') {
            "" => DEFAULT_HSH_URL,
            url => url,
        }
    }

    /// The address of HSH's GraphQL API
    pub fn graphql_url(&self) -> String {
        format!("{}/graphql", self.address())
    }

    /// HSH's route for a tender request's documents for suppliers
    pub fn tender_request_files_url(&self, tender_request_id: &str) -> String {
        format!(
            "{}/files/tender_requests/{}",
            self.address(),
            path_segment(tender_request_id)
        )
    }

    /// A supplier's attachment to its quote, as HSH's file route serves it
    pub fn quote_file_url(&self, quote_id: &str, file_id: &str) -> String {
        format!(
            "{}/files/quotes/{}?id={}",
            self.address(),
            path_segment(quote_id),
            path_segment(file_id)
        )
    }

    /// The purchaser's page for a tender request on HSH's web app, which HSH's server serves
    /// at the same address as its API
    pub fn tender_request_page_url(&self, tender_request_id: &str) -> String {
        format!(
            "{}/tenders/{}",
            self.address(),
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
