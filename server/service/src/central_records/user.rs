//! Users of a standalone central server, the stores they can log in to and their permissions
//! there, as the import's `user`, `user_store_join` and `user_permission` sheets set them. This
//! module saves the user; `user_store_join` and `user_permission` save their stores and
//! permissions, and every save returns the user as `user` reads them.
//!
//! The users the server needs, `protected_user_ids`, are never changed here, as the import never
//! changes them, but for the setup admin's password (`set_user_password`). Password hashing is slow, so it runs before the transaction: callers run these
//! functions off the async workers.

use crate::{
    ListError, ListResult, NullableUpdate,
    central_data::OpenSessions,
    get_pagination_or_default, i64_to_u32, nullable_update,
    service_provider::ServiceContext,
    user_account::{
        UserAccountService,
        upsert::{
            DeleteUserError, UpsertUserError, delete_user as delete, ends_sessions,
            protected_user_ids, save_user_unchecked, server_user_ids, user_errors,
        },
    },
};
use repository::{
    EqualFilter, LanguageType, PaginationOption, PermissionType, RepositoryError,
    StorageConnection, StoreFilter, StoreRepository, StoreRow, StringFilter, TransactionError,
    UserAccountFilter, UserAccountRow, UserAccountRowRepository, UserAccountSort,
    UserPermissionFilter, UserPermissionRepository, UserStoreJoinFilter, UserStoreJoinRepository,
};
use std::{collections::HashMap, sync::PoisonError};

/// A user as the Configure screens show them.
#[derive(Debug, PartialEq, Clone)]
pub struct CentralUser {
    pub user: UserAccountRow,
    /// In `protected_user_ids`, so nothing here changes them but, for the setup admin, their
    /// password.
    pub is_protected: bool,
    /// The stores they can log in to, by store code.
    pub stores: Vec<CentralUserStore>,
}

#[derive(Debug, PartialEq, Clone)]
pub struct CentralUserStore {
    pub store: StoreRow,
    pub store_name: String,
    pub is_default: bool,
    /// Their permissions there without a context (a program), in `PermissionType` order. Store
    /// access isn't listed: having the store is having it.
    pub permissions: Vec<PermissionType>,
}

#[derive(Default)]
pub struct UserListFilter {
    /// In the username, first name or last name, in any letter case.
    pub search: Option<String>,
    pub is_active: Option<bool>,
    /// Users who can log in to this store.
    pub store_id: Option<String>,
}

pub struct InsertUser {
    pub id: String,
    pub username: String,
    pub password: String,
    pub email: Option<String>,
    pub language: LanguageType,
    pub first_name: Option<String>,
    pub last_name: Option<String>,
    pub phone_number: Option<String>,
    pub job_title: Option<String>,
    pub is_active: bool,
}

/// `None` keeps the saved value. The password is set with `set_user_password`.
#[derive(Default)]
pub struct UpdateUser {
    pub id: String,
    pub username: Option<String>,
    pub email: Option<NullableUpdate<String>>,
    pub language: Option<LanguageType>,
    pub first_name: Option<NullableUpdate<String>>,
    pub last_name: Option<NullableUpdate<String>>,
    pub phone_number: Option<NullableUpdate<String>>,
    pub job_title: Option<NullableUpdate<String>>,
    /// An inactive user can't log in, and their open sessions end.
    pub is_active: Option<bool>,
}

#[derive(Debug, PartialEq)]
pub enum SaveUserError {
    UserAlreadyExists,
    /// Never saved, or deleted.
    UserDoesNotExist,
    /// See `protected_user_ids`.
    Protected,
    PasswordRequired,
    /// The saving user can't delete themselves, or they couldn't log in again.
    DeletingSelf,
    /// The first rule the user breaks, in the order `user_errors` checks them.
    Rule(UpsertUserError),
    PasswordHashError(String),
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for SaveUserError {
    fn from(error: RepositoryError) -> Self {
        SaveUserError::DatabaseError(error)
    }
}

/// A page of users, inactive ones too: neither deleted users nor the users the server records
/// its own work as, who never log in. The setup admin is listed, marked protected.
pub fn users(
    ctx: &ServiceContext,
    pagination: Option<PaginationOption>,
    filter: UserListFilter,
    sort: Option<UserAccountSort>,
) -> Result<ListResult<CentralUser>, ListError> {
    let pagination = get_pagination_or_default(pagination)?;
    let UserListFilter {
        search,
        is_active,
        store_id,
    } = filter;
    let filter = UserAccountFilter {
        id: Some(EqualFilter::not_equal_all(server_user_ids())),
        username_or_name: search
            .as_deref()
            .map(str::trim)
            .filter(|text| !text.is_empty())
            .map(StringFilter::like),
        is_active,
        is_deleted: Some(false),
        store_id: store_id.map(EqualFilter::equal_to),
    };
    let repo = UserAccountRowRepository::new(&ctx.connection);
    let rows = repo.query(pagination, filter.clone(), sort)?;
    Ok(ListResult {
        rows: with_stores(&ctx.connection, rows)?,
        count: i64_to_u32(repo.count(filter)?),
    })
}

/// `None` for a user never saved, or deleted.
pub fn user(ctx: &ServiceContext, id: &str) -> Result<Option<CentralUser>, RepositoryError> {
    find_user(&ctx.connection, id)
}

pub(super) fn find_user(
    connection: &StorageConnection,
    id: &str,
) -> Result<Option<CentralUser>, RepositoryError> {
    let Some(row) = UserAccountRowRepository::new(connection)
        .find_one_by_id(id)?
        .filter(|row| row.deleted_datetime.is_none())
    else {
        return Ok(None);
    };
    Ok(with_stores(connection, vec![row])?.pop())
}

/// Reads every user's stores and permissions in one query each, keeping the users' order.
fn with_stores(
    connection: &StorageConnection,
    users: Vec<UserAccountRow>,
) -> Result<Vec<CentralUser>, RepositoryError> {
    if users.is_empty() {
        return Ok(Vec::new());
    }
    let protected = protected_user_ids(connection)?;
    let user_ids: Vec<String> = users.iter().map(|user| user.id.clone()).collect();
    let joins = UserStoreJoinRepository::new(connection).query_by_filter(UserStoreJoinFilter {
        user_id: Some(EqualFilter::equal_any(user_ids.clone())),
        ..Default::default()
    })?;
    let mut store_ids: Vec<String> = joins.iter().map(|join| join.store_id.clone()).collect();
    store_ids.sort();
    store_ids.dedup();
    let stores: HashMap<String, (StoreRow, String)> = StoreRepository::new(connection)
        .query_by_filter(StoreFilter::new().id(EqualFilter::equal_any(store_ids)))?
        .into_iter()
        .map(|store| {
            (
                store.store_row.id.clone(),
                (store.store_row, store.name_row.name),
            )
        })
        .collect();
    let permissions =
        UserPermissionRepository::new(connection).query_by_filter(UserPermissionFilter {
            user_id: Some(EqualFilter::equal_any(user_ids)),
            has_context: Some(false),
            ..Default::default()
        })?;

    // (user id, store id) to the permissions held there.
    let mut held: HashMap<(String, String), Vec<PermissionType>> = HashMap::new();
    for permission in permissions {
        let Some(store_id) = permission.store_id else {
            continue;
        };
        if permission.permission == PermissionType::StoreAccess {
            continue;
        }
        held.entry((permission.user_id, store_id))
            .or_default()
            .push(permission.permission);
    }
    let mut user_stores: HashMap<String, Vec<CentralUserStore>> = HashMap::new();
    for join in joins {
        let Some((store, store_name)) = stores.get(&join.store_id) else {
            continue;
        };
        let stores = user_stores.entry(join.user_id.clone()).or_default();
        // Legacy mSupply can send a store twice: it's listed once, default if either is.
        if let Some(listed) = stores.iter_mut().find(|listed| listed.store.id == store.id) {
            listed.is_default |= join.is_default;
            continue;
        }
        let mut permissions = held
            .remove(&(join.user_id, join.store_id))
            .unwrap_or_default();
        permissions.sort_by_key(permission_order);
        permissions.dedup();
        stores.push(CentralUserStore {
            store: store.clone(),
            store_name: store_name.clone(),
            is_default: join.is_default,
            permissions,
        });
    }

    Ok(users
        .into_iter()
        .map(|user| {
            let mut stores = user_stores.remove(&user.id).unwrap_or_default();
            stores.sort_by(|a, b| (&a.store.code, &a.store.id).cmp(&(&b.store.code, &b.store.id)));
            CentralUser {
                is_protected: protected.contains(&user.id),
                user,
                stores,
            }
        })
        .collect())
}

/// Where the permission is declared in `PermissionType`.
pub(super) fn permission_order(permission: &PermissionType) -> usize {
    PermissionType::known_iter()
        .position(|known| known == *permission)
        .unwrap_or(usize::MAX)
}

/// Hashes the password first, outside the transaction.
pub fn insert_user(ctx: &ServiceContext, input: InsertUser) -> Result<CentralUser, SaveUserError> {
    let hashed_password = hash(&input.password)?;
    let user = ctx
        .connection
        .transaction_sync(|connection| {
            let repo = UserAccountRowRepository::new(connection);
            if repo.find_one_by_id(&input.id)?.is_some() {
                return Err(SaveUserError::UserAlreadyExists);
            }
            // By id even though it's not saved, so a user the server needs can't be made here.
            if protected_user_ids(connection)?.contains(&input.id) {
                return Err(SaveUserError::Protected);
            }
            let InsertUser {
                id,
                username,
                password: _,
                email,
                language,
                first_name,
                last_name,
                phone_number,
                job_title,
                is_active,
            } = input;
            let user = UserAccountRow {
                id,
                username,
                hashed_password,
                email: not_blank(email),
                language,
                first_name: not_blank(first_name),
                last_name: not_blank(last_name),
                phone_number: not_blank(phone_number),
                job_title: not_blank(job_title),
                last_successful_sync: None,
                is_active,
                deleted_datetime: None,
            };
            save(connection, &ctx.user_id, None, &user)?;
            Ok(user)
        })
        .map_err(|error: TransactionError<SaveUserError>| error.to_inner_error())?;
    Ok(read_back(&ctx.connection, user)?)
}

/// Making a user inactive ends their open sessions.
pub fn update_user(
    ctx: &ServiceContext,
    sessions: &OpenSessions,
    input: UpdateUser,
) -> Result<CentralUser, SaveUserError> {
    let (saved, user) = ctx
        .connection
        .transaction_sync(|connection| {
            let saved = find_changeable(connection, &input.id)?;
            let UpdateUser {
                id: _,
                username,
                email,
                language,
                first_name,
                last_name,
                phone_number,
                job_title,
                is_active,
            } = input;
            let user = UserAccountRow {
                id: saved.id.clone(),
                username: username.unwrap_or_else(|| saved.username.clone()),
                hashed_password: saved.hashed_password.clone(),
                email: not_blank(nullable_update(&email, saved.email.clone())),
                language: language.unwrap_or_else(|| saved.language.clone()),
                first_name: not_blank(nullable_update(&first_name, saved.first_name.clone())),
                last_name: not_blank(nullable_update(&last_name, saved.last_name.clone())),
                phone_number: not_blank(nullable_update(&phone_number, saved.phone_number.clone())),
                job_title: not_blank(nullable_update(&job_title, saved.job_title.clone())),
                last_successful_sync: saved.last_successful_sync,
                is_active: is_active.unwrap_or(saved.is_active),
                deleted_datetime: None,
            };
            save(connection, &ctx.user_id, Some(&saved), &user)?;
            Ok((saved, user))
        })
        .map_err(|error: TransactionError<SaveUserError>| error.to_inner_error())?;
    if ends_sessions(Some(&saved), &user) {
        end_sessions(sessions, &user);
    }
    Ok(read_back(&ctx.connection, user)?)
}

/// Hashes the password first, outside the transaction. Ends the user's open sessions but
/// `sessions.keep`, the caller's own when they set their own password, as the import does.
///
/// The setup admin's password can be set too, though the rest of them is protected: it's the
/// password typed at setup, and the one admin user is used on every site. The save is logged for
/// sync like any user's, so their account, new password hash included, goes to every site. The
/// users the server records its own work as never log in, and stay refused.
pub fn set_user_password(
    ctx: &ServiceContext,
    sessions: &OpenSessions,
    id: &str,
    password: &str,
) -> Result<CentralUser, SaveUserError> {
    let hashed_password = hash(password)?;
    let (saved, user) = ctx
        .connection
        .transaction_sync(|connection| {
            let saved = find_saved(connection, id)?;
            if server_user_ids().contains(&saved.id) {
                return Err(SaveUserError::Protected);
            }
            let user = UserAccountRow {
                hashed_password,
                ..saved.clone()
            };
            save(connection, &ctx.user_id, Some(&saved), &user)?;
            Ok((saved, user))
        })
        .map_err(|error: TransactionError<SaveUserError>| error.to_inner_error())?;
    if ends_sessions(Some(&saved), &user) {
        end_sessions(sessions, &user);
    }
    Ok(read_back(&ctx.connection, user)?)
}

/// Marks the user deleted, so they stay on what refers to them but can't log in, and ends their
/// open sessions. Returns their id.
pub fn delete_user(
    ctx: &ServiceContext,
    sessions: &OpenSessions,
    id: &str,
) -> Result<String, SaveUserError> {
    let saved = ctx
        .connection
        .transaction_sync(|connection| {
            let saved = find_changeable(connection, id)?;
            delete(connection, &ctx.user_id, id).map_err(|error| match error {
                DeleteUserError::Protected => SaveUserError::Protected,
                DeleteUserError::DeletingSelf => SaveUserError::DeletingSelf,
                DeleteUserError::DatabaseError(error) => SaveUserError::DatabaseError(error),
            })?;
            Ok(saved)
        })
        .map_err(|error: TransactionError<SaveUserError>| error.to_inner_error())?;
    end_sessions(sessions, &saved);
    Ok(saved.id)
}

/// A saved user, not deleted.
fn find_saved(connection: &StorageConnection, id: &str) -> Result<UserAccountRow, SaveUserError> {
    UserAccountRowRepository::new(connection)
        .find_one_by_id(id)?
        .filter(|saved| saved.deleted_datetime.is_none())
        .ok_or(SaveUserError::UserDoesNotExist)
}

/// A saved user, not deleted, that isn't protected.
fn find_changeable(
    connection: &StorageConnection,
    id: &str,
) -> Result<UserAccountRow, SaveUserError> {
    let saved = find_saved(connection, id)?;
    if protected_user_ids(connection)?.contains(&saved.id) {
        return Err(SaveUserError::Protected);
    }
    Ok(saved)
}

fn save(
    connection: &StorageConnection,
    by: &str,
    saved: Option<&UserAccountRow>,
    user: &UserAccountRow,
) -> Result<(), SaveUserError> {
    if let Some(error) = user_errors(connection, by, saved, user)?.into_iter().next() {
        return Err(SaveUserError::Rule(error));
    }
    save_user_unchecked(connection, user)?;
    Ok(())
}

fn read_back(
    connection: &StorageConnection,
    user: UserAccountRow,
) -> Result<CentralUser, RepositoryError> {
    Ok(with_stores(connection, vec![user])?
        .pop()
        .ok_or(RepositoryError::NotFound)?)
}

/// Bcrypt, slow on purpose. A blank password is refused first.
fn hash(password: &str) -> Result<String, SaveUserError> {
    if password.trim().is_empty() {
        return Err(SaveUserError::PasswordRequired);
    }
    UserAccountService::hash_password(password)
        .map_err(|error| SaveUserError::PasswordHashError(error.to_string()))
}

/// Once saved, as the import ends them.
fn end_sessions(sessions: &OpenSessions, user: &UserAccountRow) {
    // Saved by now, so a poisoned lock still ends them rather than fail the save.
    sessions
        .store
        .write()
        .unwrap_or_else(PoisonError::into_inner)
        .revoke_after_account_change(&user.id, &user.hashed_password, sessions.keep.as_deref());
}

/// A blank optional text is no text, as the import reads a blank cell.
fn not_blank(text: Option<String>) -> Option<String> {
    text.map(|text| text.trim().to_string())
        .filter(|text| !text.is_empty())
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use crate::{
        central_records::test_helpers::{changelog_mark, context, logged_since},
        session_store::SessionStore,
        user_account::upsert::UsernameError,
    };
    use repository::{
        ChangelogTableName, KeyType, KeyValueStoreRepository, RowActionType, StoreRowRepository,
        UserStoreJoinRow, UserStoreJoinRowRepository, mock::MockDataInserts,
    };
    use std::sync::{Arc, RwLock};
    use util::constants::SYSTEM_USER_ID;

    pub(crate) fn no_sessions() -> OpenSessions {
        OpenSessions {
            store: Arc::new(RwLock::new(SessionStore::new())),
            keep: None,
        }
    }

    /// Saved straight to the repository, so tests that don't need a password skip bcrypt.
    pub(crate) fn add_user(connection: &StorageConnection, id: &str, username: &str) {
        UserAccountRowRepository::new(connection)
            .upsert_one(&UserAccountRow {
                id: id.to_string(),
                username: username.to_string(),
                hashed_password: "hash".to_string(),
                ..Default::default()
            })
            .unwrap();
    }

    pub(crate) fn make_setup_admin(connection: &StorageConnection, id: &str) {
        KeyValueStoreRepository::new(connection)
            .set_string(KeyType::StandaloneCentralAdminUserId, Some(id.to_string()))
            .unwrap();
    }

    fn anna() -> InsertUser {
        InsertUser {
            id: "anna".to_string(),
            username: "anna".to_string(),
            password: "secret".to_string(),
            email: Some("anna@example.org".to_string()),
            language: LanguageType::French,
            first_name: Some("Anna".to_string()),
            last_name: Some("Smith".to_string()),
            phone_number: Some(" ".to_string()),
            job_title: Some("Pharmacist".to_string()),
            is_active: true,
        }
    }

    #[actix_rt::test]
    async fn a_new_user_is_saved_with_a_hashed_password_and_logged_for_sync() {
        let ctx = context("central_records_user_insert", MockDataInserts::none()).await;
        let mark = changelog_mark(&ctx.connection);

        let user = insert_user(&ctx, anna()).unwrap();

        assert_eq!(user.user.username, "anna");
        assert_eq!(user.user.language, LanguageType::French);
        assert_eq!(user.user.first_name, Some("Anna".to_string()));
        // A blank optional text is none.
        assert_eq!(user.user.phone_number, None);
        assert!(user.user.is_active);
        assert!(!user.is_protected);
        assert_eq!(user.stores, []);
        assert!(UserAccountService::password_matches(
            "secret",
            &user.user.hashed_password
        ));
        assert_eq!(
            logged_since(&ctx.connection, mark),
            [(
                ChangelogTableName::UserAccount,
                "anna".to_string(),
                RowActionType::Upsert
            )]
        );

        assert_eq!(
            insert_user(&ctx, anna()),
            Err(SaveUserError::UserAlreadyExists)
        );
    }

    #[actix_rt::test]
    async fn a_new_user_needs_a_password_and_a_username_no_one_has() {
        let ctx = context("central_records_user_insert_rules", MockDataInserts::none()).await;
        add_user(&ctx.connection, "ben", "Ben");
        make_setup_admin(&ctx.connection, "admin");
        let mark = changelog_mark(&ctx.connection);

        assert_eq!(
            insert_user(
                &ctx,
                InsertUser {
                    password: " ".to_string(),
                    ..anna()
                }
            ),
            Err(SaveUserError::PasswordRequired)
        );
        assert_eq!(
            insert_user(
                &ctx,
                InsertUser {
                    username: "BEN".to_string(),
                    ..anna()
                }
            ),
            Err(SaveUserError::Rule(UpsertUserError::Username(
                UsernameError::Duplicate {
                    other_id: "ben".to_string()
                }
            )))
        );
        // The setup admin's id, though their row isn't saved.
        assert_eq!(
            insert_user(
                &ctx,
                InsertUser {
                    id: "admin".to_string(),
                    ..anna()
                }
            ),
            Err(SaveUserError::Protected)
        );
        assert_eq!(logged_since(&ctx.connection, mark), []);
    }

    #[actix_rt::test]
    async fn an_update_changes_only_what_it_is_given() {
        let ctx = context("central_records_user_update", MockDataInserts::none()).await;
        add_user(&ctx.connection, "anna", "anna");
        let saved = UserAccountRowRepository::new(&ctx.connection)
            .find_one_by_id("anna")
            .unwrap()
            .unwrap();

        let updated = update_user(
            &ctx,
            &no_sessions(),
            UpdateUser {
                id: "anna".to_string(),
                first_name: Some(NullableUpdate {
                    value: Some("Anna".to_string()),
                }),
                language: Some(LanguageType::Spanish),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            updated.user,
            UserAccountRow {
                first_name: Some("Anna".to_string()),
                language: LanguageType::Spanish,
                ..saved.clone()
            }
        );

        let cleared = update_user(
            &ctx,
            &no_sessions(),
            UpdateUser {
                id: "anna".to_string(),
                first_name: Some(NullableUpdate { value: None }),
                is_active: Some(false),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(cleared.user.first_name, None);
        assert_eq!(cleared.user.language, LanguageType::Spanish);
        assert!(!cleared.user.is_active);

        assert_eq!(
            update_user(
                &ctx,
                &no_sessions(),
                UpdateUser {
                    id: "missing".to_string(),
                    ..Default::default()
                }
            ),
            Err(SaveUserError::UserDoesNotExist)
        );
    }

    #[actix_rt::test]
    async fn protected_users_and_the_saving_user_are_guarded() {
        let mut ctx = context("central_records_user_protected", MockDataInserts::none()).await;
        add_user(&ctx.connection, "admin", "admin");
        add_user(&ctx.connection, "anna", "anna");
        add_user(&ctx.connection, SYSTEM_USER_ID, "system");
        make_setup_admin(&ctx.connection, "admin");
        ctx.user_id = "anna".to_string();
        let mark = changelog_mark(&ctx.connection);

        for id in ["admin", SYSTEM_USER_ID] {
            assert_eq!(
                update_user(
                    &ctx,
                    &no_sessions(),
                    UpdateUser {
                        id: id.to_string(),
                        job_title: Some(NullableUpdate {
                            value: Some("Boss".to_string())
                        }),
                        ..Default::default()
                    }
                ),
                Err(SaveUserError::Protected),
                "{id}"
            );
            assert_eq!(
                delete_user(&ctx, &no_sessions(), id),
                Err(SaveUserError::Protected),
                "{id}"
            );
        }
        assert_eq!(
            update_user(
                &ctx,
                &no_sessions(),
                UpdateUser {
                    id: "anna".to_string(),
                    is_active: Some(false),
                    ..Default::default()
                }
            ),
            Err(SaveUserError::Rule(UpsertUserError::LocksOutSelf))
        );
        assert_eq!(
            delete_user(&ctx, &no_sessions(), "anna"),
            Err(SaveUserError::DeletingSelf)
        );
        assert_eq!(logged_since(&ctx.connection, mark), []);
    }

    #[actix_rt::test]
    async fn a_new_password_or_an_inactive_user_ends_their_sessions() {
        let mut ctx = context("central_records_user_sessions", MockDataInserts::none()).await;
        add_user(&ctx.connection, "anna", "anna");
        add_user(&ctx.connection, "ben", "ben");
        ctx.user_id = "anna".to_string();
        let store = Arc::new(RwLock::new(SessionStore::new()));
        let (anna_here, anna_elsewhere, ben) = {
            let mut store = store.write().unwrap();
            (
                store.create("anna"),
                store.create("anna"),
                store.create("ben"),
            )
        };
        let sessions = OpenSessions {
            store: store.clone(),
            keep: Some(anna_here.clone()),
        };
        let is_open = |token: &str| store.write().unwrap().validate_and_slide(token).is_some();

        // Changing nothing that locks them out keeps them logged in.
        update_user(
            &ctx,
            &sessions,
            UpdateUser {
                id: "ben".to_string(),
                job_title: Some(NullableUpdate {
                    value: Some("Nurse".to_string()),
                }),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(is_open(&ben));
        update_user(
            &ctx,
            &sessions,
            UpdateUser {
                id: "ben".to_string(),
                is_active: Some(false),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(!is_open(&ben));

        // Their own password: the session that set it is kept.
        let mark = changelog_mark(&ctx.connection);
        let user = set_user_password(&ctx, &sessions, "anna", "new secret").unwrap();
        assert!(UserAccountService::password_matches(
            "new secret",
            &user.user.hashed_password
        ));
        assert!(is_open(&anna_here));
        assert!(!is_open(&anna_elsewhere));
        assert_eq!(
            logged_since(&ctx.connection, mark),
            [(
                ChangelogTableName::UserAccount,
                "anna".to_string(),
                RowActionType::Upsert
            )]
        );
        assert_eq!(
            set_user_password(&ctx, &sessions, "anna", ""),
            Err(SaveUserError::PasswordRequired)
        );
    }

    /// The password typed at setup is the server's first way in, so it must be changeable.
    #[actix_rt::test]
    async fn the_setup_admins_password_is_set_and_logged_for_sync() {
        let mut ctx = context(
            "central_records_user_admin_password",
            MockDataInserts::none(),
        )
        .await;
        add_user(&ctx.connection, "admin", "admin");
        add_user(&ctx.connection, "anna", "anna");
        add_user(&ctx.connection, SYSTEM_USER_ID, "system");
        make_setup_admin(&ctx.connection, "admin");
        let store = Arc::new(RwLock::new(SessionStore::new()));
        let (admin_here, admin_elsewhere) = {
            let mut store = store.write().unwrap();
            (store.create("admin"), store.create("admin"))
        };
        let is_open = |token: &str| store.write().unwrap().validate_and_slide(token).is_some();
        let mark = changelog_mark(&ctx.connection);

        // By themselves: the session that set it is kept.
        ctx.user_id = "admin".to_string();
        let sessions = OpenSessions {
            store: store.clone(),
            keep: Some(admin_here.clone()),
        };
        let user = set_user_password(&ctx, &sessions, "admin", "new secret").unwrap();
        assert!(user.is_protected);
        assert!(UserAccountService::password_matches(
            "new secret",
            &user.user.hashed_password
        ));
        assert!(is_open(&admin_here));
        assert!(!is_open(&admin_elsewhere));

        // By another admin: every session of theirs ends.
        ctx.user_id = "anna".to_string();
        let sessions = OpenSessions {
            store: store.clone(),
            keep: None,
        };
        let user = set_user_password(&ctx, &sessions, "admin", "newer").unwrap();
        assert!(UserAccountService::password_matches(
            "newer",
            &user.user.hashed_password
        ));
        assert!(!is_open(&admin_here));

        // The one admin is used on every site, so each save is logged for sync.
        let saved = (
            ChangelogTableName::UserAccount,
            "admin".to_string(),
            RowActionType::Upsert,
        );
        assert_eq!(logged_since(&ctx.connection, mark), [saved.clone(), saved]);

        // A user the server records its own work as never logs in.
        assert_eq!(
            set_user_password(&ctx, &no_sessions(), SYSTEM_USER_ID, "secret"),
            Err(SaveUserError::Protected)
        );
        assert_eq!(
            set_user_password(&ctx, &no_sessions(), "admin", " "),
            Err(SaveUserError::PasswordRequired)
        );
    }

    #[actix_rt::test]
    async fn a_deleted_user_is_kept_marked_deleted_and_no_longer_listed() {
        let ctx = context("central_records_user_delete", MockDataInserts::none()).await;
        add_user(&ctx.connection, "anna", "anna");

        assert_eq!(
            delete_user(&ctx, &no_sessions(), "anna"),
            Ok("anna".to_string())
        );
        let saved = UserAccountRowRepository::new(&ctx.connection)
            .find_one_by_id("anna")
            .unwrap()
            .unwrap();
        assert!(saved.deleted_datetime.is_some());
        assert_eq!(user(&ctx, "anna"), Ok(None));
        assert_eq!(
            users(&ctx, None, UserListFilter::default(), None)
                .unwrap()
                .count,
            0
        );
        assert_eq!(
            delete_user(&ctx, &no_sessions(), "anna"),
            Err(SaveUserError::UserDoesNotExist)
        );
    }

    #[actix_rt::test]
    async fn users_are_listed_filtered_and_sorted_with_their_stores() {
        let ctx = context(
            "central_records_user_list",
            MockDataInserts::none().names().stores(),
        )
        .await;
        let repo = UserAccountRowRepository::new(&ctx.connection);
        for (id, username, first, last, active) in [
            ("c", "carl", "Carl", "Adams", false),
            ("a", "Zed", "Anna", "Brown", true),
            ("b", "bea", "Bea", "Brown", true),
        ] {
            repo.upsert_one(&UserAccountRow {
                id: id.to_string(),
                username: username.to_string(),
                first_name: Some(first.to_string()),
                last_name: Some(last.to_string()),
                is_active: active,
                ..Default::default()
            })
            .unwrap();
        }
        add_user(&ctx.connection, SYSTEM_USER_ID, "system");
        make_setup_admin(&ctx.connection, "a");
        let store = StoreRowRepository::new(&ctx.connection)
            .find_one_by_id("store_a")
            .unwrap()
            .unwrap();
        UserStoreJoinRowRepository::new(&ctx.connection)
            .upsert_one(&UserStoreJoinRow {
                id: "join".to_string(),
                user_id: "b".to_string(),
                store_id: "store_a".to_string(),
                is_default: true,
            })
            .unwrap();

        let ids = |filter: UserListFilter, sort: Option<UserAccountSort>| -> Vec<String> {
            users(&ctx, None, filter, sort)
                .unwrap()
                .rows
                .into_iter()
                .map(|user| user.user.id)
                .collect()
        };
        // By username in any case; the system user isn't listed.
        assert_eq!(ids(UserListFilter::default(), None), ["b", "c", "a"]);
        assert_eq!(
            ids(
                UserListFilter::default(),
                Some(UserAccountSort {
                    key: repository::UserAccountSortField::Name,
                    desc: None
                })
            ),
            ["c", "a", "b"]
        );
        assert_eq!(
            ids(
                UserListFilter {
                    search: Some("BROWN".to_string()),
                    ..Default::default()
                },
                None
            ),
            ["b", "a"]
        );
        assert_eq!(
            ids(
                UserListFilter {
                    search: Some("car".to_string()),
                    is_active: Some(false),
                    ..Default::default()
                },
                None
            ),
            ["c"]
        );
        assert_eq!(
            ids(
                UserListFilter {
                    store_id: Some("store_a".to_string()),
                    ..Default::default()
                },
                None
            ),
            ["b"]
        );

        let page = users(
            &ctx,
            Some(PaginationOption {
                limit: Some(1),
                offset: Some(1),
            }),
            UserListFilter::default(),
            None,
        )
        .unwrap();
        assert_eq!(page.count, 3);
        assert_eq!(page.rows.len(), 1);
        assert_eq!(page.rows[0].user.id, "c");

        let bea = user(&ctx, "b").unwrap().unwrap();
        assert_eq!(bea.stores.len(), 1);
        assert_eq!(bea.stores[0].store, store);
        assert!(bea.stores[0].is_default);
        assert!(user(&ctx, "a").unwrap().unwrap().is_protected);
    }
}
