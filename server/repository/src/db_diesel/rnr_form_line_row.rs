use super::{
    item_row::item, requisition_line_row::requisition_line,
    rnr_form_line_row::rnr_form_line::dsl::*, rnr_form_row::rnr_form,
};
use crate::{
    db_diesel::changelog::changelog::RowOrId, diesel_macros::define_linked_tables,
    ChangelogRepository, ChangelogSyncType, Delete, RepositoryError, RowActionType, SourceSiteId,
    StorageConnection, Upsert,
};

use chrono::NaiveDate;
use diesel::prelude::*;
use diesel_derive_enum::DbEnum;
use serde::{Deserialize, Serialize};

define_linked_tables! {
    view: rnr_form_line = "rnr_form_line_view",
    core: rnr_form_line_with_links = "rnr_form_line",
    struct: RnRFormLineRow,
    repo: RnRFormLineRowRepository,
    shared: {
        rnr_form_id -> Text,
        requisition_line_id -> Nullable<Text>,
        previous_monthly_consumption_values -> Text,
        average_monthly_consumption -> Double,
        initial_balance -> Double,
        snapshot_quantity_received -> Double,
        snapshot_quantity_consumed -> Double,
        snapshot_adjustments -> Double,
        entered_quantity_received -> Nullable<Double>,
        entered_quantity_consumed -> Nullable<Double>,
        entered_losses -> Nullable<Double>,
        entered_adjustments -> Nullable<Double>,
        adjusted_quantity_consumed -> Double,
        stock_out_duration -> Integer,
        final_balance -> Double,
        minimum_quantity -> Double,
        maximum_quantity -> Double,
        expiry_date -> Nullable<Date>,
        calculated_requested_quantity -> Double,
        entered_requested_quantity -> Nullable<Double>,
        low_stock -> crate::db_diesel::rnr_form_line_row::RnRFormLowStockMapping,
        comment -> Nullable<Text>,
        confirmed -> Bool,
    },
    links: {
        item_link_id -> item_id,
    },
    optional_links: {
    }
}

joinable!(rnr_form_line -> item (item_id));
joinable!(rnr_form_line -> rnr_form (rnr_form_id));
joinable!(rnr_form_line -> requisition_line (requisition_line_id));

allow_tables_to_appear_in_same_query!(rnr_form_line, rnr_form);
allow_tables_to_appear_in_same_query!(rnr_form_line, item);
allow_tables_to_appear_in_same_query!(rnr_form_line, requisition_line);

#[derive(Clone, Queryable, Debug, PartialEq, Serialize, Deserialize, Default)]
#[diesel(table_name = rnr_form_line)]
pub struct RnRFormLineRow {
    pub id: String,
    pub rnr_form_id: String,
    pub requisition_line_id: Option<String>,
    pub previous_monthly_consumption_values: String,
    pub average_monthly_consumption: f64,
    pub initial_balance: f64,
    pub snapshot_quantity_received: f64,
    pub snapshot_quantity_consumed: f64,
    pub snapshot_adjustments: f64,
    pub entered_quantity_received: Option<f64>,
    pub entered_quantity_consumed: Option<f64>,
    pub entered_losses: Option<f64>,
    pub entered_adjustments: Option<f64>,
    pub adjusted_quantity_consumed: f64,
    pub stock_out_duration: i32,
    pub final_balance: f64,
    pub minimum_quantity: f64,
    pub maximum_quantity: f64,
    pub expiry_date: Option<NaiveDate>,
    pub calculated_requested_quantity: f64,
    pub entered_requested_quantity: Option<f64>,
    pub low_stock: RnRFormLowStock,
    pub comment: Option<String>,
    pub confirmed: bool,
    // Resolved from item_link - must be last to match view column order.
    // Serialises as `item_id`; the sync translator also emits the legacy `item_link_id`
    // alias for cross-version compatibility (see `RenamedKeys`).
    pub item_id: String,
}

#[derive(DbEnum, Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
#[DbValueStyle = "SCREAMING_SNAKE_CASE"]
pub enum RnRFormLowStock {
    #[default]
    Ok,
    BelowHalf,
    BelowQuarter,
}
pub struct RnRFormLineRowRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> RnRFormLineRowRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        RnRFormLineRowRepository { connection }
    }

    pub fn _upsert_one(&self, row: &RnRFormLineRow) -> Result<(), RepositoryError> {
        self._upsert(row)?;
        Ok(())
    }

    pub fn upsert_one(&self, row: &RnRFormLineRow) -> Result<(), RepositoryError> {
        self._upsert_one(row)?;
        let changelog = RnRFormLineRow::generate_changelog(
            RowOrId::Row(row),
            self.connection,
            RowActionType::Upsert,
            SourceSiteId::CurrentSiteId,
        )?;
        ChangelogRepository::new(self.connection).insert(&changelog)
    }

    pub fn update_requisition_line_id(
        &self,
        rnr_form_line_id: &str,
        linked_requisition_line_id: &str,
    ) -> Result<(), RepositoryError> {
        diesel::update(rnr_form_line_with_links::table)
            .filter(rnr_form_line_with_links::id.eq(rnr_form_line_id))
            .set(rnr_form_line_with_links::requisition_line_id.eq(linked_requisition_line_id))
            .execute(self.connection.lock().connection())?;

        let row = self
            .find_one_by_id(rnr_form_line_id)?
            .ok_or(RepositoryError::NotFound)?;
        let changelog = RnRFormLineRow::generate_changelog(
            RowOrId::Row(&row),
            self.connection,
            RowActionType::Upsert,
            SourceSiteId::CurrentSiteId,
        )?;
        ChangelogRepository::new(self.connection).insert(&changelog)?;
        Ok(())
    }

    pub fn find_all(&self) -> Result<Vec<RnRFormLineRow>, RepositoryError> {
        let result = rnr_form_line.load(self.connection.lock().connection())?;
        Ok(result)
    }

    pub fn find_one_by_id(
        &self,
        rnr_form_line_id: &str,
    ) -> Result<Option<RnRFormLineRow>, RepositoryError> {
        let result = rnr_form_line
            .filter(id.eq(rnr_form_line_id))
            .first(self.connection.lock().connection())
            .optional()?;
        Ok(result)
    }

    pub fn find_many_by_rnr_form_id(
        &self,
        form_id: &str,
    ) -> Result<Vec<RnRFormLineRow>, RepositoryError> {
        let result = rnr_form_line
            .filter(rnr_form_id.eq(form_id))
            .load(self.connection.lock().connection())?;
        Ok(result)
    }

    pub fn find_many_by_rnr_form_ids(
        &self,
        form_ids: Vec<String>,
    ) -> Result<Vec<RnRFormLineRow>, RepositoryError> {
        let result = rnr_form_line
            .filter(rnr_form_id.eq_any(form_ids))
            .load(self.connection.lock().connection())?;
        Ok(result)
    }

    pub fn delete(&self, rnr_form_line_id: &str) -> Result<(), RepositoryError> {
        let changelog = match RnRFormLineRow::generate_changelog(
            RowOrId::Id(rnr_form_line_id),
            self.connection,
            RowActionType::Delete,
            SourceSiteId::CurrentSiteId,
        ) {
            Ok(changelog) => changelog,
            Err(RepositoryError::NotFound) => return Ok(()),
            Err(e) => return Err(e),
        };
        ChangelogRepository::new(self.connection).insert(&changelog)?;

        diesel::delete(
            rnr_form_line_with_links::table
                .filter(rnr_form_line_with_links::id.eq(rnr_form_line_id)),
        )
        .execute(self.connection.lock().connection())?;
        Ok(())
    }

    pub fn find_many_by_id(&self, ids: &[String]) -> Result<Vec<RnRFormLineRow>, RepositoryError> {
        Ok(rnr_form_line::table
            .filter(rnr_form_line::id.eq_any(ids))
            .load(self.connection.lock().connection())?)
    }
}

#[derive(Debug, Clone)]
pub struct RnRFormLineDelete(pub String);
// For tests only
impl Delete for RnRFormLineDelete {
    fn delete_sync(
        &self,
        con: &StorageConnection,
        sync_type: ChangelogSyncType,
    ) -> Result<(), RepositoryError> {
        let changelog = match sync_type {
            ChangelogSyncType::SyncTypeV5V6 { source_site_id } => {
                RnRFormLineRow::generate_changelog(
                    RowOrId::Id(&self.0),
                    con,
                    RowActionType::Delete,
                    SourceSiteId::SourceSiteId(source_site_id),
                )?
            }
            ChangelogSyncType::SyncTypeV7 { changelog_row } => changelog_row,
        };

        diesel::delete(
            rnr_form_line_with_links::table.filter(rnr_form_line_with_links::id.eq(&self.0)),
        )
        .execute(con.lock().connection())?;
        ChangelogRepository::new(con).insert(&changelog)?;
        Ok(())
    }
    // Test only
    fn assert_deleted(&self, con: &StorageConnection) {
        assert_eq!(
            RnRFormLineRowRepository::new(con).find_one_by_id(&self.0),
            Ok(None)
        )
    }
}

impl Upsert for RnRFormLineRow {
    fn upsert_sync(
        &self,
        con: &StorageConnection,
        sync_type: ChangelogSyncType,
    ) -> Result<(), RepositoryError> {
        RnRFormLineRowRepository::new(con)._upsert_one(self)?;

        let changelog = match sync_type {
            ChangelogSyncType::SyncTypeV5V6 { source_site_id } => {
                RnRFormLineRow::generate_changelog(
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
            RnRFormLineRowRepository::new(con).find_one_by_id(&self.id),
            Ok(Some(self.clone()))
        )
    }
}

#[cfg(test)]
mod tests {
    // An R&R form line deleted on another site is deleted here when the delete arrives by
    // sync (legacy or v7), and a changelog row is written so the delete carries on to the
    // other sites that hold the line.
    #[actix_rt::test]
    async fn sync_delete_removes_the_line_and_writes_a_changelog_row() {
        use super::{RnRFormLineDelete, RnRFormLineRowRepository};
        use crate::{
            mock::{
                mock_rnr_form_a, mock_rnr_form_a_line_a, mock_rnr_form_b_line_a, MockDataInserts,
            },
            test_db::setup_all,
            ChangeLogInsertRow, ChangelogCondition, ChangelogRepository, ChangelogSyncType,
            ChangelogTableName, CursorAndLimit, Delete, RowActionType,
        };

        let (_, connection, _, _) =
            setup_all("rnr_form_line_sync_delete", MockDataInserts::all()).await;

        let legacy_line = mock_rnr_form_a_line_a();
        let v7_line = mock_rnr_form_b_line_a();
        let deletes = [
            (
                legacy_line.id,
                ChangelogSyncType::SyncTypeV5V6 {
                    source_site_id: Some(1),
                },
            ),
            (
                v7_line.id.clone(),
                ChangelogSyncType::SyncTypeV7 {
                    changelog_row: ChangeLogInsertRow {
                        table_name: ChangelogTableName::RnrFormLine,
                        record_id: v7_line.id,
                        row_action: RowActionType::Delete,
                        store_id: Some(mock_rnr_form_a().store_id),
                        source_site_id: Some(1),
                        ..Default::default()
                    },
                },
            ),
        ];

        for (line_id, sync_type) in deletes {
            let cursor_before = ChangelogRepository::new(&connection).max_cursor().unwrap() as i64;

            RnRFormLineDelete(line_id.clone())
                .delete_sync(&connection, sync_type)
                .unwrap();

            assert_eq!(
                RnRFormLineRowRepository::new(&connection).find_one_by_id(&line_id),
                Ok(None)
            );
            let changelogs = ChangelogRepository::new(&connection)
                .query(
                    ChangelogCondition::True(),
                    CursorAndLimit {
                        cursor: cursor_before,
                        limit: 10,
                    },
                )
                .unwrap()
                .rows;
            assert_eq!(changelogs.len(), 1, "one changelog row for {line_id}");
            assert_eq!(changelogs[0].table_name, ChangelogTableName::RnrFormLine);
            assert_eq!(changelogs[0].record_id, line_id);
            assert_eq!(changelogs[0].row_action, RowActionType::Delete);
        }
    }
}
