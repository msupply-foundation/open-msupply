//! The stores a user can log in to. A store given here also gives store access there, so the
//! user can log in to it, and taking it away takes the access too (`upsert_user_store_join_unchecked`
//! and `delete_user_store_join`). A user has at most one default store: making one the default
//! makes their others not, in the same save, which the import checks across its sheet instead.

use super::user::{CentralUser, find_user};
use crate::{
    service_provider::ServiceContext,
    user_account::upsert::{protected_user_ids, server_user_ids},
    user_on_store::is_setup_admin_on_another_site,
    user_store_join::{
        DeleteUserStoreJoinError, UpsertUserStoreJoinError, delete_user_store_join,
        find_user_store_join, upsert_user_store_join_unchecked, user_store_join_errors,
    },
};
use repository::{
    RepositoryError, StorageConnection, StoreRowRepository, UserAccountRowRepository,
    UserStoreJoinRow, UserStoreJoinRowRepository,
};
use util::uuid::uuid;

pub struct GrantUserStoreAccess {
    pub user_id: String,
    pub store_id: String,
    /// Makes it their default store, and their others not.
    pub is_default: bool,
}

#[derive(Debug, PartialEq)]
pub enum UserStoreAccessError {
    /// Never saved, or deleted.
    UserDoesNotExist,
    StoreDoesNotExist,
    /// The user can't log in to the store, so there is nothing there to change or take away.
    UserDoesNotHaveStore,
    /// The setup admin is only on this server, so can't be given another site's store.
    StoreOnAnotherSite,
    /// The first rule a store join breaks, in the order `user_store_join_errors` checks them.
    Rule(UpsertUserStoreJoinError),
    /// See `protected_user_ids`.
    Protected,
    /// The saving user's last store on this server, so they couldn't log in again.
    LocksOutSelf,
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for UserStoreAccessError {
    fn from(error: RepositoryError) -> Self {
        UserStoreAccessError::DatabaseError(error)
    }
}

/// Lets the user log in to the store. Returns the user with their stores.
pub fn grant_user_store_access(
    ctx: &ServiceContext,
    input: GrantUserStoreAccess,
) -> Result<CentralUser, UserStoreAccessError> {
    ctx.connection
        .transaction_sync(|connection| {
            let GrantUserStoreAccess {
                user_id,
                store_id,
                is_default,
            } = input;
            // A deleted user is found, so the rules refuse them by name.
            if UserAccountRowRepository::new(connection)
                .find_one_by_id(&user_id)?
                .is_none()
            {
                return Err(UserStoreAccessError::UserDoesNotExist);
            }
            let Some(store) = StoreRowRepository::new(connection).find_one_by_id(&store_id)? else {
                return Err(UserStoreAccessError::StoreDoesNotExist);
            };
            if is_setup_admin_on_another_site(connection, &user_id, &store)? {
                return Err(UserStoreAccessError::StoreOnAnotherSite);
            }
            // As the import: only the users the server records its own work as can't be given
            // stores; the setup admin can.
            let server_users = server_user_ids();
            let join = UserStoreJoinRow {
                id: uuid(),
                user_id,
                store_id,
                is_default,
            };
            if let Some(error) = user_store_join_errors(connection, &server_users, None, &join)?
                .into_iter()
                .next()
            {
                return Err(UserStoreAccessError::Rule(error));
            }
            if is_default {
                set_default(connection, &server_users, &join.user_id, None)?;
            }
            upsert_user_store_join_unchecked(connection, None, &join)?;
            user_after(connection, &join.user_id)
        })
        .map_err(|error| error.to_inner_error())
}

/// Takes the store and the store access there away; their other permissions there are kept, as
/// the import keeps them. A default store leaves the user none.
pub fn revoke_user_store_access(
    ctx: &ServiceContext,
    user_id: &str,
    store_id: &str,
) -> Result<CentralUser, UserStoreAccessError> {
    ctx.connection
        .transaction_sync(|connection| {
            let joins = find_user_store_join(connection, user_id, store_id)?;
            if joins.is_empty() {
                return Err(missing(connection, user_id)?);
            }
            let protected = protected_user_ids(connection)?;
            // Legacy mSupply can send a store twice: the last join taken away takes the access.
            for join in joins {
                delete_user_store_join(connection, &protected, &ctx.user_id, &join.id).map_err(
                    |error| match error {
                        DeleteUserStoreJoinError::Protected => UserStoreAccessError::Protected,
                        DeleteUserStoreJoinError::LocksOutSelf => {
                            UserStoreAccessError::LocksOutSelf
                        }
                        DeleteUserStoreJoinError::DatabaseError(error) => {
                            UserStoreAccessError::DatabaseError(error)
                        }
                    },
                )?;
            }
            user_after(connection, user_id)
        })
        .map_err(|error| error.to_inner_error())
}

/// Makes the store the user's default, and their others not.
pub fn set_user_default_store(
    ctx: &ServiceContext,
    user_id: &str,
    store_id: &str,
) -> Result<CentralUser, UserStoreAccessError> {
    ctx.connection
        .transaction_sync(|connection| {
            let Some(default) = find_user_store_join(connection, user_id, store_id)?
                .into_iter()
                .next()
            else {
                return Err(missing(connection, user_id)?);
            };
            set_default(connection, &server_user_ids(), user_id, Some(&default.id))?;
            user_after(connection, user_id)
        })
        .map_err(|error| error.to_inner_error())
}

/// Saves each of the user's joins whose default flag changes so only `default_id` is default, or
/// none. `locked` is who the rules refuse.
fn set_default(
    connection: &StorageConnection,
    locked: &[String],
    user_id: &str,
    default_id: Option<&str>,
) -> Result<(), UserStoreAccessError> {
    let joins = UserStoreJoinRowRepository::new(connection).find_many_by_user_id(user_id)?;
    for saved in joins {
        let is_default = Some(saved.id.as_str()) == default_id;
        if saved.is_default == is_default {
            continue;
        }
        let join = UserStoreJoinRow {
            is_default,
            ..saved.clone()
        };
        if let Some(error) = user_store_join_errors(connection, locked, Some(&saved), &join)?
            .into_iter()
            .next()
        {
            return Err(UserStoreAccessError::Rule(error));
        }
        upsert_user_store_join_unchecked(connection, Some(&saved), &join)?;
    }
    Ok(())
}

/// Why the user has no join to the store.
fn missing(
    connection: &StorageConnection,
    user_id: &str,
) -> Result<UserStoreAccessError, RepositoryError> {
    Ok(match find_user(connection, user_id)? {
        Some(_) => UserStoreAccessError::UserDoesNotHaveStore,
        None => UserStoreAccessError::UserDoesNotExist,
    })
}

fn user_after(
    connection: &StorageConnection,
    user_id: &str,
) -> Result<CentralUser, UserStoreAccessError> {
    find_user(connection, user_id)?.ok_or(UserStoreAccessError::UserDoesNotExist)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        central_records::{
            test_helpers::{changelog_mark, context, logged_since},
            user::tests::{add_user, make_setup_admin},
        },
        user_store_join::has_store_access,
    };
    use chrono::Utc;
    use repository::{
        ChangelogTableName, KeyType, KeyValueStoreRepository, PermissionType, RowActionType,
        StoreRow, UserAccountRow, UserPermissionRow, mock::MockDataInserts,
    };

    /// Stores `store_a` and `store_b` on site 1 and `other` on site 2, and Anna.
    async fn setup(name: &str) -> ServiceContext {
        let ctx = context(name, MockDataInserts::none().names().stores()).await;
        let stores = StoreRowRepository::new(&ctx.connection);
        for (id, site_id) in [("store_a", 1), ("store_b", 1), ("other", 2)] {
            let saved = stores.find_one_by_id(id).unwrap();
            stores
                .upsert_one(&StoreRow {
                    id: id.to_string(),
                    code: id.to_string(),
                    name_id: saved
                        .map(|store| store.name_id)
                        .unwrap_or("name_store_a".to_string()),
                    site_id,
                    ..Default::default()
                })
                .unwrap();
        }
        KeyValueStoreRepository::new(&ctx.connection)
            .set_i32(KeyType::SettingsSyncSiteId, Some(1))
            .unwrap();
        add_user(&ctx.connection, "anna", "anna");
        ctx
    }

    fn grant(user_id: &str, store_id: &str, is_default: bool) -> GrantUserStoreAccess {
        GrantUserStoreAccess {
            user_id: user_id.to_string(),
            store_id: store_id.to_string(),
            is_default,
        }
    }

    /// (store id, default), by store code.
    fn stores(user: &CentralUser) -> Vec<(&str, bool)> {
        user.stores
            .iter()
            .map(|store| (store.store.id.as_str(), store.is_default))
            .collect()
    }

    #[actix_rt::test]
    async fn a_store_given_lets_the_user_log_in_to_it_and_is_logged_for_sync() {
        let ctx = setup("central_records_user_store_grant").await;
        let mark = changelog_mark(&ctx.connection);

        let anna = grant_user_store_access(&ctx, grant("anna", "store_a", true)).unwrap();

        assert_eq!(stores(&anna), [("store_a", true)]);
        assert!(has_store_access(&ctx.connection, "anna", "store_a").unwrap());
        let logged: Vec<_> = logged_since(&ctx.connection, mark)
            .into_iter()
            .map(|(table, _, action)| (table, action))
            .collect();
        assert_eq!(
            logged,
            [
                (ChangelogTableName::UserStoreJoin, RowActionType::Upsert),
                (ChangelogTableName::UserPermission, RowActionType::Upsert),
            ]
        );

        let refused = grant_user_store_access(&ctx, grant("anna", "store_a", false));
        assert!(
            matches!(
                refused,
                Err(UserStoreAccessError::Rule(
                    UpsertUserStoreJoinError::DuplicateJoin { .. }
                ))
            ),
            "{refused:?}"
        );
    }

    #[actix_rt::test]
    async fn a_user_has_at_most_one_default_store() {
        let ctx = setup("central_records_user_store_default").await;
        grant_user_store_access(&ctx, grant("anna", "store_a", true)).unwrap();

        let anna = grant_user_store_access(&ctx, grant("anna", "store_b", true)).unwrap();
        assert_eq!(stores(&anna), [("store_a", false), ("store_b", true)]);

        let anna = set_user_default_store(&ctx, "anna", "store_a").unwrap();
        assert_eq!(stores(&anna), [("store_a", true), ("store_b", false)]);

        // Not the default: the default stays.
        let anna = revoke_user_store_access(&ctx, "anna", "store_b").unwrap();
        assert_eq!(stores(&anna), [("store_a", true)]);
        assert!(!has_store_access(&ctx.connection, "anna", "store_b").unwrap());
    }

    #[actix_rt::test]
    async fn each_rule_has_its_error_and_a_refused_save_changes_nothing() {
        let mut ctx = setup("central_records_user_store_rules").await;
        add_user(&ctx.connection, "admin", "admin");
        add_user(&ctx.connection, util::constants::SYSTEM_USER_ID, "system");
        make_setup_admin(&ctx.connection, "admin");
        UserAccountRowRepository::new(&ctx.connection)
            .upsert_one(&UserAccountRow {
                id: "gone".to_string(),
                username: "gone".to_string(),
                deleted_datetime: Some(Utc::now().naive_utc()),
                ..Default::default()
            })
            .unwrap();
        grant_user_store_access(&ctx, grant("anna", "store_a", true)).unwrap();
        grant_user_store_access(&ctx, grant("admin", "store_a", true)).unwrap();
        ctx.user_id = "anna".to_string();
        let mark = changelog_mark(&ctx.connection);

        for (input, error) in [
            (
                grant("missing", "store_a", false),
                UserStoreAccessError::UserDoesNotExist,
            ),
            (
                grant("anna", "missing", false),
                UserStoreAccessError::StoreDoesNotExist,
            ),
            (
                grant("admin", "other", false),
                UserStoreAccessError::StoreOnAnotherSite,
            ),
            (
                grant("gone", "store_a", false),
                UserStoreAccessError::Rule(UpsertUserStoreJoinError::UserDeleted),
            ),
            (
                grant(util::constants::SYSTEM_USER_ID, "store_a", false),
                UserStoreAccessError::Rule(UpsertUserStoreJoinError::Protected),
            ),
        ] {
            assert_eq!(grant_user_store_access(&ctx, input), Err(error));
        }
        assert_eq!(
            revoke_user_store_access(&ctx, "anna", "store_b"),
            Err(UserStoreAccessError::UserDoesNotHaveStore)
        );
        assert_eq!(
            set_user_default_store(&ctx, "missing", "store_a"),
            Err(UserStoreAccessError::UserDoesNotExist)
        );
        // Anna's only store on this site.
        assert_eq!(
            revoke_user_store_access(&ctx, "anna", "store_a"),
            Err(UserStoreAccessError::LocksOutSelf)
        );
        assert_eq!(
            revoke_user_store_access(&ctx, "admin", "store_a"),
            Err(UserStoreAccessError::Protected)
        );
        assert_eq!(logged_since(&ctx.connection, mark), []);
        assert!(has_store_access(&ctx.connection, "anna", "store_a").unwrap());
    }

    #[actix_rt::test]
    async fn taking_a_store_away_takes_its_access_and_keeps_other_permissions() {
        let ctx = setup("central_records_user_store_revoke").await;
        grant_user_store_access(&ctx, grant("anna", "store_a", true)).unwrap();
        let reading = UserPermissionRow {
            id: "reading".to_string(),
            user_id: "anna".to_string(),
            store_id: Some("store_a".to_string()),
            permission: PermissionType::StocktakeQuery,
            context_id: None,
        };
        repository::UserPermissionRowRepository::new(&ctx.connection)
            .upsert_one(&reading)
            .unwrap();
        let mark = changelog_mark(&ctx.connection);

        let anna = revoke_user_store_access(&ctx, "anna", "store_a").unwrap();

        assert_eq!(stores(&anna), []);
        assert!(!has_store_access(&ctx.connection, "anna", "store_a").unwrap());
        assert_eq!(
            repository::UserPermissionRowRepository::new(&ctx.connection)
                .find_one_by_id("reading")
                .unwrap(),
            Some(reading)
        );
        let logged: Vec<_> = logged_since(&ctx.connection, mark)
            .into_iter()
            .map(|(table, _, action)| (table, action))
            .collect();
        assert_eq!(
            logged,
            [
                (ChangelogTableName::UserStoreJoin, RowActionType::Delete),
                (ChangelogTableName::UserPermission, RowActionType::Delete),
            ]
        );
    }
}
