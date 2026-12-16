use async_graphql::*;
use chrono::{Local, NaiveDate};
use graphql_core::{ContextExt, standard_graphql_error::StandardGraphqlError};
use service::{
    standalone_central::{
        InitialiseAsCentralServerError as ServiceError, InitialiseAsCentralServerInput,
    },
    sync::sync_status::status::InitialisationStatus,
};

pub async fn initialise_as_central_server(
    ctx: &Context<'_>,
    input: InitialiseAsCentralServerInputNode,
) -> Result<InitialiseAsCentralServerResponse> {
    let service_provider = ctx.service_provider();
    let service_context = service_provider.basic_context()?;

    if service_provider
        .sync_status_service
        .get_initialisation_status(&service_context)?
        != InitialisationStatus::PreInitialisation
    {
        return Ok(InitialiseAsCentralServerResponse::Error(
            InitialiseAsCentralServerError {
                error: InitialiseAsCentralServerErrorInterface::AlreadyInitialised(
                    AlreadyInitialised,
                ),
            },
        ));
    }

    match service_provider
        .standalone_central_service
        .initialise(service_provider, input.to_domain())
    {
        Ok(()) => {
            service_provider.site_is_initialised_trigger.trigger();
            Ok(InitialiseAsCentralServerResponse::Response(
                StandaloneCentralInitialisedNode,
            ))
        }
        Err(error) => Ok(InitialiseAsCentralServerResponse::Error(
            InitialiseAsCentralServerError {
                error: map_error(error)?,
            },
        )),
    }
}

#[derive(InputObject)]
pub struct InitialiseAsCentralServerInputNode {
    pub store_name: String,
    pub admin_username: String,
    #[graphql(secret)]
    pub admin_password: String,
    /// Three letters, or blank for USD.
    pub home_currency_code: Option<String>,
    /// The user's date in their own time zone, for the home currency's last-changed date.
    /// Without it, the server's date.
    pub today: Option<NaiveDate>,
}

impl InitialiseAsCentralServerInputNode {
    pub fn to_domain(self) -> InitialiseAsCentralServerInput {
        let InitialiseAsCentralServerInputNode {
            store_name,
            admin_username,
            admin_password,
            home_currency_code,
            today,
        } = self;
        InitialiseAsCentralServerInput {
            store_name,
            admin_username,
            admin_password,
            home_currency_code,
            today: today.unwrap_or_else(|| Local::now().date_naive()),
        }
    }
}

pub struct StandaloneCentralInitialisedNode;
#[Object]
impl StandaloneCentralInitialisedNode {
    pub async fn success(&self) -> bool {
        true
    }
}

#[derive(SimpleObject)]
pub struct InitialiseAsCentralServerError {
    pub error: InitialiseAsCentralServerErrorInterface,
}

#[derive(Union)]
pub enum InitialiseAsCentralServerResponse {
    Error(InitialiseAsCentralServerError),
    Response(StandaloneCentralInitialisedNode),
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "&str"))]
pub enum InitialiseAsCentralServerErrorInterface {
    AlreadyInitialised(AlreadyInitialised),
    NotSupportedOnAndroid(NotSupportedOnAndroid),
    StoreNameRequired(StoreNameRequired),
    AdminUsernameRequired(AdminUsernameRequired),
    AdminPasswordRequired(AdminPasswordRequired),
    HomeCurrencyCodeInvalid(HomeCurrencyCodeInvalid),
    AdminUserCreationFailed(AdminUserCreationFailed),
}

pub struct AlreadyInitialised;
#[Object]
impl AlreadyInitialised {
    pub async fn description(&self) -> &str {
        "Server is already initialised"
    }
}

pub struct NotSupportedOnAndroid;
#[Object]
impl NotSupportedOnAndroid {
    pub async fn description(&self) -> &str {
        "Initialising as central server is not supported on Android"
    }
}

pub struct StoreNameRequired;
#[Object]
impl StoreNameRequired {
    pub async fn description(&self) -> &str {
        "Store name must not be empty"
    }
}

pub struct AdminUsernameRequired;
#[Object]
impl AdminUsernameRequired {
    pub async fn description(&self) -> &str {
        "Admin username must not be empty"
    }
}

pub struct AdminPasswordRequired;
#[Object]
impl AdminPasswordRequired {
    pub async fn description(&self) -> &str {
        "Admin password must not be empty"
    }
}

pub struct HomeCurrencyCodeInvalid;
#[Object]
impl HomeCurrencyCodeInvalid {
    pub async fn description(&self) -> &str {
        "Home currency code must be three letters, such as USD"
    }
}

pub struct AdminUserCreationFailed;
#[Object]
impl AdminUserCreationFailed {
    pub async fn description(&self) -> &str {
        "Failed to create the admin user"
    }
}

fn map_error(error: ServiceError) -> Result<InitialiseAsCentralServerErrorInterface> {
    use StandardGraphqlError::*;
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        // Structured errors
        ServiceError::AlreadyInitialised => {
            return Ok(InitialiseAsCentralServerErrorInterface::AlreadyInitialised(
                AlreadyInitialised,
            ));
        }
        ServiceError::NotSupportedOnAndroid => {
            return Ok(
                InitialiseAsCentralServerErrorInterface::NotSupportedOnAndroid(
                    NotSupportedOnAndroid,
                ),
            );
        }
        ServiceError::StoreNameRequired => {
            return Ok(InitialiseAsCentralServerErrorInterface::StoreNameRequired(
                StoreNameRequired,
            ));
        }
        ServiceError::AdminUsernameRequired => {
            return Ok(
                InitialiseAsCentralServerErrorInterface::AdminUsernameRequired(
                    AdminUsernameRequired,
                ),
            );
        }
        ServiceError::AdminPasswordRequired => {
            return Ok(
                InitialiseAsCentralServerErrorInterface::AdminPasswordRequired(
                    AdminPasswordRequired,
                ),
            );
        }
        ServiceError::HomeCurrencyCodeInvalid => {
            return Ok(
                InitialiseAsCentralServerErrorInterface::HomeCurrencyCodeInvalid(
                    HomeCurrencyCodeInvalid,
                ),
            );
        }
        ServiceError::AdminUserCreationFailed(_) => {
            return Ok(
                InitialiseAsCentralServerErrorInterface::AdminUserCreationFailed(
                    AdminUserCreationFailed,
                ),
            );
        }
        // Standard Graphql Errors
        ServiceError::FailedToGetHardwareId(_) => InternalError(formatted_error),
        ServiceError::DatabaseError(_) => InternalError(formatted_error),
    };

    Err(graphql_error.extend())
}

#[cfg(test)]
mod test {
    use chrono::NaiveDate;
    use graphql_core::{assert_graphql_query, test_helpers::setup_graphql_test};
    use repository::{CurrencyRowRepository, mock::MockDataInserts};
    use serde_json::json;

    use crate::{GeneralMutations, GeneralQueries};

    // OMS-REG-LGN-03.36, .37
    #[actix_rt::test]
    async fn the_home_currency_code_reaches_setup() {
        let (_, connection, _, settings) = setup_graphql_test(
            GeneralQueries,
            GeneralMutations,
            "initialise_as_central_server_currency",
            MockDataInserts::none(),
        )
        .await;
        let mutation = r#"mutation($input: InitialiseAsCentralServerInputNode!) {
            initialiseAsCentralServer(input: $input) {
                __typename
                ... on InitialiseAsCentralServerError { error { __typename } }
            }
        }"#;
        let input = |code: &str| {
            Some(json!({ "input": {
                "storeName": "HQ",
                "adminUsername": "admin",
                "adminPassword": "pass",
                "homeCurrencyCode": code,
                "today": "2026-11-18",
            } }))
        };

        assert_graphql_query!(
            &settings,
            mutation,
            &input("Dollar"),
            &json!({ "initialiseAsCentralServer": {
                "__typename": "InitialiseAsCentralServerError",
                "error": { "__typename": "HomeCurrencyCodeInvalid" }
            } }),
            None
        );
        assert_graphql_query!(
            &settings,
            mutation,
            &input("lak"),
            &json!({ "initialiseAsCentralServer": {
                "__typename": "StandaloneCentralInitialisedNode"
            } }),
            None
        );
        let currencies: Vec<_> = CurrencyRowRepository::new(&connection)
            .find_all()
            .unwrap()
            .into_iter()
            .map(|currency| (currency.code, currency.date_updated))
            .collect();
        // The user's date, not the server's.
        assert_eq!(
            currencies,
            vec![("LAK".to_string(), NaiveDate::from_ymd_opt(2026, 11, 18))]
        );
    }
}
