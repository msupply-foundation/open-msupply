//! A user's permissions in one store, set as a whole: the permissions given are added and the
//! ones left out are taken away (deleted, as the import's `delete` column deletes them), under
//! the import's rules and its lock-out checks. Only permissions without a context (a program)
//! are set here, and never store access: `user_store_join` gives and takes that with the store.

use super::user::{CentralUser, find_user, permission_order};
use crate::{
    service_provider::ServiceContext,
    user_account::upsert::{protected_user_ids, server_user_ids},
    user_on_store::is_setup_admin_on_another_site,
    user_permission::{
        DeleteUserPermissionError, UpsertUserPermissionError, delete_user_permission,
        new_user_permission_id, upsert_user_permission_unchecked, user_permission_errors,
    },
    user_store_join::has_store_access,
};
use repository::{
    EqualFilter, PermissionType, RepositoryError, StoreRowRepository, UserAccountRowRepository,
    UserPermissionFilter, UserPermissionRepository, UserPermissionRow,
};

pub struct SetUserStorePermissions {
    pub user_id: String,
    pub store_id: String,
    /// Every permission the user is to have in the store. Store access is ignored: having the
    /// store is having it.
    pub permissions: Vec<PermissionType>,
}

#[derive(Debug, PartialEq)]
pub enum SetUserStorePermissionsError {
    /// Never saved, or deleted.
    UserDoesNotExist,
    StoreDoesNotExist,
    /// Give the user the store first: a permission in a store they can't log in to does nothing.
    UserDoesNotHaveStore,
    /// The setup admin is only on this server, so can't be given permissions in another site's
    /// store.
    StoreOnAnotherSite,
    /// The first rule a permission given breaks, in the order `user_permission_errors` checks
    /// them.
    Rule(UpsertUserPermissionError),
    /// See `protected_user_ids`: their permissions can be added to, not taken away.
    Protected,
    /// Takes away the saving user's last server-admin or central-data edit permission.
    LocksOutSelf {
        permission: PermissionType,
    },
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for SetUserStorePermissionsError {
    fn from(error: RepositoryError) -> Self {
        SetUserStorePermissionsError::DatabaseError(error)
    }
}

/// Returns the user with their stores and permissions.
pub fn set_user_store_permissions(
    ctx: &ServiceContext,
    input: SetUserStorePermissions,
) -> Result<CentralUser, SetUserStorePermissionsError> {
    use SetUserStorePermissionsError as Error;
    ctx.connection
        .transaction_sync(|connection| {
            let SetUserStorePermissions {
                user_id,
                store_id,
                permissions,
            } = input;
            if UserAccountRowRepository::new(connection)
                .find_one_by_id(&user_id)?
                .is_none_or(|user| user.deleted_datetime.is_some())
            {
                return Err(Error::UserDoesNotExist);
            }
            let Some(store) = StoreRowRepository::new(connection).find_one_by_id(&store_id)? else {
                return Err(Error::StoreDoesNotExist);
            };
            if !has_store_access(connection, &user_id, &store_id)? {
                return Err(Error::UserDoesNotHaveStore);
            }

            let mut wanted: Vec<PermissionType> = permissions
                .into_iter()
                .filter(|permission| *permission != PermissionType::StoreAccess)
                .collect();
            wanted.sort_by_key(permission_order);
            wanted.dedup();
            let held: Vec<UserPermissionRow> = UserPermissionRepository::new(connection)
                .query_by_filter(UserPermissionFilter {
                    user_id: Some(EqualFilter::equal_to(user_id.clone())),
                    store_id: Some(EqualFilter::equal_to(store_id.clone())),
                    has_context: Some(false),
                    ..Default::default()
                })?
                .into_iter()
                .filter(|held| held.permission != PermissionType::StoreAccess)
                .collect();

            let adds: Vec<PermissionType> = wanted
                .iter()
                .filter(|permission| !held.iter().any(|held| held.permission == **permission))
                .cloned()
                .collect();
            if !adds.is_empty() && is_setup_admin_on_another_site(connection, &user_id, &store)? {
                return Err(Error::StoreOnAnotherSite);
            }
            // As the import: only the users the server records its own work as can't be given
            // permissions; the setup admin can.
            let server_users = server_user_ids();
            for permission in adds {
                let mut row = UserPermissionRow {
                    id: String::new(),
                    user_id: user_id.clone(),
                    store_id: Some(store_id.clone()),
                    permission,
                    context_id: None,
                };
                row.id = new_user_permission_id(&row);
                if let Some(error) = user_permission_errors(connection, &server_users, None, &row)?
                    .into_iter()
                    .next()
                {
                    return Err(Error::Rule(error));
                }
                upsert_user_permission_unchecked(connection, &row)?;
            }

            let protected = protected_user_ids(connection)?;
            for removed in held
                .into_iter()
                .filter(|held| !wanted.contains(&held.permission))
            {
                delete_user_permission(connection, &protected, &ctx.user_id, &removed.id).map_err(
                    |error| match error {
                        DeleteUserPermissionError::Protected => Error::Protected,
                        DeleteUserPermissionError::LocksOutSelf => Error::LocksOutSelf {
                            permission: removed.permission.clone(),
                        },
                        DeleteUserPermissionError::DatabaseError(error) => {
                            Error::DatabaseError(error)
                        }
                    },
                )?;
            }
            find_user(connection, &user_id)?.ok_or(Error::UserDoesNotExist)
        })
        .map_err(|error| error.to_inner_error())
}

/// Every permission `set_user_store_permissions` sets, in `PermissionType` order.
pub fn permission_types() -> Vec<PermissionType> {
    PermissionType::known_iter()
        .filter(|permission| *permission != PermissionType::StoreAccess)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::central_records::{
        test_helpers::{changelog_mark, context, logged_since},
        user::tests::{add_user, make_setup_admin},
        user_store_join::{GrantUserStoreAccess, grant_user_store_access},
    };
    use repository::{
        ChangelogTableName, ContextRow, ContextRowRepository, KeyType, KeyValueStoreRepository,
        RowActionType, StorageConnection, UserPermissionRowRepository, mock::MockDataInserts,
    };

    /// Anna and the setup admin with `store_a`, on site 1.
    async fn setup(name: &str) -> ServiceContext {
        let ctx = context(name, MockDataInserts::none().names().stores()).await;
        KeyValueStoreRepository::new(&ctx.connection)
            .set_i32(KeyType::SettingsSyncSiteId, Some(1))
            .unwrap();
        repository::StoreRowRepository::new(&ctx.connection)
            .upsert_one(&repository::StoreRow {
                site_id: 1,
                ..StoreRowRepository::new(&ctx.connection)
                    .find_one_by_id("store_a")
                    .unwrap()
                    .unwrap()
            })
            .unwrap();
        for id in ["anna", "admin"] {
            add_user(&ctx.connection, id, id);
            grant_user_store_access(
                &ctx,
                GrantUserStoreAccess {
                    user_id: id.to_string(),
                    store_id: "store_a".to_string(),
                    is_default: true,
                },
            )
            .unwrap();
        }
        make_setup_admin(&ctx.connection, "admin");
        ctx
    }

    fn set(user_id: &str, permissions: &[PermissionType]) -> SetUserStorePermissions {
        SetUserStorePermissions {
            user_id: user_id.to_string(),
            store_id: "store_a".to_string(),
            permissions: permissions.to_vec(),
        }
    }

    fn held(user: &CentralUser) -> Vec<PermissionType> {
        user.stores[0].permissions.clone()
    }

    fn all_rows(connection: &StorageConnection, user_id: &str) -> Vec<UserPermissionRow> {
        let mut rows = UserPermissionRepository::new(connection)
            .query_by_filter(UserPermissionFilter {
                user_id: Some(EqualFilter::equal_to(user_id.to_string())),
                ..Default::default()
            })
            .unwrap();
        rows.sort_by(|a, b| a.id.cmp(&b.id));
        rows
    }

    #[actix_rt::test]
    async fn the_permissions_given_replace_the_ones_held_and_are_logged_for_sync() {
        let ctx = setup("central_records_user_permission_set").await;
        // In a program: left as it is.
        ContextRowRepository::new(&ctx.connection)
            .upsert_one(&ContextRow {
                id: "program".to_string(),
                name: "Program".to_string(),
            })
            .unwrap();
        let in_program = UserPermissionRow {
            id: "in_program".to_string(),
            user_id: "anna".to_string(),
            store_id: Some("store_a".to_string()),
            permission: PermissionType::DocumentQuery,
            context_id: Some("program".to_string()),
        };
        UserPermissionRowRepository::new(&ctx.connection)
            .upsert_one(&in_program)
            .unwrap();
        let mark = changelog_mark(&ctx.connection);

        let anna = set_user_store_permissions(
            &ctx,
            set(
                "anna",
                &[
                    PermissionType::StocktakeMutate,
                    PermissionType::StocktakeQuery,
                    PermissionType::StocktakeQuery,
                ],
            ),
        )
        .unwrap();
        assert_eq!(
            held(&anna),
            [
                PermissionType::StocktakeQuery,
                PermissionType::StocktakeMutate
            ]
        );
        let logged: Vec<_> = logged_since(&ctx.connection, mark)
            .into_iter()
            .map(|(table, _, action)| (table, action))
            .collect();
        assert_eq!(
            logged,
            [
                (ChangelogTableName::UserPermission, RowActionType::Upsert),
                (ChangelogTableName::UserPermission, RowActionType::Upsert),
            ]
        );

        let mark = changelog_mark(&ctx.connection);
        let anna = set_user_store_permissions(
            &ctx,
            set(
                "anna",
                &[PermissionType::StocktakeQuery, PermissionType::Report],
            ),
        )
        .unwrap();
        assert_eq!(
            held(&anna),
            [PermissionType::StocktakeQuery, PermissionType::Report]
        );
        let logged: Vec<_> = logged_since(&ctx.connection, mark)
            .into_iter()
            .map(|(table, _, action)| (table, action))
            .collect();
        assert_eq!(
            logged,
            [
                (ChangelogTableName::UserPermission, RowActionType::Upsert),
                (ChangelogTableName::UserPermission, RowActionType::Delete),
            ]
        );

        // None at all: store access and the program's permission stay.
        let anna = set_user_store_permissions(&ctx, set("anna", &[])).unwrap();
        assert_eq!(held(&anna), []);
        let rows = all_rows(&ctx.connection, "anna");
        assert!(rows.contains(&in_program));
        assert!(
            rows.iter()
                .any(|row| row.permission == PermissionType::StoreAccess)
        );
        assert_eq!(rows.len(), 2);
    }

    #[actix_rt::test]
    async fn each_rule_has_its_error_and_a_refused_save_changes_nothing() {
        let mut ctx = setup("central_records_user_permission_rules").await;
        add_user(&ctx.connection, "ben", "ben");
        set_user_store_permissions(&ctx, set("anna", &[PermissionType::ServerAdmin])).unwrap();
        set_user_store_permissions(&ctx, set("admin", &[PermissionType::ServerAdmin])).unwrap();
        ctx.user_id = "anna".to_string();
        let anna_before = all_rows(&ctx.connection, "anna");
        let mark = changelog_mark(&ctx.connection);

        let refused =
            |input: SetUserStorePermissions| set_user_store_permissions(&ctx, input).unwrap_err();
        assert_eq!(
            refused(set("missing", &[])),
            SetUserStorePermissionsError::UserDoesNotExist
        );
        assert_eq!(
            refused(SetUserStorePermissions {
                store_id: "missing".to_string(),
                ..set("anna", &[])
            }),
            SetUserStorePermissionsError::StoreDoesNotExist
        );
        assert_eq!(
            refused(set("ben", &[PermissionType::Report])),
            SetUserStorePermissionsError::UserDoesNotHaveStore
        );
        // Anna's only server-admin permission.
        assert_eq!(
            refused(set("anna", &[PermissionType::Report])),
            SetUserStorePermissionsError::LocksOutSelf {
                permission: PermissionType::ServerAdmin
            }
        );
        // The setup admin's can be added to but not taken away.
        assert_eq!(
            refused(set("admin", &[PermissionType::Report])),
            SetUserStorePermissionsError::Protected
        );
        assert_eq!(all_rows(&ctx.connection, "anna"), anna_before);
        assert_eq!(logged_since(&ctx.connection, mark), []);

        let admin = set_user_store_permissions(
            &ctx,
            set(
                "admin",
                &[PermissionType::ServerAdmin, PermissionType::Report],
            ),
        )
        .unwrap();
        assert_eq!(
            held(&admin),
            [PermissionType::ServerAdmin, PermissionType::Report]
        );
    }

    #[test]
    fn every_known_permission_but_store_access_can_be_set() {
        let types = permission_types();
        assert!(!types.contains(&PermissionType::StoreAccess));
        assert_eq!(types.len(), PermissionType::known_iter().count() - 1);
    }
}
