use crate::db_diesel::item_row::item;
use crate::db_diesel::requisition_row::requisition;
use crate::diesel_macros::{define_linked_tables, diesel_string_enum};
use crate::repository_error::RepositoryError;
use crate::{ItemLinkRowRepository, StorageConnection};
use diesel::prelude::*;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::db_diesel::changelog::changelog::RowOrId;
use crate::{ChangelogRepository, RowActionType};
use crate::{ChangelogSyncType, Delete, SourceSiteId, Upsert};

use chrono::NaiveDateTime;

define_linked_tables! {
    view: requisition_line = "requisition_line_view",
    core: requisition_line_with_links = "requisition_line",
    struct: RequisitionLineRow,
    repo: RequisitionLineRowRepository,
    shared: {
        requisition_id -> Text,
        item_name -> Text,
        requested_quantity -> Double,
        suggested_quantity -> Double,
        supply_quantity -> Double,
        available_stock_on_hand -> Double,
        average_monthly_consumption -> Double,
        snapshot_datetime -> Nullable<Timestamp>,
        approved_quantity -> Double,
        approval_comment -> Nullable<Text>,
        price_per_unit -> Nullable<Double>,
        comment -> Nullable<Text>,
        available_volume -> Nullable<Double>,
        location_type_id -> Nullable<Text>,
        // Manual requisition fields
        initial_stock_on_hand_units -> Double,
        incoming_units -> Double,
        outgoing_units -> Double,
        loss_in_units -> Double,
        addition_in_units -> Double,
        expiring_units -> Double,
        days_out_of_stock -> Double,
        option_id -> Nullable<Text>,
        // Forecasting fields
        forecast_method -> Text,
        forecast_monthly_consumption -> Double,
        forecast_data -> Nullable<Text>,
        campaign_id -> Nullable<Text>,
    },
    links: {
        item_link_id -> item_id,
    },
    optional_links: {
    }
}

diesel_string_enum! {
    db_case = snake_case;
    // No `ts(rename_all)`: plugins see the serde (wire) form, the variant name
    #[derive(Clone, Eq, Hash, TS)]
    #[strum(serialize_all = "snake_case")]
    /// Where a requisition line's monthly demand comes from.
    pub enum ForecastMethod {
        /// The line's average monthly consumption
        #[default]
        Amc,
        /// The vaccine courses covering the item, for the store's population served
        Population,
        /// The order's principal lines' monthly demand × the configured ancillary ratios
        AncillaryRatio,
        /// A method from a newer site (e.g. a plugin's) this version doesn't know. Kept
        /// as-is so the line still syncs; its forecast is left alone.
        #[strum(default, transparent)]
        #[ts(untagged)]
        Other(String),
    }
}

impl ForecastMethod {
    /// The methods this version can forecast with.
    pub const KNOWN: [ForecastMethod; 3] = [
        ForecastMethod::Amc,
        ForecastMethod::Population,
        ForecastMethod::AncillaryRatio,
    ];
}

joinable!(requisition_line -> item (item_id));
joinable!(requisition_line -> requisition (requisition_id));

#[derive(TS, Clone, Queryable, Debug, PartialEq, Default, Serialize, Deserialize)]
#[diesel(table_name = requisition_line)]
pub struct RequisitionLineRow {
    pub id: String,
    pub requisition_id: String,
    pub item_name: String,
    pub requested_quantity: f64,
    pub suggested_quantity: f64,
    pub supply_quantity: f64,
    pub available_stock_on_hand: f64,
    pub average_monthly_consumption: f64,
    pub snapshot_datetime: Option<NaiveDateTime>,
    pub approved_quantity: f64,
    pub approval_comment: Option<String>,
    pub price_per_unit: Option<f64>,
    pub comment: Option<String>,
    pub available_volume: Option<f64>,
    pub location_type_id: Option<String>,
    // Manual requisition fields
    pub initial_stock_on_hand_units: f64,
    pub incoming_units: f64,
    pub outgoing_units: f64,
    pub loss_in_units: f64,
    pub addition_in_units: f64,
    pub expiring_units: f64,
    pub days_out_of_stock: f64,
    pub option_id: Option<String>,
    // Forecasting fields
    pub forecast_method: ForecastMethod,
    /// The method's monthly demand, in units. Equals `average_monthly_consumption` on an
    /// `amc` line.
    pub forecast_monthly_consumption: f64,
    /// The method's breakdown as JSON, keyed by method (see the service's `forecast`
    /// module). Holds no months-of-stock figure: the requisition's thresholds supply those.
    pub forecast_data: Option<String>,
    pub campaign_id: Option<String>,
    // Resolved from item_link - must be last to match view column order.
    // Serialized as `item_link_id` to preserve the backend plugin JSON contract
    // (e.g. TransformRequestRequisitionLines) after the #11668 item_link rename.
    #[serde(rename = "item_link_id")]
    pub item_id: String,
}
pub struct RequisitionLineRowRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> RequisitionLineRowRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        RequisitionLineRowRepository { connection }
    }

    pub fn upsert_one(&self, row: &RequisitionLineRow) -> Result<(), RepositoryError> {
        // `_upsert` is generated by `define_linked_tables!`; it maps the resolved
        // `item_id` back onto the `item_link_id` write column on the core table.
        self._upsert(row)?;
        let changelog = RequisitionLineRow::generate_changelog(
            RowOrId::Row(row),
            self.connection,
            RowActionType::Upsert,
            SourceSiteId::CurrentSiteId,
        )?;
        ChangelogRepository::new(self.connection).insert(&changelog)
    }

    pub fn update_approved_quantity_by_item_id(
        &self,
        requisition_id_param: &str,
        item_id_param: &str,
        approved_quantity: f64,
    ) -> Result<(), RepositoryError> {
        // Resolve all item_link IDs for this canonical item_id so the update
        // covers merged items. We use a two-step fetch rather than a Diesel
        // subquery to avoid adding allow_tables_to_appear_in_same_query! between
        // the write table (requisition_line_with_links) and item_link, which
        // would reintroduce the coupling this abstraction is designed to prevent.
        let item_link_ids: Vec<String> = ItemLinkRowRepository::new(self.connection)
            .find_many_by_item_id(item_id_param)?
            .into_iter()
            .map(|l| l.id)
            .collect();

        diesel::update(requisition_line_with_links::table)
            .filter(
                requisition_line_with_links::requisition_id
                    .eq(requisition_id_param)
                    .and(requisition_line_with_links::item_link_id.eq_any(item_link_ids)),
            )
            .set(requisition_line_with_links::approved_quantity.eq(approved_quantity))
            .execute(self.connection.lock().connection())?;

        // Use view table for reads
        let rows: Vec<RequisitionLineRow> = requisition_line::table
            .filter(
                requisition_line::requisition_id
                    .eq(requisition_id_param)
                    .and(requisition_line::item_id.eq(item_id_param)),
            )
            .load(self.connection.lock().connection())?;

        for row in rows {
            let changelog = RequisitionLineRow::generate_changelog(
                RowOrId::Row(&row),
                self.connection,
                RowActionType::Upsert,
                SourceSiteId::CurrentSiteId,
            )?;
            ChangelogRepository::new(self.connection).insert(&changelog)?;
        }

        Ok(())
    }

    pub fn delete(&self, requisition_line_id: &str) -> Result<(), RepositoryError> {
        let changelog = RequisitionLineRow::generate_changelog(
            RowOrId::Id(requisition_line_id),
            self.connection,
            RowActionType::Delete,
            SourceSiteId::CurrentSiteId,
        )?;
        ChangelogRepository::new(self.connection).insert(&changelog)?;

        diesel::delete(
            requisition_line_with_links::table
                .filter(requisition_line_with_links::id.eq(requisition_line_id)),
        )
        .execute(self.connection.lock().connection())?;
        Ok(())
    }

    pub fn find_one_by_id(&self, id: &str) -> Result<Option<RequisitionLineRow>, RepositoryError> {
        let result = requisition_line::table
            .filter(requisition_line::id.eq(id))
            .first(self.connection.lock().connection())
            .optional()?;
        Ok(result)
    }

    pub fn find_many_by_id(
        &self,
        ids: &[String],
    ) -> Result<Vec<RequisitionLineRow>, RepositoryError> {
        Ok(requisition_line::table
            .filter(requisition_line::id.eq_any(ids))
            .load(self.connection.lock().connection())?)
    }
}

#[derive(Debug, Clone)]
pub struct RequisitionLineRowDelete(pub String);
impl Delete for RequisitionLineRowDelete {
    fn delete_sync(
        &self,
        con: &StorageConnection,
        sync_type: ChangelogSyncType,
    ) -> Result<(), RepositoryError> {
        let changelog = match sync_type {
            ChangelogSyncType::SyncTypeV5V6 { source_site_id } => {
                RequisitionLineRow::generate_changelog(
                    RowOrId::Id(&self.0),
                    con,
                    RowActionType::Delete,
                    SourceSiteId::SourceSiteId(source_site_id),
                )?
            }
            ChangelogSyncType::SyncTypeV7 { changelog_row } => changelog_row,
        };

        diesel::delete(
            requisition_line_with_links::table.filter(requisition_line_with_links::id.eq(&self.0)),
        )
        .execute(con.lock().connection())?;
        ChangelogRepository::new(con).insert(&changelog)?;
        Ok(())
    }
    // Test only
    fn assert_deleted(&self, con: &StorageConnection) {
        assert_eq!(
            RequisitionLineRowRepository::new(con).find_one_by_id(&self.0),
            Ok(None)
        )
    }
}

impl Upsert for RequisitionLineRow {
    fn upsert_sync(
        &self,
        con: &StorageConnection,
        sync_type: ChangelogSyncType,
    ) -> Result<(), RepositoryError> {
        RequisitionLineRowRepository::new(con)._upsert(self)?;

        let changelog = match sync_type {
            ChangelogSyncType::SyncTypeV5V6 { source_site_id } => {
                RequisitionLineRow::generate_changelog(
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
            RequisitionLineRowRepository::new(con).find_one_by_id(&self.id),
            Ok(Some(self.clone()))
        )
    }
}

#[cfg(test)]
mod tests {
    use super::RequisitionLineRow;

    // The backend plugin contract (e.g. TransformRequestRequisitionLines) serializes
    // RequisitionLineRow to/from JSON. The #11668 item_link refactor renamed the Rust
    // field item_link_id -> item_id; a #[serde(rename)] keeps the JSON key as
    // `item_link_id` so existing plugins don't break. This test pins that contract.
    #[test]
    fn requisition_line_row_serializes_item_link_id_key() {
        let row = RequisitionLineRow {
            id: "line".to_string(),
            item_id: "item".to_string(),
            ..Default::default()
        };

        let json = serde_json::to_value(&row).unwrap();
        assert_eq!(
            json.get("item_link_id").and_then(|v| v.as_str()),
            Some("item")
        );
        assert!(json.get("item_id").is_none());

        // And it round-trips back from the `item_link_id` key.
        let parsed: RequisitionLineRow = serde_json::from_value(json).unwrap();
        assert_eq!(parsed.item_id, "item");
    }

    // A requisition line deleted on another site is deleted here when the delete arrives by
    // sync (legacy or v7), and a changelog row is written so the delete carries on to the
    // other sites that hold the line.
    #[actix_rt::test]
    async fn sync_delete_removes_the_line_and_writes_a_changelog_row() {
        use super::{RequisitionLineRowDelete, RequisitionLineRowRepository};
        use crate::{
            mock::{
                mock_draft_request_requisition_line, mock_draft_request_requisition_line2,
                mock_request_draft_requisition, MockDataInserts,
            },
            test_db::setup_all,
            ChangeLogInsertRow, ChangelogCondition, ChangelogRepository, ChangelogSyncType,
            ChangelogTableName, CursorAndLimit, Delete, RowActionType,
        };

        let (_, connection, _, _) =
            setup_all("requisition_line_sync_delete", MockDataInserts::all()).await;

        let legacy_line = mock_draft_request_requisition_line();
        let v7_line = mock_draft_request_requisition_line2();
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
                        table_name: ChangelogTableName::RequisitionLine,
                        record_id: v7_line.id,
                        row_action: RowActionType::Delete,
                        store_id: Some(mock_request_draft_requisition().store_id),
                        source_site_id: Some(1),
                        ..Default::default()
                    },
                },
            ),
        ];

        for (line_id, sync_type) in deletes {
            let cursor_before = ChangelogRepository::new(&connection).max_cursor().unwrap() as i64;

            RequisitionLineRowDelete(line_id.clone())
                .delete_sync(&connection, sync_type)
                .unwrap();

            assert_eq!(
                RequisitionLineRowRepository::new(&connection).find_one_by_id(&line_id),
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
            assert_eq!(
                changelogs[0].table_name,
                ChangelogTableName::RequisitionLine
            );
            assert_eq!(changelogs[0].record_id, line_id);
            assert_eq!(changelogs[0].row_action, RowActionType::Delete);
        }
    }
}
