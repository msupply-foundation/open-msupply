//! Checks shared by the records that belong to a user on a store: user permissions and user
//! store joins.
use repository::{
    KeyType, KeyValueStoreRepository, RepositoryError, StorageConnection, StoreRow,
    UserAccountRowRepository,
};

/// Whether the record's user or, for a saved record, its saved user is in `protected`, from
/// `protected_user_ids`.
pub(crate) fn is_protected(
    protected: &[String],
    user_id: &str,
    saved_user_id: Option<&str>,
) -> bool {
    let listed = |id: &str| protected.iter().any(|protected| protected == id);
    listed(user_id) || saved_user_id.is_some_and(listed)
}

/// Whether `user_id` is the admin a standalone central server made at setup and `store` is on
/// another site. Setup writes no changelog row for their account, so that site would get the
/// record but not the user, and could never apply it. The import holds the same rule per sheet
/// (`central_data::user_refs::SetupAdmin`).
pub(crate) fn is_setup_admin_on_another_site(
    connection: &StorageConnection,
    user_id: &str,
    store: &StoreRow,
) -> Result<bool, RepositoryError> {
    let repo = KeyValueStoreRepository::new(connection);
    if repo
        .get_string(KeyType::StandaloneCentralAdminUserId)?
        .as_deref()
        != Some(user_id)
    {
        return Ok(false);
    }
    Ok(repo.get_i32(KeyType::SettingsSyncSiteId)? != Some(store.site_id))
}

/// Whether the user is deleted, so can't be given a new record. The caller finds the user, so a
/// missing one isn't checked here.
pub(crate) fn is_deleted_user(
    connection: &StorageConnection,
    user_id: &str,
) -> Result<bool, RepositoryError> {
    Ok(UserAccountRowRepository::new(connection)
        .find_one_by_id(user_id)?
        .is_some_and(|user| user.deleted_datetime.is_some()))
}
