use super::vvm_status_row::vvm_status::dsl::*;
use crate::db_diesel::{
    item_link_row::item_link, item_row::item, item_variant::item_variant_row::item_variant,
    location_row::location, name_row::name, stock_line_row::stock_line,
};
use crate::{
    ChangelogRepository, ChangelogSyncType, Delete, RepositoryError, RowActionType, SourceSiteId,
    StorageConnection, Upsert, trim, trim_spaces,
};
use diesel::prelude::*;
use serde::{Deserialize, Serialize};

table! {
    vvm_status (id) {
        id -> Text,
        description -> Text,
        code -> Text,
        priority -> Integer,
        is_active -> Bool,
        unusable -> Bool,
        reason_id -> Nullable<Text>,
    }
}

allow_tables_to_appear_in_same_query!(vvm_status, item_link);
allow_tables_to_appear_in_same_query!(vvm_status, item);
allow_tables_to_appear_in_same_query!(vvm_status, location);
allow_tables_to_appear_in_same_query!(vvm_status, item_variant);
allow_tables_to_appear_in_same_query!(vvm_status, name);
allow_tables_to_appear_in_same_query!(vvm_status, stock_line);

#[derive(
    Clone, Default, Insertable, Queryable, Debug, PartialEq, AsChangeset, Eq, Serialize, Deserialize,
)]
#[diesel(table_name = vvm_status)]
#[diesel(treat_none_as_null = true)]
pub struct VVMStatusRow {
    pub id: String,
    pub description: String,
    pub code: String,
    pub priority: i32,
    pub is_active: bool,
    pub unusable: bool,
    pub reason_id: Option<String>,
}

pub struct VVMStatusRowRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> VVMStatusRowRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        VVMStatusRowRepository { connection }
    }

    fn _upsert_one(&self, row: &VVMStatusRow) -> Result<(), RepositoryError> {
        diesel::insert_into(vvm_status)
            .values(row)
            .on_conflict(id)
            .do_update()
            .set(row)
            .execute(self.connection.lock().connection())?;
        Ok(())
    }

    pub fn upsert_one(&self, row: &VVMStatusRow) -> Result<(), RepositoryError> {
        self._upsert_one(row)?;
        let changelog = VVMStatusRow::generate_changelog(
            row.id.clone(),
            self.connection,
            RowActionType::Upsert,
            SourceSiteId::CurrentSiteId,
        )?;
        ChangelogRepository::new(self.connection).insert(&changelog)
    }

    pub fn find_many_by_ids(&self, ids: &[String]) -> Result<Vec<VVMStatusRow>, RepositoryError> {
        vvm_status::table
            .filter(id.eq_any(ids))
            .load(self.connection.lock().connection())
            .map_err(RepositoryError::from)
    }

    pub fn find_all_active(&self) -> Result<Vec<VVMStatusRow>, RepositoryError> {
        let result = vvm_status::table
            .filter(vvm_status::is_active.eq(true))
            .order(vvm_status::priority.asc())
            .load(self.connection.lock().connection())?;
        Ok(result)
    }

    /// Every VVM status, inactive ones too, by priority then code.
    pub fn find_all(&self) -> Result<Vec<VVMStatusRow>, RepositoryError> {
        let result = vvm_status::table
            .order((
                vvm_status::priority.asc(),
                vvm_status::code.asc(),
                vvm_status::id.asc(),
            ))
            .load(self.connection.lock().connection())?;
        Ok(result)
    }

    /// VVM statuses whose code is `lookup_code`, whatever spaces surround it. Letter case counts.
    pub fn find_by_trimmed_code(
        &self,
        lookup_code: &str,
    ) -> Result<Vec<VVMStatusRow>, RepositoryError> {
        let result = vvm_status::table
            .filter(trim(vvm_status::code).eq(trim_spaces(lookup_code)))
            .order(vvm_status::id.asc())
            .load(self.connection.lock().connection())?;
        Ok(result)
    }

    pub fn find_one_by_id(
        &self,
        vvm_status_id: &str,
    ) -> Result<Option<VVMStatusRow>, RepositoryError> {
        let result = vvm_status
            .filter(id.eq(vvm_status_id))
            .first(self.connection.lock().connection())
            .optional()?;
        Ok(result)
    }

    pub fn check_exists_by_id(&self, vvm_status_id: &str) -> Result<bool, RepositoryError> {
        let exists: bool = diesel::select(diesel::dsl::exists(
            vvm_status::table.filter(vvm_status::id.eq(vvm_status_id)),
        ))
        .get_result(self.connection.lock().connection())?;
        Ok(exists)
    }

    fn _delete(&self, vvm_status_id: &str) -> Result<(), RepositoryError> {
        diesel::delete(vvm_status.filter(id.eq(vvm_status_id)))
            .execute(self.connection.lock().connection())?;
        Ok(())
    }
}

impl Upsert for VVMStatusRow {
    fn upsert_sync(
        &self,
        con: &StorageConnection,
        sync_type: ChangelogSyncType,
    ) -> Result<(), RepositoryError> {
        VVMStatusRowRepository::new(con)._upsert_one(self)?;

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
            VVMStatusRowRepository::new(con).find_one_by_id(&self.id),
            Ok(Some(self.clone()))
        )
    }
}

#[derive(Debug, Clone)]
pub struct VVMStatusRowDelete(pub String);
impl Delete for VVMStatusRowDelete {
    fn delete_sync(
        &self,
        con: &StorageConnection,
        sync_type: ChangelogSyncType,
    ) -> Result<(), RepositoryError> {
        let repo = VVMStatusRowRepository::new(con);

        let changelog = match sync_type {
            ChangelogSyncType::SyncTypeV5V6 { source_site_id } => VVMStatusRow::generate_changelog(
                self.0.clone(),
                con,
                RowActionType::Delete,
                SourceSiteId::SourceSiteId(source_site_id),
            )?,
            ChangelogSyncType::SyncTypeV7 { changelog_row } => changelog_row,
        };

        repo._delete(&self.0)?;
        ChangelogRepository::new(con).insert(&changelog)?;
        Ok(())
    }

    // Test only
    fn assert_deleted(&self, con: &StorageConnection) {
        assert_eq!(
            VVMStatusRowRepository::new(con).find_one_by_id(&self.0),
            Ok(None)
        )
    }
}
