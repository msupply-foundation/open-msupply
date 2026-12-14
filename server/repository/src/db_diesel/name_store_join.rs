use super::{
    StorageConnection,
    name_link_row::name_link,
    name_row::{name, system_name_filter},
    store_row::store,
};
use crate::db_diesel::changelog::changelog::RowOrId;
use crate::diesel_macros::define_linked_tables;
use crate::{ChangelogRepository, RowActionType};
use crate::{ChangelogSyncType, Delete, SourceSiteId, Upsert};
use crate::{
    DBType, EqualFilter, NameRow, NameRowType, StringFilter,
    diesel_macros::{apply_equal_filter, apply_string_filter},
    repository_error::RepositoryError,
};

use diesel::{dsl::IntoBoxed, prelude::*};

define_linked_tables!(
    view: name_store_join = "name_store_join_view",
    core: name_store_join_with_links = "name_store_join",
    struct: NameStoreJoinRow,
    repo: NameStoreJoinRepository,
    shared: {
        store_id -> Text,
        name_is_customer -> Bool,
        name_is_supplier -> Bool,
        visible -> Bool,
    },
    links: {
        name_link_id -> name_id,
    },
    optional_links: {
    }
);

#[derive(Queryable, Debug, PartialEq, Eq, Clone, serde::Serialize, serde::Deserialize)]
#[diesel(table_name = name_store_join)]
pub struct NameStoreJoinRow {
    pub id: String,
    pub store_id: String,
    pub name_is_customer: bool,
    pub name_is_supplier: bool,
    // Absent in rows from older sites, where every join is visible
    #[serde(default = "default_true")]
    pub visible: bool,
    pub name_id: String,
}

fn default_true() -> bool {
    true
}

impl Default for NameStoreJoinRow {
    fn default() -> Self {
        Self {
            id: Default::default(),
            store_id: Default::default(),
            name_is_customer: Default::default(),
            name_is_supplier: Default::default(),
            visible: true,
            name_id: Default::default(),
        }
    }
}

#[derive(PartialEq, Debug, Clone, Default)]
pub struct NameStoreJoin {
    pub name_store_join: NameStoreJoinRow,
    pub name: NameRow,
}

joinable!(name_store_join -> store (store_id));
joinable!(name_store_join -> name (name_id));
allow_tables_to_appear_in_same_query!(name_store_join, name_link);
// store + name_link both appear (as aliases) in the changelog patient_site_id subquery.
allow_tables_to_appear_in_same_query!(store, name_link);

type NameStoreJoins = (NameStoreJoinRow, NameRow);

#[derive(Clone, Default)]
pub struct NameStoreJoinFilter {
    pub id: Option<EqualFilter<String>>,
    pub name_id: Option<EqualFilter<String>>,
    pub store_id: Option<EqualFilter<String>>,
    pub name_type: Option<EqualFilter<NameRowType>>,
    /// As `NameRow::is_system_name`.
    pub is_system_name: Option<bool>,
    /// The name's code or the store's code.
    pub name_or_store_code: Option<StringFilter>,
}
pub struct NameStoreJoinRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> NameStoreJoinRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        NameStoreJoinRepository { connection }
    }

    pub fn upsert_one(&self, row: &NameStoreJoinRow) -> Result<(), RepositoryError> {
        self._upsert(row)?;
        let changelog = NameStoreJoinRow::generate_changelog(
            RowOrId::Row(row),
            self.connection,
            RowActionType::Upsert,
            SourceSiteId::CurrentSiteId,
        )?;
        ChangelogRepository::new(self.connection).insert(&changelog)
    }

    pub fn upsert_one_without_changelog(
        &self,
        row: &NameStoreJoinRow,
    ) -> Result<(), RepositoryError> {
        self._upsert(row)
    }

    pub fn find_one_by_id(&self, id: &str) -> Result<Option<NameStoreJoinRow>, RepositoryError> {
        let result = name_store_join::table
            .filter(name_store_join::id.eq(id))
            .first(self.connection.lock().connection())
            .optional()?;
        Ok(result)
    }

    pub fn check_exists_by_id(&self, id: &str) -> Result<bool, RepositoryError> {
        let id: Option<String> = name_store_join::table
            .filter(name_store_join::id.eq(id))
            .select(name_store_join::id)
            .first(self.connection.lock().connection())
            .optional()?;
        Ok(id.is_some())
    }

    pub fn delete(&self, id: &str) -> Result<(), RepositoryError> {
        let changelog = NameStoreJoinRow::generate_changelog(
            RowOrId::Id(id),
            self.connection,
            RowActionType::Delete,
            SourceSiteId::CurrentSiteId,
        )?;
        ChangelogRepository::new(self.connection).insert(&changelog)?;
        diesel::delete(
            name_store_join_with_links::table.filter(name_store_join_with_links::id.eq(id)),
        )
        .execute(self.connection.lock().connection())?;
        Ok(())
    }

    pub fn query_by_filter(
        &self,
        filter: NameStoreJoinFilter,
    ) -> Result<Vec<NameStoreJoin>, RepositoryError> {
        self.query(Some(filter))
    }

    pub fn query(
        &self,
        filter: Option<NameStoreJoinFilter>,
    ) -> Result<Vec<NameStoreJoin>, RepositoryError> {
        let query = create_filtered_query(filter);

        let result = query.load::<NameStoreJoins>(self.connection.lock().connection())?;

        Ok(result.into_iter().map(to_domain).collect())
    }

    pub fn count(&self, filter: Option<NameStoreJoinFilter>) -> Result<i64, RepositoryError> {
        Ok(create_filtered_query(filter)
            .count()
            .get_result(self.connection.lock().connection())?)
    }

    /// How many stores see each of `name_ids`, as `(name_id, count)`. A name no store sees is
    /// left out.
    pub fn count_by_name_ids(
        &self,
        name_ids: &[String],
    ) -> Result<Vec<(String, i64)>, RepositoryError> {
        Ok(name_store_join::table
            .filter(name_store_join::name_id.eq_any(name_ids))
            .group_by(name_store_join::name_id)
            .select((name_store_join::name_id, diesel::dsl::count_star()))
            .load(self.connection.lock().connection())?)
    }

    pub fn find_many_by_id(
        &self,
        ids: &[String],
    ) -> Result<Vec<NameStoreJoinRow>, RepositoryError> {
        Ok(name_store_join::table
            .filter(name_store_join::id.eq_any(ids))
            .load(self.connection.lock().connection())?)
    }
}

#[diesel::dsl::auto_type]
fn query() -> _ {
    name_store_join::table.inner_join(name::table)
}

type BoxedQuery = IntoBoxed<'static, query, DBType>;

fn create_filtered_query(filter: Option<NameStoreJoinFilter>) -> BoxedQuery {
    let mut query = query().into_boxed();

    if let Some(f) = filter {
        let NameStoreJoinFilter {
            id,
            name_id,
            store_id,
            name_type,
            is_system_name,
            name_or_store_code,
        } = f;

        // (name code OR store code). MUST be applied FIRST: or_filter ORs against the query's
        // entire existing where clause, so this pair only groups as (name code OR store code)
        // while the clause is still empty; every later filter then ANDs onto it.
        if let Some(code) = name_or_store_code {
            let mut stores = store::table.into_boxed::<DBType>();
            apply_string_filter!(stores, Some(code.clone()), store::code);
            apply_string_filter!(query, Some(code), name::code);
            query = query.or_filter(name_store_join::store_id.eq_any(stores.select(store::id)));
        }
        apply_equal_filter!(query, id, name_store_join::id);
        apply_equal_filter!(query, name_type, name::type_);
        if let Some(is_system_name) = is_system_name {
            query = query.filter(system_name_filter(is_system_name));
        }
        apply_equal_filter!(query, name_id, name_store_join::name_id);
        apply_equal_filter!(query, store_id, name_store_join::store_id);
    }

    query
}

fn to_domain((name_store_join_row, name_row): NameStoreJoins) -> NameStoreJoin {
    NameStoreJoin {
        name_store_join: name_store_join_row,
        name: name_row,
    }
}

impl NameStoreJoinFilter {
    pub fn new() -> NameStoreJoinFilter {
        NameStoreJoinFilter::default()
    }

    pub fn id(mut self, filter: EqualFilter<String>) -> Self {
        self.id = Some(filter);
        self
    }

    pub fn name_id(mut self, filter: EqualFilter<String>) -> Self {
        self.name_id = Some(filter);
        self
    }

    pub fn store_id(mut self, filter: EqualFilter<String>) -> Self {
        self.store_id = Some(filter);
        self
    }
}

#[derive(Debug, Clone)]
pub struct NameStoreJoinRowDelete(pub String);
impl Delete for NameStoreJoinRowDelete {
    fn delete_sync(
        &self,
        con: &StorageConnection,
        sync_type: ChangelogSyncType,
    ) -> Result<(), RepositoryError> {
        let changelog = match sync_type {
            ChangelogSyncType::SyncTypeV5V6 { source_site_id } => {
                NameStoreJoinRow::generate_changelog(
                    RowOrId::Id(&self.0),
                    con,
                    RowActionType::Delete,
                    SourceSiteId::SourceSiteId(source_site_id),
                )?
            }
            ChangelogSyncType::SyncTypeV7 { changelog_row } => changelog_row,
        };

        diesel::delete(
            name_store_join_with_links::table.filter(name_store_join_with_links::id.eq(&self.0)),
        )
        .execute(con.lock().connection())?;
        ChangelogRepository::new(con).insert(&changelog)?;
        Ok(())
    }
    // Test only
    fn assert_deleted(&self, con: &StorageConnection) {
        assert_eq!(
            NameStoreJoinRepository::new(con).find_one_by_id(&self.0),
            Ok(None)
        )
    }
}

impl Upsert for NameStoreJoinRow {
    fn upsert_sync(
        &self,
        con: &StorageConnection,
        sync_type: ChangelogSyncType,
    ) -> Result<(), RepositoryError> {
        NameStoreJoinRepository::new(con)._upsert(self)?;

        let changelog = match sync_type {
            ChangelogSyncType::SyncTypeV5V6 { source_site_id } => {
                NameStoreJoinRow::generate_changelog(
                    RowOrId::Row(self),
                    con,
                    RowActionType::Upsert,
                    SourceSiteId::SourceSiteId(source_site_id),
                )?
            }
            ChangelogSyncType::SyncTypeV7 { changelog_row } => changelog_row,
        };

        ChangelogRepository::new(con).insert(&changelog)?;
        Ok(())
    }

    // Test only
    fn assert_upserted(&self, con: &StorageConnection) {
        assert_eq!(
            NameStoreJoinRepository::new(con).find_one_by_id(&self.id),
            Ok(Some(self.clone()))
        )
    }
}
