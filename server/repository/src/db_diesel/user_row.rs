use super::StorageConnection;

use crate::{
    ChangelogRepository, ChangelogSyncType, DBType, Delete, EqualFilter, Pagination, RowActionType,
    Sort, SourceSiteId, StringFilter, Upsert,
    db_diesel::user_store_join_row::user_store_join,
    diesel_extensions::OrderByExtensions,
    diesel_macros::{apply_equal_filter, apply_string_filter, apply_string_or_filter},
    lower,
    repository_error::RepositoryError,
    trim, trim_spaces,
};

use chrono::NaiveDateTime;
use diesel::prelude::*;
use diesel_derive_enum::DbEnum;

table! {
    user_account (id) {
        id -> Text,
        username -> Text,
        hashed_password -> Text,
        email -> Nullable<Text>,
        language -> crate::db_diesel::user_row::LanguageTypeMapping,
        first_name -> Nullable<Text>,
        last_name -> Nullable<Text>,
        phone_number -> Nullable<Text>,
        job_title -> Nullable<Text>,
        last_successful_sync -> Nullable<Timestamp>,
        is_active -> Bool,
        deleted_datetime -> Nullable<Timestamp>,
    }
}

/// Narrows records that belong to a user on a store, such as permissions and store joins.
#[derive(Clone, Default)]
pub struct UserOnStoreFilter {
    pub user_is_deleted: Option<bool>,
    /// The user's username or the store's code.
    pub username_or_store_code: Option<StringFilter>,
}

/// Applies a `UserOnStoreFilter` to `$query`, whose rows name their user in `$user_id` and their
/// store in `$store_id`, a non-null expression.
macro_rules! apply_user_on_store_filter {
    ($query:ident, $filter:expr, $user_id:expr, $store_id:expr) => {{
        use $crate::db_diesel::{store_row::store, user_row::user_account};
        let $crate::UserOnStoreFilter {
            user_is_deleted,
            username_or_store_code,
        } = $filter;
        if let Some(text) = username_or_store_code {
            let mut users = user_account::table.into_boxed::<$crate::DBType>();
            $crate::diesel_macros::apply_string_filter!(
                users,
                Some(text.clone()),
                user_account::username
            );
            let mut stores = store::table.into_boxed::<$crate::DBType>();
            $crate::diesel_macros::apply_string_filter!(stores, Some(text), store::code);
            $query = $query.filter(
                $user_id
                    .eq_any(users.select(user_account::id))
                    .or($store_id.eq_any(stores.select(store::id))),
            );
        }
        if let Some(is_deleted) = user_is_deleted {
            let users = user_account::table.into_boxed::<$crate::DBType>();
            let users = if is_deleted {
                users.filter(user_account::deleted_datetime.is_not_null())
            } else {
                users.filter(user_account::deleted_datetime.is_null())
            };
            $query = $query.filter($user_id.eq_any(users.select(user_account::id)));
        }
    }};
}
pub(crate) use apply_user_on_store_filter;

// EnumIter outside tests too, so central data import can check it names every language.
#[derive(
    DbEnum,
    Debug,
    Clone,
    PartialEq,
    Eq,
    Hash,
    Default,
    serde::Serialize,
    serde::Deserialize,
    strum::EnumIter,
)]
#[DbValueStyle = "SCREAMING_SNAKE_CASE"]
pub enum LanguageType {
    #[default]
    English,
    French,
    Spanish,
    Laos,
    Khmer,
    Portuguese,
    Russian,
    Tetum,
}

#[derive(
    Clone,
    Queryable,
    Insertable,
    Debug,
    PartialEq,
    Eq,
    AsChangeset,
    serde::Serialize,
    serde::Deserialize,
)]
#[diesel(table_name = user_account)]
#[diesel(treat_none_as_null = true)]
pub struct UserAccountRow {
    pub id: String,
    pub username: String,
    pub hashed_password: String,
    pub email: Option<String>,
    pub language: LanguageType,
    pub first_name: Option<String>,
    pub last_name: Option<String>,
    pub phone_number: Option<String>,
    pub job_title: Option<String>,
    pub last_successful_sync: Option<NaiveDateTime>,
    pub is_active: bool,
    /// Set by central data import, which can't use `is_active`: that is mSupply's `active`.
    /// A deleted user can't log in.
    pub deleted_datetime: Option<NaiveDateTime>,
}

impl Default for UserAccountRow {
    fn default() -> Self {
        Self {
            id: Default::default(),
            username: Default::default(),
            hashed_password: Default::default(),
            email: Default::default(),
            language: Default::default(),
            first_name: Default::default(),
            last_name: Default::default(),
            phone_number: Default::default(),
            job_title: Default::default(),
            last_successful_sync: Default::default(),
            is_active: true,
            deleted_datetime: Default::default(),
        }
    }
}

pub struct UserAccountRowRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> UserAccountRowRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        UserAccountRowRepository { connection }
    }

    fn _upsert_one(&self, row: &UserAccountRow) -> Result<(), RepositoryError> {
        diesel::insert_into(user_account::table)
            .values(row)
            .on_conflict(user_account::id)
            .do_update()
            .set(row)
            .execute(self.connection.lock().connection())?;
        Ok(())
    }

    pub fn upsert_one(&self, row: &UserAccountRow) -> Result<(), RepositoryError> {
        self._upsert_one(row)?;
        let changelog = UserAccountRow::generate_changelog(
            row.id.clone(),
            self.connection,
            RowActionType::Upsert,
            SourceSiteId::CurrentSiteId,
        )?;
        ChangelogRepository::new(self.connection).insert(&changelog)
    }

    pub fn insert_one(&self, user_account_row: &UserAccountRow) -> Result<(), RepositoryError> {
        diesel::insert_into(user_account::table)
            .values(user_account_row)
            .execute(self.connection.lock().connection())?;
        Ok(())
    }

    pub fn find_one_by_id(
        &self,
        account_id: &str,
    ) -> Result<Option<UserAccountRow>, RepositoryError> {
        let result: Result<UserAccountRow, diesel::result::Error> = user_account::table
            .filter(user_account::id.eq(account_id))
            .first(self.connection.lock().connection());
        match result {
            Ok(row) => Ok(Some(row)),
            Err(err) => match err {
                diesel::result::Error::NotFound => Ok(None),
                _ => Err(RepositoryError::from(err)),
            },
        }
    }

    pub fn find_one_by_user_name(
        &self,
        username: &str,
    ) -> Result<Option<UserAccountRow>, RepositoryError> {
        let result: Result<UserAccountRow, diesel::result::Error> = user_account::table
            .filter(lower(user_account::username).eq(lower(username)))
            .filter(user_account::is_active.eq(true))
            .filter(user_account::deleted_datetime.is_null())
            .filter(user_account::hashed_password.ne(""))
            .first(self.connection.lock().connection());

        match result {
            Ok(row) => Ok(Some(row)),
            Err(err) => match err {
                diesel::result::Error::NotFound => Ok(None),
                _ => Err(RepositoryError::from(err)),
            },
        }
    }

    pub fn find_all(&self) -> Result<Vec<UserAccountRow>, RepositoryError> {
        Ok(user_account::table.load(self.connection.lock().connection())?)
    }

    /// In any letter case, as login matches a username, and deleted users included.
    pub fn find_by_trimmed_username_any_case(
        &self,
        username: &str,
    ) -> Result<Vec<UserAccountRow>, RepositoryError> {
        let result = user_account::table
            .filter(lower(trim(user_account::username)).eq(lower(trim_spaces(username))))
            .order(user_account::id.asc())
            .load(self.connection.lock().connection())?;
        Ok(result)
    }

    pub fn find_many_by_id(&self, ids: &[String]) -> Result<Vec<UserAccountRow>, RepositoryError> {
        let result = user_account::table
            .filter(user_account::id.eq_any(ids))
            .load(self.connection.lock().connection())?;
        Ok(result)
    }

    fn _delete_by_id(&self, id: &str) -> Result<usize, RepositoryError> {
        let result = diesel::delete(user_account::table)
            .filter(user_account::id.eq(id))
            .execute(self.connection.lock().connection())?;
        Ok(result)
    }

    pub fn delete_by_id(&self, id: &str) -> Result<usize, RepositoryError> {
        let result = self._delete_by_id(id)?;
        let changelog = UserAccountRow::generate_changelog(
            id.to_string(),
            self.connection,
            RowActionType::Delete,
            SourceSiteId::CurrentSiteId,
        )?;
        ChangelogRepository::new(self.connection).insert(&changelog)?;
        Ok(result)
    }
}

/// Narrows user accounts, for a page of them.
#[derive(Clone, Default)]
pub struct UserAccountFilter {
    pub id: Option<EqualFilter<String>>,
    /// The username, first name or last name.
    pub username_or_name: Option<StringFilter>,
    pub is_active: Option<bool>,
    pub is_deleted: Option<bool>,
    /// Users with a store join to one of these stores, so they can log in to it.
    pub store_id: Option<EqualFilter<String>>,
}

#[derive(PartialEq, Debug)]
pub enum UserAccountSortField {
    Username,
    /// Last name, then first name, then username.
    Name,
}

pub type UserAccountSort = Sort<UserAccountSortField>;

type BoxedUserAccountQuery = user_account::BoxedQuery<'static, DBType>;

fn create_filtered_user_account_query(filter: UserAccountFilter) -> BoxedUserAccountQuery {
    let UserAccountFilter {
        id,
        username_or_name,
        is_active,
        is_deleted,
        store_id,
    } = filter;
    let mut query = user_account::table.into_boxed();

    // OR filters before AND filters, so the ANDs apply to the whole OR.
    if username_or_name.is_some() {
        apply_string_filter!(query, username_or_name.clone(), user_account::username);
        apply_string_or_filter!(query, username_or_name.clone(), user_account::first_name);
        apply_string_or_filter!(query, username_or_name, user_account::last_name);
    }
    apply_equal_filter!(query, id, user_account::id);
    if let Some(is_active) = is_active {
        query = query.filter(user_account::is_active.eq(is_active));
    }
    match is_deleted {
        Some(true) => query = query.filter(user_account::deleted_datetime.is_not_null()),
        Some(false) => query = query.filter(user_account::deleted_datetime.is_null()),
        None => {}
    }
    if store_id.is_some() {
        let mut joins = user_store_join::table.into_boxed::<DBType>();
        apply_equal_filter!(joins, store_id, user_store_join::store_id);
        query = query.filter(user_account::id.eq_any(joins.select(user_store_join::user_id)));
    }
    query
}

impl<'a> UserAccountRowRepository<'a> {
    pub fn count(&self, filter: UserAccountFilter) -> Result<i64, RepositoryError> {
        Ok(create_filtered_user_account_query(filter)
            .count()
            .get_result(self.connection.lock().connection())?)
    }

    /// By username in any letter case unless `sort` says otherwise, then by id, so a page never
    /// shuffles.
    pub fn query(
        &self,
        pagination: Pagination,
        filter: UserAccountFilter,
        sort: Option<UserAccountSort>,
    ) -> Result<Vec<UserAccountRow>, RepositoryError> {
        let mut query = create_filtered_user_account_query(filter);
        let (key, desc) = match sort {
            Some(sort) => (sort.key, sort.desc.unwrap_or(false)),
            None => (UserAccountSortField::Username, false),
        };
        query = match (key, desc) {
            (UserAccountSortField::Username, false) => {
                query.order(user_account::username.asc_no_case())
            }
            (UserAccountSortField::Username, true) => {
                query.order(user_account::username.desc_no_case())
            }
            (UserAccountSortField::Name, false) => query
                .order(user_account::last_name.asc_no_case())
                .then_order_by(user_account::first_name.asc_no_case())
                .then_order_by(user_account::username.asc_no_case()),
            (UserAccountSortField::Name, true) => query
                .order(user_account::last_name.desc_no_case())
                .then_order_by(user_account::first_name.desc_no_case())
                .then_order_by(user_account::username.desc_no_case()),
        };
        Ok(query
            .then_order_by(user_account::id.asc())
            .offset(pagination.offset as i64)
            .limit(pagination.limit as i64)
            .load(self.connection.lock().connection())?)
    }
}

impl Upsert for UserAccountRow {
    fn upsert_sync(
        &self,
        con: &StorageConnection,
        sync_type: ChangelogSyncType,
    ) -> Result<(), RepositoryError> {
        UserAccountRowRepository::new(con)._upsert_one(self)?;

        let changelog = match sync_type {
            ChangelogSyncType::SyncTypeV5V6 { source_site_id } => Self::generate_changelog(
                self.id.clone(),
                con,
                RowActionType::Upsert,
                SourceSiteId::SourceSiteId(source_site_id),
            )?,
            ChangelogSyncType::SyncTypeV7 { changelog_row } => changelog_row,
        };

        ChangelogRepository::new(con).insert(&changelog)?;
        Ok(())
    }

    // Test only
    fn assert_upserted(&self, con: &StorageConnection) {
        assert_eq!(
            UserAccountRowRepository::new(con).find_one_by_id(&self.id),
            Ok(Some(self.clone()))
        )
    }
}

#[derive(Debug, Clone)]
pub struct UserAccountRowDelete(pub String);
impl Delete for UserAccountRowDelete {
    fn delete_sync(
        &self,
        con: &StorageConnection,
        sync_type: ChangelogSyncType,
    ) -> Result<(), RepositoryError> {
        let repo = UserAccountRowRepository::new(con);

        let changelog = match sync_type {
            ChangelogSyncType::SyncTypeV5V6 { source_site_id } => {
                UserAccountRow::generate_changelog(
                    self.0.clone(),
                    con,
                    RowActionType::Delete,
                    SourceSiteId::SourceSiteId(source_site_id),
                )?
            }
            ChangelogSyncType::SyncTypeV7 { changelog_row } => changelog_row,
        };

        repo._delete_by_id(&self.0)?;
        ChangelogRepository::new(con).insert(&changelog)?;
        Ok(())
    }

    // Test only
    fn assert_deleted(&self, con: &StorageConnection) {
        assert_eq!(
            UserAccountRowRepository::new(con).find_one_by_id(&self.0),
            Ok(None)
        )
    }
}

#[cfg(test)]
mod test {
    use crate::{
        LanguageType, UserAccountRow, UserAccountRowRepository, mock::MockDataInserts,
        test_db::setup_all,
    };
    use strum::IntoEnumIterator;

    #[actix_rt::test]
    async fn user_row_language_enum() {
        let (_, connection, _, _) =
            setup_all("user_row_language_enum", MockDataInserts::none()).await;

        let repo = UserAccountRowRepository::new(&connection);
        // Try upsert all variants of Language, confirm that diesel enums match postgres
        for variant in LanguageType::iter() {
            let id = format!("{variant:?}");
            let result = repo.insert_one(&UserAccountRow {
                id: id.clone(),
                language: variant.clone(),
                ..Default::default()
            });
            assert_eq!(result, Ok(()));

            let result = repo.find_one_by_id(&id).unwrap().unwrap();
            assert_eq!(result.language, variant);
        }
    }
}
