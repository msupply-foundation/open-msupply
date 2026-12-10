use crate::{
    user_on_store::{is_deleted_user, is_protected},
    user_store_join::{find_user_store_join, is_last_store_on_site, store_access},
};
use repository::{
    EqualFilter, PermissionType, ProgramRowRepository, RepositoryError, StorageConnection,
    UserPermissionFilter, UserPermissionRepository, UserPermissionRow, UserPermissionRowRepository,
    UserStoreJoinRow, UserStoreJoinRowRepository,
};
use util::uuid::uuid;

#[derive(Debug, PartialEq)]
pub enum UpsertUserPermissionError {
    UserDeleted,
    /// See `protected_user_ids`.
    Protected,
    /// `store_id` is NOT NULL in the database.
    StoreRequired,
    /// Nothing would check it.
    UnknownPermission,
    /// Same user, store, permission and context.
    DuplicatePermission {
        other_id: String,
    },
    /// A saved record's user, store, permission or context. Delete it and add another.
    RecordChanged,
    /// The context is a deleted program's, as its master list is inactive or not a program, so
    /// the permission would do nothing. Saved ones are kept, and apply when it comes back.
    ProgramDeleted {
        program_name: String,
    },
}

#[derive(Debug, PartialEq)]
pub enum DeleteUserPermissionError {
    /// See `protected_user_ids`.
    Protected,
    /// The deleting user's last server-admin or central-data edit permission, or last store on
    /// this site.
    LocksOutSelf,
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for DeleteUserPermissionError {
    fn from(error: RepositoryError) -> Self {
        DeleteUserPermissionError::DatabaseError(error)
    }
}

/// Without a context, the id sync and login give it, so they find it rather than add another.
pub fn new_user_permission_id(row: &UserPermissionRow) -> String {
    match row.context_id {
        None => UserPermissionRow::deterministic_id(
            &row.user_id,
            row.store_id.as_deref(),
            &row.permission,
        ),
        Some(_) => uuid(),
    }
}

/// Adds one user permission, which `user_permission_errors` has passed. Store access also adds the
/// user's store join, so they can log in.
pub fn upsert_user_permission_unchecked(
    connection: &StorageConnection,
    row: &UserPermissionRow,
) -> Result<(), RepositoryError> {
    connection
        .transaction_sync(|connection| {
            UserPermissionRowRepository::new(connection).upsert_one(row)?;
            if row.permission == PermissionType::StoreAccess
                && let Some(store_id) = &row.store_id
            {
                add_store_join(connection, &row.user_id, store_id)?;
            }
            Ok(())
        })
        .map_err(|error| error.to_inner_error())
}

/// Taking store access away also removes the store join. `deleting_user_id` can't lock themselves
/// out. `protected` is `protected_user_ids`, read once by a caller that saves many.
pub fn delete_user_permission(
    connection: &StorageConnection,
    protected: &[String],
    deleting_user_id: &str,
    id: &str,
) -> Result<(), DeleteUserPermissionError> {
    connection
        .transaction_sync(|connection| -> Result<(), DeleteUserPermissionError> {
            let repo = UserPermissionRowRepository::new(connection);
            let Some(saved) = repo.find_one_by_id(id)? else {
                return Ok(());
            };
            if is_protected(protected, &saved.user_id, None) {
                return Err(DeleteUserPermissionError::Protected);
            }
            // Before deleting: inside an import's transaction an error doesn't roll back.
            let removes_store = removes_store(connection, &saved)?;
            if saved.user_id == deleting_user_id && locks_out(connection, &saved, removes_store)? {
                return Err(DeleteUserPermissionError::LocksOutSelf);
            }
            repo.delete(&saved.id)?;
            if removes_store && let Some(store_id) = &saved.store_id {
                let joins = UserStoreJoinRowRepository::new(connection);
                for join in find_user_store_join(connection, &saved.user_id, store_id)? {
                    joins.delete(&join.id)?;
                }
            }
            Ok(())
        })
        .map_err(|error| error.to_inner_error())
}

/// Records with `row`'s user, store, permission and context.
pub fn find_user_permission(
    connection: &StorageConnection,
    row: &UserPermissionRow,
) -> Result<Vec<UserPermissionRow>, RepositoryError> {
    let equal_or_null = |value: &Option<String>| match value {
        Some(value) => EqualFilter::equal_to(value.clone()),
        None => EqualFilter::is_null(true),
    };
    UserPermissionRepository::new(connection).query_by_filter(UserPermissionFilter {
        user_id: Some(EqualFilter::equal_to(row.user_id.clone())),
        store_id: Some(equal_or_null(&row.store_id)),
        permission: Some(EqualFilter::equal_to(row.permission.clone())),
        context_id: Some(equal_or_null(&row.context_id)),
        ..Default::default()
    })
}

/// Every rule `row` breaks. A saved record never changes: its store join and the lockout check
/// `delete_user_permission` makes would be left behind. Re-saving it unchanged passes, even if it
/// no longer would as new. `protected` is `protected_user_ids`, read once by a caller that saves many.
pub fn user_permission_errors(
    connection: &StorageConnection,
    protected: &[String],
    saved: Option<&UserPermissionRow>,
    row: &UserPermissionRow,
) -> Result<Vec<UpsertUserPermissionError>, RepositoryError> {
    let mut errors = Vec::new();
    if is_protected(
        protected,
        &row.user_id,
        saved.map(|saved| saved.user_id.as_str()),
    ) {
        errors.push(UpsertUserPermissionError::Protected);
    }
    if let Some(saved) = saved {
        if saved != row {
            errors.push(UpsertUserPermissionError::RecordChanged);
        }
        return Ok(errors);
    }

    if matches!(row.permission, PermissionType::Unknown(_)) {
        errors.push(UpsertUserPermissionError::UnknownPermission);
    }
    if row.store_id.is_none() {
        errors.push(UpsertUserPermissionError::StoreRequired);
    }
    if is_deleted_user(connection, &row.user_id)? {
        errors.push(UpsertUserPermissionError::UserDeleted);
    }
    if let Some(context_id) = &row.context_id {
        let programs = ProgramRowRepository::new(connection)
            .find_many_by_context_id_including_deleted(context_id)?;
        if let Some(program) = programs.first()
            && programs
                .iter()
                .all(|program| program.deleted_datetime.is_some())
        {
            errors.push(UpsertUserPermissionError::ProgramDeleted {
                program_name: program.name.clone(),
            });
        }
    }
    if let Some(other) = find_user_permission(connection, row)?
        .into_iter()
        .find(|other| other.id != row.id)
    {
        errors.push(UpsertUserPermissionError::DuplicatePermission { other_id: other.id });
    }
    Ok(errors)
}

/// On any store.
fn count_permission(
    connection: &StorageConnection,
    user_id: &str,
    permission: PermissionType,
) -> Result<i64, RepositoryError> {
    UserPermissionRepository::new(connection).count(Some(
        UserPermissionFilter::new()
            .user_id(EqualFilter::equal_to(user_id.to_string()))
            .permission(EqualFilter::equal_to(permission)),
    ))
}

/// Duplicates, as legacy mSupply sends, each grant access: only the last removes the store.
fn removes_store(
    connection: &StorageConnection,
    saved: &UserPermissionRow,
) -> Result<bool, RepositoryError> {
    let Some(store_id) = saved.store_id.as_deref() else {
        return Ok(false);
    };
    Ok(saved.permission == PermissionType::StoreAccess
        && store_access(connection, &saved.user_id, store_id)?.len() <= 1)
}

/// Server admin and central-data edit count on any store.
fn locks_out(
    connection: &StorageConnection,
    saved: &UserPermissionRow,
    removes_store: bool,
) -> Result<bool, RepositoryError> {
    match saved.permission {
        PermissionType::ServerAdmin | PermissionType::EditCentralData => {
            Ok(count_permission(connection, &saved.user_id, saved.permission.clone())? <= 1)
        }
        PermissionType::StoreAccess if removes_store => match &saved.store_id {
            Some(store_id) => is_last_store_on_site(connection, &saved.user_id, store_id),
            None => Ok(false),
        },
        _ => Ok(false),
    }
}

/// The user's first store is their default.
fn add_store_join(
    connection: &StorageConnection,
    user_id: &str,
    store_id: &str,
) -> Result<(), RepositoryError> {
    // Read once: whether the user has the store, and whether it's their first.
    let repo = UserStoreJoinRowRepository::new(connection);
    let joins = repo.find_many_by_user_id(user_id)?;
    if joins.iter().any(|join| join.store_id == store_id) {
        return Ok(());
    }
    repo.upsert_one(&UserStoreJoinRow {
        id: uuid(),
        user_id: user_id.to_string(),
        store_id: store_id.to_string(),
        is_default: joins.is_empty(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_helpers::save_checked;
    use crate::user_account::upsert::protected_user_ids;
    use chrono::NaiveDate;
    use repository::{
        ChangelogCondition, ChangelogRepository, ChangelogTableName, ContextRow,
        ContextRowRepository, CursorAndLimit, KeyType, KeyValueStoreRepository, ProgramRow,
        RowActionType, StoreRow, StoreRowRepository, UserAccountRow, UserAccountRowRepository,
        mock::MockDataInserts, test_db::setup_all,
    };

    fn save(
        connection: &StorageConnection,
        protected: &[String],
        row: &UserPermissionRow,
    ) -> Result<(), Vec<UpsertUserPermissionError>> {
        let saved = UserPermissionRowRepository::new(connection)
            .find_one_by_id(&row.id)
            .unwrap();
        save_checked(
            user_permission_errors(connection, protected, saved.as_ref(), row),
            || upsert_user_permission_unchecked(connection, row),
        )
    }

    fn protected(connection: &StorageConnection) -> Vec<String> {
        protected_user_ids(connection).unwrap()
    }

    fn permission(id: &str, user_id: &str, permission: PermissionType) -> UserPermissionRow {
        UserPermissionRow {
            id: id.to_string(),
            user_id: user_id.to_string(),
            store_id: Some("store".to_string()),
            permission,
            context_id: None,
        }
    }

    fn joins(connection: &StorageConnection, user_id: &str) -> Vec<(String, bool)> {
        UserStoreJoinRowRepository::new(connection)
            .find_many_by_user_id(user_id)
            .unwrap()
            .into_iter()
            .map(|join| (join.store_id, join.is_default))
            .collect()
    }

    async fn setup(name: &str) -> StorageConnection {
        let (_, connection, _, _) = setup_all(name, MockDataInserts::none().names()).await;
        StoreRowRepository::new(&connection)
            .upsert_one(&StoreRow {
                id: "store".to_string(),
                name_id: "name_store_a".to_string(),
                ..Default::default()
            })
            .unwrap();
        let users = UserAccountRowRepository::new(&connection);
        for (id, deleted) in [("anna", false), ("gone", true), ("admin", false)] {
            users
                .upsert_one(&UserAccountRow {
                    id: id.to_string(),
                    username: id.to_string(),
                    deleted_datetime: deleted.then(|| {
                        NaiveDate::from_ymd_opt(2025, 1, 1)
                            .unwrap()
                            .and_hms_opt(0, 0, 0)
                            .unwrap()
                    }),
                    ..Default::default()
                })
                .unwrap();
        }
        KeyValueStoreRepository::new(&connection)
            .set_string(
                KeyType::StandaloneCentralAdminUserId,
                Some("admin".to_string()),
            )
            .unwrap();
        ContextRowRepository::new(&connection)
            .upsert_one(&ContextRow {
                id: "program".to_string(),
                name: "Program".to_string(),
            })
            .unwrap();
        connection
    }

    #[actix_rt::test]
    async fn a_user_gets_a_known_permission_once_per_store_and_context() {
        let connection = setup("upsert_user_permission").await;
        let reading = permission("a", "anna", PermissionType::StocktakeQuery);
        save(&connection, &protected(&connection), &reading).unwrap();
        assert_eq!(
            save(
                &connection,
                &protected(&connection),
                &permission("b", "anna", PermissionType::StocktakeQuery)
            ),
            Err(vec![UpsertUserPermissionError::DuplicatePermission {
                other_id: "a".to_string()
            }])
        );
        // In a context, it's another permission.
        save(
            &connection,
            &protected(&connection),
            &UserPermissionRow {
                context_id: Some("program".to_string()),
                ..permission("b", "anna", PermissionType::StocktakeQuery)
            },
        )
        .unwrap();

        let refused =
            |row: UserPermissionRow| save(&connection, &protected(&connection), &row).unwrap_err();
        assert_eq!(
            refused(permission("d", "gone", PermissionType::StocktakeQuery)),
            vec![UpsertUserPermissionError::UserDeleted]
        );
        assert_eq!(
            refused(permission("d", "admin", PermissionType::StocktakeQuery)),
            vec![UpsertUserPermissionError::Protected]
        );
        assert_eq!(
            refused(UserPermissionRow {
                store_id: None,
                ..permission("d", "anna", PermissionType::ServerAdmin)
            }),
            vec![UpsertUserPermissionError::StoreRequired]
        );
        assert_eq!(
            refused(permission(
                "d",
                "anna",
                PermissionType::Unknown("FUTURE".to_string())
            )),
            vec![UpsertUserPermissionError::UnknownPermission]
        );
    }

    #[actix_rt::test]
    async fn a_new_permission_cant_be_within_a_deleted_programs_context() {
        let connection = setup("user_permission_deleted_program").await;
        let program = ProgramRow {
            id: "program".to_string(),
            name: "Program".to_string(),
            context_id: "program".to_string(),
            deleted_datetime: NaiveDate::from_ymd_opt(2025, 1, 1)
                .unwrap()
                .and_hms_opt(0, 0, 0),
            ..Default::default()
        };
        ProgramRowRepository::new(&connection)
            .upsert_one(&program)
            .unwrap();
        let within = UserPermissionRow {
            context_id: Some("program".to_string()),
            ..permission("a", "anna", PermissionType::DocumentQuery)
        };
        assert_eq!(
            save(&connection, &protected(&connection), &within),
            Err(vec![UpsertUserPermissionError::ProgramDeleted {
                program_name: "Program".to_string()
            }])
        );
        // Saved before its program was deleted: kept as it is.
        UserPermissionRowRepository::new(&connection)
            .upsert_one(&within)
            .unwrap();
        save(&connection, &protected(&connection), &within).unwrap();

        ProgramRowRepository::new(&connection)
            .upsert_one(&ProgramRow {
                deleted_datetime: None,
                ..program
            })
            .unwrap();
        save(
            &connection,
            &protected(&connection),
            &UserPermissionRow {
                id: "b".to_string(),
                permission: PermissionType::DocumentMutate,
                ..within
            },
        )
        .unwrap();
    }

    #[actix_rt::test]
    async fn store_access_lets_the_user_log_in_to_the_store_until_it_is_taken_away() {
        let connection = setup("user_permission_store_access").await;
        let access = permission("access", "anna", PermissionType::StoreAccess);
        save(&connection, &protected(&connection), &access).unwrap();
        // First store, so default; adding it again makes no second join.
        assert_eq!(joins(&connection, "anna"), [("store".to_string(), true)]);
        UserPermissionRowRepository::new(&connection)
            .delete("access")
            .unwrap();
        save(&connection, &protected(&connection), &access).unwrap();
        assert_eq!(joins(&connection, "anna"), [("store".to_string(), true)]);

        // Another permission leaves the join; store access takes it away.
        let reading = permission("reading", "anna", PermissionType::StocktakeQuery);
        save(&connection, &protected(&connection), &reading).unwrap();
        delete_user_permission(&connection, &protected(&connection), "admin", "reading").unwrap();
        assert_eq!(joins(&connection, "anna").len(), 1);
        delete_user_permission(&connection, &protected(&connection), "admin", "access").unwrap();
        assert_eq!(joins(&connection, "anna"), []);
        assert_eq!(
            UserPermissionRowRepository::new(&connection)
                .find_one_by_id("access")
                .unwrap(),
            None
        );
        // Already gone.
        delete_user_permission(&connection, &protected(&connection), "admin", "access").unwrap();
    }

    #[actix_rt::test]
    async fn a_saved_permission_never_changes_its_user_store_permission_or_context() {
        let connection = setup("user_permission_saved_never_changes").await;
        StoreRowRepository::new(&connection)
            .upsert_one(&StoreRow {
                id: "other_store".to_string(),
                name_id: "name_store_a".to_string(),
                ..Default::default()
            })
            .unwrap();
        let access = permission("access", "anna", PermissionType::StoreAccess);
        save(&connection, &protected(&connection), &access).unwrap();

        for changed in [
            UserPermissionRow {
                store_id: Some("other_store".to_string()),
                ..access.clone()
            },
            UserPermissionRow {
                permission: PermissionType::Report,
                ..access.clone()
            },
            UserPermissionRow {
                user_id: "gone".to_string(),
                ..access.clone()
            },
            UserPermissionRow {
                context_id: Some("program".to_string()),
                ..access.clone()
            },
        ] {
            assert_eq!(
                save(&connection, &protected(&connection), &changed),
                Err(vec![UpsertUserPermissionError::RecordChanged]),
                "{changed:?}"
            );
        }
        // She keeps only the store she has access to.
        assert_eq!(joins(&connection, "anna"), [("store".to_string(), true)]);

        // Unchanged passes, though anna's deletion would refuse it as new.
        let users = UserAccountRowRepository::new(&connection);
        let mut anna = users.find_one_by_id("anna").unwrap().unwrap();
        anna.deleted_datetime = NaiveDate::from_ymd_opt(2025, 1, 1)
            .unwrap()
            .and_hms_opt(0, 0, 0);
        users.upsert_one(&anna).unwrap();
        save(&connection, &protected(&connection), &access).unwrap();
    }

    #[actix_rt::test]
    async fn taking_store_access_away_syncs_the_store_join_removal() {
        let connection = setup("user_permission_store_join_delete_syncs").await;
        save(
            &connection,
            &protected(&connection),
            &permission("access", "anna", PermissionType::StoreAccess),
        )
        .unwrap();
        let join_id = UserStoreJoinRowRepository::new(&connection)
            .find_many_by_user_id("anna")
            .unwrap()
            .remove(0)
            .id;
        let changelog = ChangelogRepository::new(&connection);
        let mark = changelog.max_cursor().unwrap();

        delete_user_permission(&connection, &protected(&connection), "admin", "access").unwrap();
        let deleted: Vec<_> = changelog
            .query(
                ChangelogCondition::True(),
                CursorAndLimit {
                    cursor: mark as i64,
                    limit: 100,
                },
            )
            .unwrap()
            .rows
            .into_iter()
            .filter(|row| row.row_action == RowActionType::Delete)
            .map(|row| (row.table_name, row.record_id))
            .collect();
        assert_eq!(
            deleted,
            [
                (ChangelogTableName::UserPermission, "access".to_string()),
                (ChangelogTableName::UserStoreJoin, join_id),
            ]
        );
    }

    #[actix_rt::test]
    async fn the_user_keeps_the_store_while_a_duplicate_store_access_remains() {
        let connection = setup("user_permission_duplicate_store_access").await;
        save(
            &connection,
            &protected(&connection),
            &permission("access", "anna", PermissionType::StoreAccess),
        )
        .unwrap();
        // A duplicate, as legacy mSupply sends; the save service refuses one.
        UserPermissionRowRepository::new(&connection)
            .upsert_one(&permission(
                "duplicate",
                "anna",
                PermissionType::StoreAccess,
            ))
            .unwrap();

        delete_user_permission(&connection, &protected(&connection), "admin", "access").unwrap();
        assert_eq!(joins(&connection, "anna"), [("store".to_string(), true)]);
        delete_user_permission(&connection, &protected(&connection), "admin", "duplicate").unwrap();
        assert_eq!(joins(&connection, "anna"), []);
    }

    #[actix_rt::test]
    async fn a_user_cannot_take_away_their_own_last_server_admin_or_central_data_permission() {
        let connection = setup("user_permission_last_server_admin").await;
        let repo = UserPermissionRowRepository::new(&connection);
        for permission_type in [PermissionType::ServerAdmin, PermissionType::EditCentralData] {
            // Checked on any store, so a record in a context counts too.
            for id in ["first", "second"] {
                repo.upsert_one(&UserPermissionRow {
                    context_id: (id == "second").then(|| "program".to_string()),
                    ..permission(id, "anna", permission_type.clone())
                })
                .unwrap();
            }
            delete_user_permission(&connection, &protected(&connection), "anna", "first").unwrap();
            assert_eq!(
                delete_user_permission(&connection, &protected(&connection), "anna", "second"),
                Err(DeleteUserPermissionError::LocksOutSelf),
                "{permission_type:?}"
            );
            // Another user can.
            delete_user_permission(&connection, &protected(&connection), "someone", "second")
                .unwrap();
        }

        repo.upsert_one(&permission(
            "admins",
            "admin",
            PermissionType::StocktakeQuery,
        ))
        .unwrap();
        assert_eq!(
            delete_user_permission(&connection, &protected(&connection), "anna", "admins"),
            Err(DeleteUserPermissionError::Protected)
        );
    }

    #[actix_rt::test]
    async fn a_user_cannot_take_away_their_access_to_their_last_store_on_this_site() {
        let connection = setup("user_permission_last_store").await;
        KeyValueStoreRepository::new(&connection)
            .set_i32(KeyType::SettingsSyncSiteId, Some(1))
            .unwrap();
        let stores = StoreRowRepository::new(&connection);
        // `store` is on site 0, another site.
        for (id, site_id) in [("first", 1), ("second", 1)] {
            stores
                .upsert_one(&StoreRow {
                    id: id.to_string(),
                    name_id: "name_store_a".to_string(),
                    site_id,
                    ..Default::default()
                })
                .unwrap();
        }
        let access = |id: &str, store_id: &str| UserPermissionRow {
            store_id: Some(store_id.to_string()),
            ..permission(id, "anna", PermissionType::StoreAccess)
        };
        for (id, store_id) in [
            ("on_first", "first"),
            ("on_second", "second"),
            ("off_site", "store"),
        ] {
            save(&connection, &protected(&connection), &access(id, store_id)).unwrap();
        }
        // A duplicate keeps the store.
        UserPermissionRowRepository::new(&connection)
            .upsert_one(&access("on_second_again", "second"))
            .unwrap();

        delete_user_permission(&connection, &protected(&connection), "anna", "on_first").unwrap();
        delete_user_permission(
            &connection,
            &protected(&connection),
            "anna",
            "on_second_again",
        )
        .unwrap();
        // Her last store on this site, though she has one on another.
        assert_eq!(
            delete_user_permission(&connection, &protected(&connection), "anna", "on_second"),
            Err(DeleteUserPermissionError::LocksOutSelf)
        );
        assert!(joins(&connection, "anna").contains(&("second".to_string(), false)));
        // Another user can.
        delete_user_permission(&connection, &protected(&connection), "someone", "on_second")
            .unwrap();
    }

    #[test]
    fn a_permission_without_a_context_gets_the_id_sync_gives_it() {
        let row = permission("", "anna", PermissionType::StocktakeQuery);
        assert_eq!(
            new_user_permission_id(&row),
            UserPermissionRow::deterministic_id("anna", Some("store"), &row.permission)
        );
        let in_context = UserPermissionRow {
            context_id: Some("program".to_string()),
            ..row
        };
        assert_ne!(
            new_user_permission_id(&in_context),
            new_user_permission_id(&in_context)
        );
    }
}
