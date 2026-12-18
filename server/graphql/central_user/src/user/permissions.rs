use super::{
    CentralStoreDoesNotExist, CentralStoreOnAnotherSite, CentralUserDoesNotHaveStore,
    CentralUserLocksOutSelf, CentralUserNode, CentralUserProtected, permission_from_graphql,
};
use crate::validate;
use async_graphql::*;
use graphql_core::{
    ContextExt, simple_generic_errors::RecordNotFound, standard_graphql_error::StandardGraphqlError,
};
use graphql_types::types::UserPermission;
use repository::PermissionType;
use service::{
    auth::Resource,
    central_records::user_permission::{
        SetUserStorePermissions, SetUserStorePermissionsError, set_user_store_permissions as set,
    },
    user_permission::UpsertUserPermissionError,
};

#[derive(InputObject)]
pub struct SetCentralUserStorePermissionsInput {
    pub user_id: String,
    /// The store the permissions are in. The user must be able to log in to it.
    pub store_id: String,
    /// Every permission the user is to have in the store: the ones left out are taken away.
    /// Store access is ignored, as having the store is having it, and permissions in a program
    /// are kept.
    pub permissions: Vec<UserPermission>,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "String"))]
pub enum SetCentralUserStorePermissionsErrorInterface {
    /// The user was never saved, or is deleted.
    UserDoesNotExist(RecordNotFound),
    StoreDoesNotExist(CentralStoreDoesNotExist),
    UserDoesNotHaveStore(CentralUserDoesNotHaveStore),
    StoreOnAnotherSite(CentralStoreOnAnotherSite),
    /// Their permissions can be added to, not taken away.
    Protected(CentralUserProtected),
    /// Taking away your own last server-admin or central-data edit permission.
    LocksOutSelf(CentralUserLocksOutSelf),
}

#[derive(SimpleObject)]
pub struct SetCentralUserStorePermissionsError {
    pub error: SetCentralUserStorePermissionsErrorInterface,
}

#[derive(Union)]
pub enum SetCentralUserStorePermissionsResponse {
    Error(SetCentralUserStorePermissionsError),
    Response(CentralUserNode),
}

pub fn set_user_store_permissions(
    ctx: &Context<'_>,
    store_id: &str,
    input: SetCentralUserStorePermissionsInput,
) -> Result<SetCentralUserStorePermissionsResponse> {
    let user = validate(ctx, Resource::MutateCentralUserPermissions, store_id)?;
    let service_context = ctx
        .service_provider()
        .context(store_id.to_string(), user.user_id)?;

    let SetCentralUserStorePermissionsInput {
        user_id,
        store_id,
        permissions,
    } = input;
    let input = SetUserStorePermissions {
        user_id,
        store_id,
        permissions: permissions
            .into_iter()
            .filter_map(permission_from_graphql)
            .collect(),
    };
    match set(&service_context, input) {
        Ok(user) => Ok(SetCentralUserStorePermissionsResponse::Response(
            CentralUserNode { user },
        )),
        Err(error) => Ok(SetCentralUserStorePermissionsResponse::Error(
            SetCentralUserStorePermissionsError {
                error: map_error(error)?,
            },
        )),
    }
}

fn map_error(
    error: SetUserStorePermissionsError,
) -> Result<SetCentralUserStorePermissionsErrorInterface> {
    use SetCentralUserStorePermissionsErrorInterface as Out;
    use StandardGraphqlError::*;
    let formatted_error = format!("{error:#?}");

    let graphql_error = match error {
        SetUserStorePermissionsError::UserDoesNotExist
        | SetUserStorePermissionsError::Rule(UpsertUserPermissionError::UserDeleted) => {
            return Ok(Out::UserDoesNotExist(RecordNotFound));
        }
        SetUserStorePermissionsError::StoreDoesNotExist => {
            return Ok(Out::StoreDoesNotExist(CentralStoreDoesNotExist));
        }
        SetUserStorePermissionsError::UserDoesNotHaveStore => {
            return Ok(Out::UserDoesNotHaveStore(CentralUserDoesNotHaveStore));
        }
        SetUserStorePermissionsError::StoreOnAnotherSite => {
            return Ok(Out::StoreOnAnotherSite(CentralStoreOnAnotherSite));
        }
        SetUserStorePermissionsError::Protected
        | SetUserStorePermissionsError::Rule(UpsertUserPermissionError::Protected) => {
            return Ok(Out::Protected(CentralUserProtected));
        }
        SetUserStorePermissionsError::LocksOutSelf { permission } => {
            return Ok(Out::LocksOutSelf(CentralUserLocksOutSelf {
                description: locks_out_message(&permission).to_string(),
            }));
        }
        // Never reached: the store is always given, the permissions held are found first, a
        // GraphQL permission is always known, and none is in a program.
        SetUserStorePermissionsError::Rule(
            UpsertUserPermissionError::StoreRequired
            | UpsertUserPermissionError::UnknownPermission
            | UpsertUserPermissionError::DuplicatePermission { .. }
            | UpsertUserPermissionError::RecordChanged
            | UpsertUserPermissionError::ProgramDeleted { .. },
        ) => InternalError(formatted_error),
        SetUserStorePermissionsError::DatabaseError(_) => InternalError(formatted_error),
    };

    Err(graphql_error.extend())
}

fn locks_out_message(permission: &PermissionType) -> &'static str {
    match permission {
        PermissionType::EditCentralData => {
            "This is your last central-data edit permission. You can't take it away, or you \
             couldn't give it back"
        }
        _ => {
            "This is your last server-admin permission. You can't take it away, or you couldn't \
             give it back"
        }
    }
}
