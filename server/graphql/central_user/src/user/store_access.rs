use super::{CentralUserLocksOutSelf, CentralUserNode, CentralUserProtected};
use crate::validate;
use async_graphql::*;
use graphql_core::{
    ContextExt, simple_generic_errors::RecordNotFound, standard_graphql_error::StandardGraphqlError,
};
use service::{
    auth::Resource,
    central_records::{
        user::CentralUser,
        user_store_join::{
            GrantUserStoreAccess, UserStoreAccessError, grant_user_store_access as grant,
            revoke_user_store_access as revoke, set_user_default_store as set_default,
        },
    },
    service_provider::ServiceContext,
    user_store_join::UpsertUserStoreJoinError,
};

#[derive(InputObject)]
pub struct GrantCentralUserStoreAccessInput {
    pub user_id: String,
    /// The store the user is to log in to.
    pub store_id: String,
    /// Makes it their default store, and their others not.
    pub is_default: bool,
}

#[derive(InputObject)]
pub struct CentralUserStoreInput {
    pub user_id: String,
    pub store_id: String,
}

pub struct CentralStoreDoesNotExist;
#[Object]
impl CentralStoreDoesNotExist {
    pub async fn description(&self) -> &str {
        "The store does not exist"
    }
}

pub struct CentralUserDoesNotHaveStore;
#[Object]
impl CentralUserDoesNotHaveStore {
    pub async fn description(&self) -> &str {
        "The user can't log in to this store. Give them the store first"
    }
}

pub struct CentralUserAlreadyHasStore;
#[Object]
impl CentralUserAlreadyHasStore {
    pub async fn description(&self) -> &str {
        "The user can already log in to this store"
    }
}

pub struct CentralStoreOnAnotherSite;
#[Object]
impl CentralStoreOnAnotherSite {
    pub async fn description(&self) -> &str {
        "This user is only on this server, so can't be given a store on another site"
    }
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum CentralUserStoreAccessErrorInterface {
    /// The user was never saved, or is deleted.
    UserDoesNotExist(RecordNotFound),
    StoreDoesNotExist(CentralStoreDoesNotExist),
    UserDoesNotHaveStore(CentralUserDoesNotHaveStore),
    UserAlreadyHasStore(CentralUserAlreadyHasStore),
    StoreOnAnotherSite(CentralStoreOnAnotherSite),
    Protected(CentralUserProtected),
    /// Taking away your own last store on this server.
    LocksOutSelf(CentralUserLocksOutSelf),
}

#[derive(SimpleObject)]
pub struct CentralUserStoreAccessError {
    pub error: CentralUserStoreAccessErrorInterface,
}

#[derive(Union)]
pub enum CentralUserStoreAccessResponse {
    Error(CentralUserStoreAccessError),
    Response(CentralUserNode),
}

pub fn grant_user_store_access(
    ctx: &Context<'_>,
    store_id: &str,
    input: GrantCentralUserStoreAccessInput,
) -> Result<CentralUserStoreAccessResponse> {
    let GrantCentralUserStoreAccessInput {
        user_id,
        store_id: user_store_id,
        is_default,
    } = input;
    run(ctx, store_id, |context| {
        grant(
            context,
            GrantUserStoreAccess {
                user_id,
                store_id: user_store_id,
                is_default,
            },
        )
    })
}

pub fn revoke_user_store_access(
    ctx: &Context<'_>,
    store_id: &str,
    input: CentralUserStoreInput,
) -> Result<CentralUserStoreAccessResponse> {
    run(ctx, store_id, |context| {
        revoke(context, &input.user_id, &input.store_id)
    })
}

pub fn set_user_default_store(
    ctx: &Context<'_>,
    store_id: &str,
    input: CentralUserStoreInput,
) -> Result<CentralUserStoreAccessResponse> {
    run(ctx, store_id, |context| {
        set_default(context, &input.user_id, &input.store_id)
    })
}

fn run(
    ctx: &Context<'_>,
    store_id: &str,
    save: impl FnOnce(&ServiceContext) -> Result<CentralUser, UserStoreAccessError>,
) -> Result<CentralUserStoreAccessResponse> {
    let user = validate(ctx, Resource::MutateCentralUsers, store_id)?;
    let service_context = ctx
        .service_provider()
        .context(store_id.to_string(), user.user_id)?;
    match save(&service_context) {
        Ok(user) => Ok(CentralUserStoreAccessResponse::Response(CentralUserNode {
            user,
        })),
        Err(error) => Ok(CentralUserStoreAccessResponse::Error(
            CentralUserStoreAccessError {
                error: map_error(error)?,
            },
        )),
    }
}

fn map_error(error: UserStoreAccessError) -> Result<CentralUserStoreAccessErrorInterface> {
    use CentralUserStoreAccessErrorInterface as Out;
    use StandardGraphqlError::*;
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        UserStoreAccessError::UserDoesNotExist
        | UserStoreAccessError::Rule(UpsertUserStoreJoinError::UserDeleted) => {
            return Ok(Out::UserDoesNotExist(RecordNotFound));
        }
        UserStoreAccessError::StoreDoesNotExist => {
            return Ok(Out::StoreDoesNotExist(CentralStoreDoesNotExist));
        }
        UserStoreAccessError::UserDoesNotHaveStore => {
            return Ok(Out::UserDoesNotHaveStore(CentralUserDoesNotHaveStore));
        }
        UserStoreAccessError::Rule(UpsertUserStoreJoinError::DuplicateJoin { .. }) => {
            return Ok(Out::UserAlreadyHasStore(CentralUserAlreadyHasStore));
        }
        UserStoreAccessError::StoreOnAnotherSite => {
            return Ok(Out::StoreOnAnotherSite(CentralStoreOnAnotherSite));
        }
        UserStoreAccessError::Protected
        | UserStoreAccessError::Rule(UpsertUserStoreJoinError::Protected) => {
            return Ok(Out::Protected(CentralUserProtected));
        }
        UserStoreAccessError::LocksOutSelf => {
            return Ok(Out::LocksOutSelf(CentralUserLocksOutSelf {
                description: "This is your last store on this server. You can't take it away, \
                              or you couldn't log in again"
                    .to_string(),
            }));
        }
        // Only a join's default flag is ever changed here
        UserStoreAccessError::Rule(UpsertUserStoreJoinError::RecordChanged) => {
            InternalError(formatted_error)
        }
        UserStoreAccessError::DatabaseError(_) => InternalError(formatted_error),
    };

    Err(graphql_error.extend())
}
