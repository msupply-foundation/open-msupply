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
        DEFAULT_HSH_URL, HshConnection, HshError, HshSettingsInput,
        TestHshConnectionError as ServiceTestError, UpdateHshSettingsError as ServiceUpdateError,
        get_hsh_connection, hsh_settings_to_test, test_hsh_connection, update_hsh_settings,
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
    /// HSH's address: `defaultUrl` when none is saved
    pub url: String,
    /// The live HSH's address, used unless another is saved. Any other `url` is a custom server.
    pub default_url: String,
    pub username: String,
    /// Whether tenders can be advertised through HSH: turned on, with every detail filled in
    pub is_connected: bool,
    /// The HSH organisation the user belonged to when the connection was last saved turned on.
    /// Null for a connection saved before it was kept, or never saved turned on.
    pub organisation_name: Option<String>,
}

impl From<HshConnection> for HshSettingsNode {
    fn from(connection: HshConnection) -> Self {
        let HshConnection {
            is_enabled,
            url,
            username,
            is_connected,
            organisation_name,
        } = connection;
        HshSettingsNode {
            is_enabled,
            url,
            default_url: DEFAULT_HSH_URL.to_string(),
            username,
            is_connected,
            organisation_name,
        }
    }
}

#[derive(InputObject)]
pub struct HshSettingsInputNode {
    pub is_enabled: bool,
    /// Blank for the live HSH
    pub url: String,
    pub username: String,
    /// Entered for every save turned on and every test: the saved password is never sent back,
    /// so it can't stand in. A save turned off keeps the saved one when this is blank.
    #[graphql(secret)]
    pub password: String,
}

impl From<HshSettingsInputNode> for HshSettingsInput {
    fn from(input: HshSettingsInputNode) -> Self {
        let HshSettingsInputNode {
            is_enabled,
            url,
            username,
            password,
        } = input;
        HshSettingsInput {
            is_enabled,
            url,
            username,
            password,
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

pub struct HshMissingDetails;
#[Object]
impl HshMissingDetails {
    pub async fn description(&self) -> &str {
        "The user name and password are needed to connect"
    }
}

/// Nothing answered at the address, it redirected elsewhere, or it answered with an error of its
/// own, such as HSH being down behind a proxy. Something that answered, but not as HSH does, is
/// `HshUnexpectedResponse`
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

pub struct HshNotIntegrationUser;
#[Object]
impl HshNotIntegrationUser {
    pub async fn description(&self) -> &str {
        "The Health Supply Hub user isn't an integration user. Use the organisation's integration user."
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
    HshMissingDetails(HshMissingDetails),
    HshCannotReach(HshCannotReach),
    HshUnexpectedResponse(HshUnexpectedResponse),
    HshInvalidCredentials(HshInvalidCredentials),
    HshUserHasNoOrganisation(HshUserHasNoOrganisation),
    HshNotIntegrationUser(HshNotIntegrationUser),
    HshRejected(HshRejected),
}

impl From<HshError> for UpdateHshSettingsErrorInterface {
    fn from(error: HshError) -> Self {
        use UpdateHshSettingsErrorInterface as Error;
        let description = error.to_string();
        match error {
            HshError::CannotReach(_) => Error::HshCannotReach(HshCannotReach(description)),
            HshError::UnexpectedResponse(_) => {
                Error::HshUnexpectedResponse(HshUnexpectedResponse(description))
            }
            HshError::InvalidCredentials(_) => {
                Error::HshInvalidCredentials(HshInvalidCredentials(description))
            }
            HshError::NoOrganisation => Error::HshUserHasNoOrganisation(HshUserHasNoOrganisation),
            HshError::NotIntegrationUser => Error::HshNotIntegrationUser(HshNotIntegrationUser),
            HshError::Rejected { .. } => Error::HshRejected(HshRejected(description)),
        }
    }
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
    HshNotIntegrationUser(HshNotIntegrationUser),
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
    /// Saves the HSH connection. Turned on, it signs in to HSH first, and saves only details HSH
    /// accepts for an integration user.
    pub async fn update_settings(
        &self,
        ctx: &Context<'_>,
        input: HshSettingsInputNode,
    ) -> Result<UpdateHshSettingsResponse> {
        server_admin(ctx)?;
        match update_hsh_settings(ctx.service_provider(), input.into()).await {
            Ok(connection) => Ok(UpdateHshSettingsResponse::Response(connection.into())),
            Err(error) => {
                use UpdateHshSettingsErrorInterface as Error;
                let error = match error {
                    ServiceUpdateError::InvalidUrl => Error::HshInvalidUrl(HshInvalidUrl),
                    ServiceUpdateError::MissingDetails => {
                        Error::HshMissingDetails(HshMissingDetails)
                    }
                    ServiceUpdateError::Hsh(error) => error.into(),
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
                    HshError::NotIntegrationUser => {
                        Error::HshNotIntegrationUser(HshNotIntegrationUser)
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
