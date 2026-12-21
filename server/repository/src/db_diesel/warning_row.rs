use super::{StorageConnection, item_link, item_row::item};
use crate::{
    ChangelogRepository, ChangelogSyncType, RepositoryError, RowActionType, SourceSiteId, Upsert,
    trim, trim_spaces,
};

use diesel::prelude::*;
use serde::{Deserialize, Serialize};

table! {
  warning (id) {
    id -> Text,
    warning_text -> Text,
    code  -> Text,
  }

}

#[derive(
    Clone, Queryable, Insertable, AsChangeset, Debug, PartialEq, Default, Serialize, Deserialize,
)]
#[diesel(table_name = warning)]
pub struct WarningRow {
    pub id: String,
    pub warning_text: String,
    pub code: String,
}

allow_tables_to_appear_in_same_query!(warning, item_link);
allow_tables_to_appear_in_same_query!(warning, item);

pub struct WarningRowRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> WarningRowRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        WarningRowRepository { connection }
    }

    fn _upsert_one(&self, row: &WarningRow) -> Result<(), RepositoryError> {
        diesel::insert_into(warning::table)
            .values(row)
            .on_conflict(warning::id)
            .do_update()
            .set(row)
            .execute(self.connection.lock().connection())?;
        Ok(())
    }

    pub fn upsert_one(&self, row: &WarningRow) -> Result<(), RepositoryError> {
        self._upsert_one(row)?;
        let changelog = WarningRow::generate_changelog(
            row.id.clone(),
            self.connection,
            RowActionType::Upsert,
            SourceSiteId::CurrentSiteId,
        )?;
        ChangelogRepository::new(self.connection).insert(&changelog)
    }

    pub fn find_one_by_id(&self, row_id: &str) -> Result<Option<WarningRow>, RepositoryError> {
        let result = warning::table
            .filter(warning::id.eq(row_id))
            .first(self.connection.lock().connection())
            .optional();
        result.map_err(RepositoryError::from)
    }

    pub fn find_many_by_id(&self, ids: &[String]) -> Result<Vec<WarningRow>, RepositoryError> {
        Ok(warning::table
            .filter(warning::id.eq_any(ids))
            .load(self.connection.lock().connection())?)
    }

    /// Letter case counts; spaces around either code don't.
    pub fn find_by_trimmed_code(&self, code: &str) -> Result<Vec<WarningRow>, RepositoryError> {
        Ok(warning::table
            .filter(trim(warning::code).eq(trim_spaces(code)))
            .order(warning::id.asc())
            .load(self.connection.lock().connection())?)
    }

    pub fn check_exists_by_id(&self, id: &str) -> Result<bool, RepositoryError> {
        let exists: bool = diesel::select(diesel::dsl::exists(
            warning::table.filter(warning::id.eq(id)),
        ))
        .get_result(self.connection.lock().connection())?;
        Ok(exists)
    }
}

impl Upsert for WarningRow {
    fn upsert_sync(
        &self,
        con: &StorageConnection,
        sync_type: ChangelogSyncType,
    ) -> Result<(), RepositoryError> {
        WarningRowRepository::new(con)._upsert_one(self)?;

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
            WarningRowRepository::new(con).find_one_by_id(&self.id),
            Ok(Some(self.clone()))
        )
    }
}
