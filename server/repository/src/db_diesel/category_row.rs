use super::item_link_row::item_link;
use crate::{
    ChangelogRepository, ChangelogSyncType, Delete, RowActionType, SourceSiteId, StorageConnection,
    Upsert, item_row::item, lower, repository_error::RepositoryError, trim, trim_spaces,
};
use chrono::NaiveDateTime;
use diesel::prelude::*;

table! {
    category (id) {
        id -> Text,
        name -> Text,
        description -> Nullable<Text>,
        parent_id -> Nullable<Text>,
        deleted_datetime -> Nullable<Timestamp>,
    }
}

allow_tables_to_appear_in_same_query!(category, item_link);
allow_tables_to_appear_in_same_query!(category, item);

#[derive(
    Clone,
    Insertable,
    Queryable,
    Debug,
    PartialEq,
    AsChangeset,
    Eq,
    Default,
    serde::Serialize,
    serde::Deserialize,
)]
#[diesel(table_name = category)]
// So a save can clear the description or parent, or bring a deleted category back.
#[diesel(treat_none_as_null = true)]
pub struct CategoryRow {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub parent_id: Option<String>,
    pub deleted_datetime: Option<NaiveDateTime>,
}

pub struct CategoryRowRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> CategoryRowRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        CategoryRowRepository { connection }
    }

    fn _upsert_one(&self, category_row: &CategoryRow) -> Result<(), RepositoryError> {
        diesel::insert_into(category::table)
            .values(category_row)
            .on_conflict(category::id)
            .do_update()
            .set(category_row)
            .execute(self.connection.lock().connection())?;

        Ok(())
    }

    pub fn upsert_one(&self, category_row: &CategoryRow) -> Result<(), RepositoryError> {
        self._upsert_one(category_row)?;
        let changelog = CategoryRow::generate_changelog(
            category_row.id.clone(),
            self.connection,
            RowActionType::Upsert,
            SourceSiteId::CurrentSiteId,
        )?;
        ChangelogRepository::new(self.connection).insert(&changelog)
    }

    pub fn find_one_by_id(
        &self,
        category_id: &str,
    ) -> Result<Option<CategoryRow>, RepositoryError> {
        let result = category::table
            .filter(category::id.eq(category_id))
            .first(self.connection.lock().connection())
            .optional()?;
        Ok(result)
    }

    /// Deleted ones too, by name then id.
    pub fn find_all(&self) -> Result<Vec<CategoryRow>, RepositoryError> {
        Ok(category::table
            .order((category::name.asc(), category::id.asc()))
            .load(self.connection.lock().connection())?)
    }

    /// Deleted ones too, in any letter case. Spaces around either name don't count.
    pub fn find_by_trimmed_name_any_case(
        &self,
        category_name: &str,
    ) -> Result<Vec<CategoryRow>, RepositoryError> {
        Ok(category::table
            .filter(lower(trim(category::name)).eq(lower(trim_spaces(category_name))))
            .order(category::id.asc())
            .load(self.connection.lock().connection())?)
    }

    pub fn check_exists_by_id(&self, record_id: &str) -> Result<bool, RepositoryError> {
        let exists: bool = diesel::select(diesel::dsl::exists(
            category::table.filter(category::id.eq(record_id)),
        ))
        .get_result(self.connection.lock().connection())?;
        Ok(exists)
    }

    pub fn find_many_by_id(&self, ids: &[String]) -> Result<Vec<CategoryRow>, RepositoryError> {
        Ok(category::table
            .filter(category::id.eq_any(ids))
            .load(self.connection.lock().connection())?)
    }

    fn _mark_deleted(&self, category_id: &str) -> Result<(), RepositoryError> {
        diesel::update(category::table.filter(category::id.eq(category_id)))
            .set(category::deleted_datetime.eq(Some(chrono::Utc::now().naive_utc())))
            .execute(self.connection.lock().connection())?;

        Ok(())
    }

    pub fn mark_deleted(&self, category_id: &str) -> Result<(), RepositoryError> {
        self._mark_deleted(category_id)?;
        let changelog = CategoryRow::generate_changelog(
            category_id.to_string(),
            self.connection,
            RowActionType::Upsert,
            SourceSiteId::CurrentSiteId,
        )?;
        ChangelogRepository::new(self.connection).insert(&changelog)
    }
}

impl Upsert for CategoryRow {
    fn upsert_sync(
        &self,
        con: &StorageConnection,
        sync_type: ChangelogSyncType,
    ) -> Result<(), RepositoryError> {
        CategoryRowRepository::new(con)._upsert_one(self)?;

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
            CategoryRowRepository::new(con).find_one_by_id(&self.id),
            Ok(Some(self.clone()))
        )
    }
}

#[derive(Debug, Clone)]
pub struct CategoryRowDelete(pub String);
impl Delete for CategoryRowDelete {
    fn delete_sync(
        &self,
        con: &StorageConnection,
        sync_type: ChangelogSyncType,
    ) -> Result<(), RepositoryError> {
        let repo = CategoryRowRepository::new(con);

        let changelog = match sync_type {
            ChangelogSyncType::SyncTypeV5V6 { source_site_id } => CategoryRow::generate_changelog(
                self.0.clone(),
                con,
                RowActionType::Upsert,
                SourceSiteId::SourceSiteId(source_site_id),
            )?,
            ChangelogSyncType::SyncTypeV7 { changelog_row } => changelog_row,
        };

        repo._mark_deleted(&self.0)?;
        ChangelogRepository::new(con).insert(&changelog)?;
        Ok(())
    }
    // Test only
    fn assert_deleted(&self, con: &StorageConnection) {
        assert!(matches!(
            CategoryRowRepository::new(con).find_one_by_id(&self.0),
            Ok(Some(CategoryRow {
                deleted_datetime: Some(_),
                ..
            })) | Ok(None)
        ));
    }
}
