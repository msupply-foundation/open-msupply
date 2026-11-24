//! The central server's Health Supply Hub connection (spec/procurement/hsh/rules.md,
//! "Connecting to HSH"). Reached through `centralServer`, so only the central server answers,
//! and only for a Server Admin. The saved password is never sent back.

use async_graphql::*;
use graphql_core::{
    ContextExt,
    standard_graphql_error::{StandardGraphqlError, validate_auth},
};
use service::{
    auth::{Resource, ResourceAccessRequest},
    hsh::{
        HshConnection, HshError, HshSettingsInput, TestHshConnectionError as ServiceTestError,
        UpdateHshSettingsError as ServiceUpdateError, get_hsh_connection, hsh_settings_to_test,
        test_hsh_connection, update_hsh_settings,
    },
};

pub mod tender;

#[cfg(test)]
mod tests;

fn server_admin(ctx: &Context<'_>) -> Result<()> {
    validate_auth(
        ctx,
        &ResourceAccessRequest {
            resource: Resource::ServerAdmin,
            store_id: None,
            require_central_standalone: false,
        },
    )?;
    Ok(())
}

/// The saved HSH connection
#[derive(SimpleObject)]
pub struct HshSettingsNode {
    /// Whether tenders may use HSH
    pub is_enabled: bool,
    pub url: String,
    pub username: String,
    /// The address of HSH's web app, where a tender's link opens; blank when it is the same as
    /// `url`
    pub web_url: String,
    /// Whether tenders can be advertised through HSH: turned on, with every detail filled in
    pub is_connected: bool,
}

impl From<HshConnection> for HshSettingsNode {
    fn from(connection: HshConnection) -> Self {
        let HshConnection {
            is_enabled,
            url,
            username,
            web_url,
            is_connected,
        } = connection;
        HshSettingsNode {
            is_enabled,
            url,
            username,
            web_url,
            is_connected,
        }
    }
}

#[derive(InputObject)]
pub struct HshSettingsInputNode {
    pub is_enabled: bool,
    pub url: String,
    pub username: String,
    /// Entered every time: the saved password is never sent back, so it can't stand in
    pub password: String,
    /// The address of HSH's web app, where a tender's link opens. Blank or left out when it is
    /// the same as `url`, as in every deployed HSH.
    pub web_url: Option<String>,
}

impl From<HshSettingsInputNode> for HshSettingsInput {
    fn from(input: HshSettingsInputNode) -> Self {
        let HshSettingsInputNode {
            is_enabled,
            url,
            username,
            password,
            web_url,
        } = input;
        HshSettingsInput {
            is_enabled,
            url,
            username,
            password,
            web_url: web_url.unwrap_or_default(),
        }
    }
}

pub struct HshInvalidUrl;
#[Object]
impl HshInvalidUrl {
    pub async fn description(&self) -> &str {
        "The address must be an https web address with nothing after the path (http only for localhost)"
    }
}

pub struct HshInvalidWebUrl;
#[Object]
impl HshInvalidWebUrl {
    pub async fn description(&self) -> &str {
        "The web address must be an http or https web address with nothing after the path"
    }
}

pub struct HshMissingDetails;
#[Object]
impl HshMissingDetails {
    pub async fn description(&self) -> &str {
        "The password is needed, and so are the address and user name to connect"
    }
}

/// HSH couldn't be reached at the address, or didn't answer as HSH does
pub struct HshCannotReach(pub String);
#[Object]
impl HshCannotReach {
    pub async fn description(&self) -> &str {
        &self.0
    }
}

pub struct HshInvalidCredentials(pub String);
#[Object]
impl HshInvalidCredentials {
    pub async fn description(&self) -> &str {
        &self.0
    }
}

pub struct HshUserHasNoOrganisation;
#[Object]
impl HshUserHasNoOrganisation {
    pub async fn description(&self) -> &str {
        "The Health Supply Hub user belongs to no organisation, so it can't advertise tenders"
    }
}

/// Something answered at the address, but not as HSH's API does
pub struct HshUnexpectedResponse(pub String);
#[Object]
impl HshUnexpectedResponse {
    pub async fn description(&self) -> &str {
        &self.0
    }
}

/// HSH answered with an error of its own
pub struct HshRejected(pub String);
#[Object]
impl HshRejected {
    pub async fn description(&self) -> &str {
        &self.0
    }
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "&str"))]
pub enum UpdateHshSettingsErrorInterface {
    HshInvalidUrl(HshInvalidUrl),
    HshInvalidWebUrl(HshInvalidWebUrl),
    HshMissingDetails(HshMissingDetails),
}

#[derive(SimpleObject)]
pub struct UpdateHshSettingsError {
    pub error: UpdateHshSettingsErrorInterface,
}

#[derive(Union)]
pub enum UpdateHshSettingsResponse {
    Response(HshSettingsNode),
    Error(UpdateHshSettingsError),
}

/// HSH's own user and organisation, as HSH reported them when the connection was tested
#[derive(SimpleObject)]
pub struct HshConnectionTestNode {
    pub username: String,
    pub display_name: String,
    pub organisation_id: String,
    pub organisation_code: String,
    pub organisation_name: String,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "&str"))]
pub enum TestHshConnectionErrorInterface {
    HshInvalidUrl(HshInvalidUrl),
    HshMissingDetails(HshMissingDetails),
    HshCannotReach(HshCannotReach),
    HshUnexpectedResponse(HshUnexpectedResponse),
    HshInvalidCredentials(HshInvalidCredentials),
    HshUserHasNoOrganisation(HshUserHasNoOrganisation),
    HshRejected(HshRejected),
}

#[derive(SimpleObject)]
pub struct TestHshConnectionError {
    pub error: TestHshConnectionErrorInterface,
}

#[derive(Union)]
pub enum TestHshConnectionResponse {
    Response(HshConnectionTestNode),
    Error(TestHshConnectionError),
}

#[derive(Default, Clone)]
pub struct HshCentralQueries;

#[Object]
impl HshCentralQueries {
    /// The saved HSH connection, or blank values when none is saved
    pub async fn settings(&self, ctx: &Context<'_>) -> Result<HshSettingsNode> {
        server_admin(ctx)?;
        let service_context = ctx.service_provider().basic_context()?;
        Ok(get_hsh_connection(&service_context.connection)?.into())
    }
}

#[derive(Default, Clone)]
pub struct HshCentralMutations;

#[Object]
impl HshCentralMutations {
    /// Saves the HSH connection. Doesn't sign in to HSH: `testConnection` does.
    pub async fn update_settings(
        &self,
        ctx: &Context<'_>,
        input: HshSettingsInputNode,
    ) -> Result<UpdateHshSettingsResponse> {
        server_admin(ctx)?;
        let service_context = ctx.service_provider().basic_context()?;
        match update_hsh_settings(&service_context.connection, input.into()) {
            Ok(connection) => Ok(UpdateHshSettingsResponse::Response(connection.into())),
            Err(error) => {
                use UpdateHshSettingsErrorInterface as Error;
                let error = match error {
                    ServiceUpdateError::InvalidUrl => Error::HshInvalidUrl(HshInvalidUrl),
                    ServiceUpdateError::InvalidWebUrl => Error::HshInvalidWebUrl(HshInvalidWebUrl),
                    ServiceUpdateError::MissingDetails => {
                        Error::HshMissingDetails(HshMissingDetails)
                    }
                    ServiceUpdateError::NotACentralServer => {
                        return Err(StandardGraphqlError::BadUserInput(
                            "Not a central server".to_string(),
                        )
                        .extend());
                    }
                    ServiceUpdateError::DatabaseError(error) => return Err(error.into()),
                };
                Ok(UpdateHshSettingsResponse::Error(UpdateHshSettingsError {
                    error,
                }))
            }
        }
    }

    /// Signs in to HSH with the given details, which needn't be saved, and reports who HSH
    /// says the user is. Saves nothing.
    pub async fn test_connection(
        &self,
        ctx: &Context<'_>,
        input: HshSettingsInputNode,
    ) -> Result<TestHshConnectionResponse> {
        server_admin(ctx)?;
        let result = match hsh_settings_to_test(input.into()) {
            Ok(settings) => test_hsh_connection(settings).await,
            Err(error) => Err(error),
        };
        let error = match result {
            Ok(test) => {
                return Ok(TestHshConnectionResponse::Response(HshConnectionTestNode {
                    username: test.username,
                    display_name: test.display_name,
                    organisation_id: test.organisation.id,
                    organisation_code: test.organisation.code,
                    organisation_name: test.organisation.name,
                }));
            }
            Err(error) => error,
        };
        use TestHshConnectionErrorInterface as Error;
        let error = match error {
            ServiceTestError::InvalidUrl => Error::HshInvalidUrl(HshInvalidUrl),
            ServiceTestError::MissingDetails => Error::HshMissingDetails(HshMissingDetails),
            ServiceTestError::Hsh(error) => {
                let description = error.to_string();
                match error {
                    HshError::CannotReach(_) => Error::HshCannotReach(HshCannotReach(description)),
                    HshError::UnexpectedResponse(_) => {
                        Error::HshUnexpectedResponse(HshUnexpectedResponse(description))
                    }
                    HshError::InvalidCredentials(_) => {
                        Error::HshInvalidCredentials(HshInvalidCredentials(description))
                    }
                    HshError::NoOrganisation => {
                        Error::HshUserHasNoOrganisation(HshUserHasNoOrganisation)
                    }
                    HshError::Rejected { .. } => Error::HshRejected(HshRejected(description)),
                }
            }
            ServiceTestError::NotACentralServer => {
                return Err(
                    StandardGraphqlError::BadUserInput("Not a central server".to_string()).extend(),
                );
            }
            ServiceTestError::DatabaseError(error) => return Err(error.into()),
        };
        Ok(TestHshConnectionResponse::Error(TestHshConnectionError {
            error,
        }))
    }
}
