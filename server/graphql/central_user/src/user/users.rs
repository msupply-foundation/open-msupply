//! Saving a user. Password hashing is slow, so these run on the blocking pool, not an async
//! worker, and the service hashes before its transaction.

use super::CentralUserNode;
use crate::validate;
use actix_web::web::Data;
use async_graphql::*;
use graphql_core::{
    ContextExt,
    generic_inputs::NullableUpdateInput,
    simple_generic_errors::{
        RecordAlreadyExist, RecordNotFound, UniqueValueKey, UniqueValueViolation,
    },
    standard_graphql_error::StandardGraphqlError,
};
use graphql_types::types::{DeleteResponse, LanguageTypeNode};
use repository::RepositoryError;
use service::{
    NullableUpdate,
    auth::Resource,
    central_data::OpenSessions,
    central_records::user::{self, CentralUser, InsertUser, SaveUserError, UpdateUser},
    service_provider::{ServiceContext, ServiceProvider},
    user_account::upsert::{UpsertUserError, UsernameError},
};

#[derive(InputObject)]
pub struct InsertCentralUserInput {
    pub id: String,
    pub username: String,
    pub password: String,
    pub email: Option<String>,
    pub language: LanguageTypeNode,
    pub first_name: Option<String>,
    pub last_name: Option<String>,
    pub phone_number: Option<String>,
    pub job_title: Option<String>,
    /// A new user can log in unless this says otherwise.
    pub is_active: Option<bool>,
}

/// A field left out keeps its saved value. The password is set with `setUserPassword`.
#[derive(InputObject)]
pub struct UpdateCentralUserInput {
    pub id: String,
    pub username: Option<String>,
    pub email: Option<NullableUpdateInput<String>>,
    pub language: Option<LanguageTypeNode>,
    pub first_name: Option<NullableUpdateInput<String>>,
    pub last_name: Option<NullableUpdateInput<String>>,
    pub phone_number: Option<NullableUpdateInput<String>>,
    pub job_title: Option<NullableUpdateInput<String>>,
    /// An inactive user can't log in, and their open sessions end. This is how a user is
    /// removed: they stay on what refers to them.
    pub is_active: Option<bool>,
}

#[derive(InputObject)]
pub struct SetCentralUserPasswordInput {
    pub id: String,
    pub password: String,
}

#[derive(InputObject)]
pub struct DeleteCentralUserInput {
    pub id: String,
}

pub struct CentralUserProtected;
#[Object]
impl CentralUserProtected {
    pub async fn description(&self) -> &str {
        "The server needs this user, so it can't be changed here"
    }
}

pub struct CentralUserPasswordRequired;
#[Object]
impl CentralUserPasswordRequired {
    pub async fn description(&self) -> &str {
        "A user needs a password"
    }
}

pub struct CentralUsernameRequired;
#[Object]
impl CentralUsernameRequired {
    pub async fn description(&self) -> &str {
        "A user needs a username"
    }
}

pub struct CentralUsernamePadded;
#[Object]
impl CentralUsernamePadded {
    pub async fn description(&self) -> &str {
        "A username can't start or end with a space, tab or line break"
    }
}

/// What a save would do to the saving user's own access.
#[derive(SimpleObject)]
pub struct CentralUserLocksOutSelf {
    pub description: String,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum SaveCentralUserErrorInterface {
    UserAlreadyExists(RecordAlreadyExist),
    /// Never saved, or deleted.
    UserDoesNotExist(RecordNotFound),
    Protected(CentralUserProtected),
    PasswordRequired(CentralUserPasswordRequired),
    UsernameRequired(CentralUsernameRequired),
    UsernamePadded(CentralUsernamePadded),
    /// Another user has the username in some letter case.
    DuplicateUsername(UniqueValueViolation),
    /// Making yourself inactive or deleting yourself.
    LocksOutSelf(CentralUserLocksOutSelf),
}

#[derive(SimpleObject)]
pub struct SaveCentralUserError {
    pub error: SaveCentralUserErrorInterface,
}

#[derive(Union)]
pub enum SaveCentralUserResponse {
    Error(SaveCentralUserError),
    Response(CentralUserNode),
}

#[derive(Union)]
pub enum DeleteCentralUserResponse {
    Error(SaveCentralUserError),
    Response(DeleteResponse),
}

pub async fn insert_user(
    ctx: &Context<'_>,
    store_id: &str,
    input: InsertCentralUserInput,
) -> Result<SaveCentralUserResponse> {
    let InsertCentralUserInput {
        id,
        username,
        password,
        email,
        language,
        first_name,
        last_name,
        phone_number,
        job_title,
        is_active,
    } = input;
    let input = InsertUser {
        id,
        username,
        password,
        email,
        language: language.into(),
        first_name,
        last_name,
        phone_number,
        job_title,
        is_active: is_active.unwrap_or(true),
    };
    let result = blocking(ctx, store_id, move |context, _| {
        user::insert_user(context, input)
    })
    .await?;
    save_response(result)
}

pub async fn update_user(
    ctx: &Context<'_>,
    store_id: &str,
    input: UpdateCentralUserInput,
) -> Result<SaveCentralUserResponse> {
    let UpdateCentralUserInput {
        id,
        username,
        email,
        language,
        first_name,
        last_name,
        phone_number,
        job_title,
        is_active,
    } = input;
    let nullable = |input: Option<NullableUpdateInput<String>>| {
        input.map(|input| NullableUpdate { value: input.value })
    };
    let input = UpdateUser {
        id,
        username,
        email: nullable(email),
        language: language.map(Into::into),
        first_name: nullable(first_name),
        last_name: nullable(last_name),
        phone_number: nullable(phone_number),
        job_title: nullable(job_title),
        is_active,
    };
    let result = blocking(ctx, store_id, move |context, sessions| {
        user::update_user(context, sessions, input)
    })
    .await?;
    save_response(result)
}

/// Ends the user's open sessions but the caller's own, should they set their own password.
pub async fn set_user_password(
    ctx: &Context<'_>,
    store_id: &str,
    input: SetCentralUserPasswordInput,
) -> Result<SaveCentralUserResponse> {
    let SetCentralUserPasswordInput { id, password } = input;
    let result = blocking(ctx, store_id, move |context, sessions| {
        user::set_user_password(context, sessions, &id, &password)
    })
    .await?;
    save_response(result)
}

pub async fn delete_user(
    ctx: &Context<'_>,
    store_id: &str,
    input: DeleteCentralUserInput,
) -> Result<DeleteCentralUserResponse> {
    let DeleteCentralUserInput { id } = input;
    let result = blocking(ctx, store_id, move |context, sessions| {
        user::delete_user(context, sessions, &id)
    })
    .await?;
    match result {
        Ok(id) => Ok(DeleteCentralUserResponse::Response(DeleteResponse(id))),
        Err(error) => Ok(DeleteCentralUserResponse::Error(SaveCentralUserError {
            error: map_error(error)?,
        })),
    }
}

/// Checks the caller may edit users, then runs `work` on the blocking pool as them.
async fn blocking<T: Send + 'static>(
    ctx: &Context<'_>,
    store_id: &str,
    work: impl FnOnce(&ServiceContext, &OpenSessions) -> T + Send + 'static,
) -> Result<T> {
    let user = validate(ctx, Resource::MutateCentralUsers, store_id)?;
    let service_provider = ctx.data_unchecked::<Data<ServiceProvider>>().clone();
    let sessions = OpenSessions {
        store: ctx.get_auth_data().session_store.clone(),
        keep: ctx.get_auth_token(),
    };
    let store_id = store_id.to_string();
    actix_web::rt::task::spawn_blocking(move || -> Result<T, RepositoryError> {
        let context = service_provider.context(store_id, user.user_id)?;
        Ok(work(&context, &sessions))
    })
    .await
    .map_err(StandardGraphqlError::from_join_error)?
    .map_err(StandardGraphqlError::from_repository_error)
}

fn save_response(result: Result<CentralUser, SaveUserError>) -> Result<SaveCentralUserResponse> {
    match result {
        Ok(user) => Ok(SaveCentralUserResponse::Response(CentralUserNode { user })),
        Err(error) => Ok(SaveCentralUserResponse::Error(SaveCentralUserError {
            error: map_error(error)?,
        })),
    }
}

fn map_error(error: SaveUserError) -> Result<SaveCentralUserErrorInterface> {
    use SaveCentralUserErrorInterface as Out;
    use StandardGraphqlError::*;
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        SaveUserError::UserAlreadyExists => return Ok(Out::UserAlreadyExists(RecordAlreadyExist)),
        SaveUserError::UserDoesNotExist => return Ok(Out::UserDoesNotExist(RecordNotFound)),
        SaveUserError::Protected => return Ok(Out::Protected(CentralUserProtected)),
        SaveUserError::PasswordRequired => {
            return Ok(Out::PasswordRequired(CentralUserPasswordRequired));
        }
        SaveUserError::DeletingSelf => {
            return Ok(Out::LocksOutSelf(CentralUserLocksOutSelf {
                description: "This is you. You can't delete yourself, or you couldn't log in again"
                    .to_string(),
            }));
        }
        SaveUserError::Rule(UpsertUserError::LocksOutSelf) => {
            return Ok(Out::LocksOutSelf(CentralUserLocksOutSelf {
                description:
                    "This is you. You can't make yourself inactive, or you couldn't log in again"
                        .to_string(),
            }));
        }
        SaveUserError::Rule(UpsertUserError::Username(UsernameError::Required)) => {
            return Ok(Out::UsernameRequired(CentralUsernameRequired));
        }
        SaveUserError::Rule(UpsertUserError::Username(UsernameError::Padded)) => {
            return Ok(Out::UsernamePadded(CentralUsernamePadded));
        }
        SaveUserError::Rule(UpsertUserError::Username(UsernameError::Duplicate { .. })) => {
            return Ok(Out::DuplicateUsername(UniqueValueViolation(
                UniqueValueKey::Name,
            )));
        }
        // `user_errors` returns a database error as its own
        SaveUserError::Rule(UpsertUserError::Username(UsernameError::DatabaseError(_))) => {
            InternalError(formatted_error)
        }
        SaveUserError::PasswordHashError(_) => InternalError(formatted_error),
        SaveUserError::DatabaseError(_) => InternalError(formatted_error),
    };

    Err(graphql_error.extend())
}
