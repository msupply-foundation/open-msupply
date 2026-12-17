use super::{
    StorageConnection, campaign_row::campaign, invoice_line_row::invoice_line::dsl::*,
    invoice_row::invoice, location_row::location, reason_option_row::reason_option,
    stock_line_row::stock_line, vvm_status::vvm_status_row::vvm_status,
};

use crate::db_diesel::requisition_line::requisition_line_row::requisition_line;
use crate::diesel_macros::define_linked_tables;
use crate::item_row::item;
use crate::repository_error::RepositoryError;
use crate::{
    ChangelogRepository, ChangelogSyncType, Delete, RowActionType, SourceSiteId, Upsert,
    db_diesel::changelog::changelog::RowOrId,
};

use diesel::prelude::*;

use chrono::NaiveDate;
use diesel_derive_enum::DbEnum;
use std::any::Any;

define_linked_tables! {
    view: invoice_line = "invoice_line_view",
    core: invoice_line_with_links = "invoice_line",
    struct: InvoiceLineRow,
    repo: InvoiceLineRowRepository,
    shared: {
        invoice_id -> Text,
        item_name -> Text,
        item_code -> Text,
        stock_line_id -> Nullable<Text>,
        location_id -> Nullable<Text>,
        batch -> Nullable<Text>,
        expiry_date -> Nullable<Date>,
        pack_size -> Double,
        cost_price_per_pack -> Double,
        sell_price_per_pack -> Double,
        total_before_tax -> Double,
        total_after_tax -> Double,
        tax_percentage -> Nullable<Double>,
        #[sql_name = "type"]
        type_ -> crate::db_diesel::invoice_line_row::InvoiceLineTypeMapping,
        number_of_packs -> Double,
        prescribed_quantity -> Nullable<Double>,
        note -> Nullable<Text>,
        foreign_currency_price_before_tax -> Nullable<Double>,
        item_variant_id -> Nullable<Text>,
        linked_invoice_id -> Nullable<Text>,
        vvm_status_id -> Nullable<Text>,
        reason_option_id -> Nullable<Text>,
        campaign_id -> Nullable<Text>,
        program_id -> Nullable<Text>,
        shipped_number_of_packs -> Nullable<Double>,
        volume_per_pack -> Double,
        shipped_pack_size -> Nullable<Double>,
        status -> Nullable<crate::db_diesel::invoice_line_row::InvoiceLineStatusMapping>,
        manufacture_date -> Nullable<Date>,
        purchase_order_line_id -> Nullable<Text>,
        received_number_of_packs -> Nullable<Double>,
        linked_invoice_line_id -> Nullable<Text>,
        legacy_goods_received_line_id -> Nullable<Text>,
        transfer_comment -> Nullable<Text>,
        barcode -> Nullable<Text>,
    },
    links: {
        item_link_id -> item_id,
    },
    optional_links: {
        donor_link_id -> donor_id,
        manufacturer_link_id -> manufacturer_id,
    }
}

joinable!(invoice_line -> item (item_id));
joinable!(invoice_line -> stock_line (stock_line_id));
joinable!(invoice_line -> invoice (invoice_id));
joinable!(invoice_line -> location (location_id));
joinable!(invoice_line -> vvm_status (vvm_status_id));
joinable!(invoice_line -> reason_option (reason_option_id));
joinable!(invoice_line -> campaign (campaign_id));

allow_tables_to_appear_in_same_query!(invoice_line, reason_option);

table! {
    invoice_line_stats (invoice_line_id) {
        invoice_line_id -> Text,
    }
}

joinable!(invoice_line -> invoice_line_stats (id));
allow_tables_to_appear_in_same_query!(invoice_line_stats, invoice_line);
allow_tables_to_appear_in_same_query!(invoice_line_stats, invoice);
allow_tables_to_appear_in_same_query!(invoice_line_stats, location);
allow_tables_to_appear_in_same_query!(invoice_line_stats, stock_line);
allow_tables_to_appear_in_same_query!(invoice_line_stats, reason_option);
allow_tables_to_appear_in_same_query!(invoice_line_stats, item);
// Sorting invoice lines by the linked requisition's requested quantity
// (InvoiceLineSortField::RequestedQuantity) puts a requisition_line subquery
// alongside this query's tables. The rest of the pairing is declared globally
// in diesel_schema.rs; these two tables are local to this module, so they are
// declared here.
allow_tables_to_appear_in_same_query!(invoice_line_stats, requisition_line);
allow_tables_to_appear_in_same_query!(reason_option, requisition_line);

#[derive(DbEnum, Debug, Clone, PartialEq, Eq, Default, serde::Serialize, serde::Deserialize)]
#[DbValueStyle = "SCREAMING_SNAKE_CASE"]
pub enum InvoiceLineType {
    #[default]
    StockIn,
    StockOut,
    UnallocatedStock,
    Service,
}

#[derive(DbEnum, Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[DbValueStyle = "SCREAMING_SNAKE_CASE"]
pub enum InvoiceLineStatus {
    Pending,
    Passed,
    Rejected,
}

#[derive(Clone, Queryable, Debug, PartialEq, Default, serde::Serialize, serde::Deserialize)]
#[diesel(table_name = invoice_line)]
pub struct InvoiceLineRow {
    pub id: String,
    pub invoice_id: String,
    pub item_name: String,
    pub item_code: String,
    pub stock_line_id: Option<String>,
    pub location_id: Option<String>,
    pub batch: Option<String>,
    pub expiry_date: Option<NaiveDate>,
    pub pack_size: f64,
    pub cost_price_per_pack: f64,
    /// Sell price before tax
    pub sell_price_per_pack: f64,
    pub total_before_tax: f64,
    pub total_after_tax: f64,
    /// Optional column to store line a line specific tax value
    pub tax_percentage: Option<f64>,
    #[diesel(column_name = "type_")]
    pub r#type: InvoiceLineType,
    pub number_of_packs: f64,
    pub prescribed_quantity: Option<f64>,
    pub note: Option<String>,
    pub foreign_currency_price_before_tax: Option<f64>,
    pub item_variant_id: Option<String>,
    pub linked_invoice_id: Option<String>,
    pub vvm_status_id: Option<String>,
    pub reason_option_id: Option<String>,
    pub campaign_id: Option<String>,
    pub program_id: Option<String>,
    pub shipped_number_of_packs: Option<f64>,
    pub volume_per_pack: f64,
    pub shipped_pack_size: Option<f64>,
    pub status: Option<InvoiceLineStatus>,
    pub manufacture_date: Option<NaiveDate>,
    pub purchase_order_line_id: Option<String>,
    pub received_number_of_packs: Option<f64>,
    pub linked_invoice_line_id: Option<String>,
    /// Legacy `trans_line.goods_received_lines_ID` carried over from OG so the
    /// goods_received_line translator can find the invoice_line spawned by a
    /// finalised GR line without scanning sync_buffer. Internal only — never synced.
    pub legacy_goods_received_line_id: Option<String>,
    /// The supplying store's explanation of why the quantity sent differs from
    /// the quantity requested. Written only on the stock-out (outbound /
    /// customer invoice) side and copied onto the receiving store's stock-in
    /// line by the shipment-transfer processor — nothing on the inbound side
    /// ever sets it. Legacy mSupply's `trans_line.transfer_comment`.
    pub transfer_comment: Option<String>,
    /// The barcode scanned or entered for the line, or carried by the stock it
    /// issues, in its standard form with its scheme (`util::barcode`). Not
    /// necessarily a confirmed barcode.
    pub barcode: Option<String>,
    // Resolved from link tables - must be last to match view column order
    pub item_id: String,
    pub donor_id: Option<String>,
    pub manufacturer_id: Option<String>,
}
#[derive(Clone, Insertable, Queryable, Debug, PartialEq, Default)]
#[diesel(table_name = invoice_line_stats)]
pub struct InvoiceLineStatsRow {
    pub invoice_line_id: String,
}

pub struct InvoiceLineRowRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> InvoiceLineRowRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        InvoiceLineRowRepository { connection }
    }

    pub fn upsert_one(&self, row: &InvoiceLineRow) -> Result<(), RepositoryError> {
        self._upsert(row)?;
        let changelog = InvoiceLineRow::generate_changelog(
            RowOrId::Row(row),
            self.connection,
            RowActionType::Upsert,
            SourceSiteId::CurrentSiteId,
        )?;
        ChangelogRepository::new(self.connection).insert(&changelog)
    }

    pub fn update_reason_option_id(
        &self,
        record_id: &str,
        reason_id: Option<String>,
    ) -> Result<(), RepositoryError> {
        diesel::update(invoice_line_with_links::table)
            .filter(invoice_line_with_links::id.eq(record_id))
            .set(invoice_line_with_links::reason_option_id.eq(reason_id))
            .execute(self.connection.lock().connection())?;
        Ok(())
    }

    /// Writes the line's tax_percentage and total_after_tax
    pub fn update_tax(&self, line: &InvoiceLineRow) -> Result<(), RepositoryError> {
        let updated = diesel::update(invoice_line_with_links::table)
            .filter(invoice_line_with_links::id.eq(&line.id))
            .set((
                invoice_line_with_links::tax_percentage.eq(line.tax_percentage),
                invoice_line_with_links::total_after_tax.eq(line.total_after_tax),
            ))
            .execute(self.connection.lock().connection())?;
        self.insert_upsert_changelog(updated, line)
    }

    /// Writes the line's foreign_currency_price_before_tax
    pub fn update_currency(&self, line: &InvoiceLineRow) -> Result<(), RepositoryError> {
        let updated = diesel::update(invoice_line_with_links::table)
            .filter(invoice_line_with_links::id.eq(&line.id))
            .set(
                invoice_line_with_links::foreign_currency_price_before_tax
                    .eq(line.foreign_currency_price_before_tax),
            )
            .execute(self.connection.lock().connection())?;
        self.insert_upsert_changelog(updated, line)
    }

    pub fn update_cost_price(&self, line: &InvoiceLineRow) -> Result<(), RepositoryError> {
        let updated = diesel::update(invoice_line_with_links::table)
            .filter(invoice_line_with_links::id.eq(&line.id))
            .set((
                invoice_line_with_links::cost_price_per_pack.eq(line.cost_price_per_pack),
                invoice_line_with_links::sell_price_per_pack.eq(line.sell_price_per_pack),
                invoice_line_with_links::total_before_tax.eq(line.total_before_tax),
                invoice_line_with_links::total_after_tax.eq(line.total_after_tax),
                invoice_line_with_links::foreign_currency_price_before_tax
                    .eq(line.foreign_currency_price_before_tax),
            ))
            .execute(self.connection.lock().connection())?;
        self.insert_upsert_changelog(updated, line)
    }

    /// A partial update changes the line like an upsert does, so it has to sync too
    /// (#2997): changelog rows are written here, not by database triggers. A line
    /// that's no longer there (trimmed in the same save) has nothing to sync.
    /// The changelog only reads the line's id and invoice, which a partial update
    /// doesn't change.
    fn insert_upsert_changelog(
        &self,
        updated: usize,
        line: &InvoiceLineRow,
    ) -> Result<(), RepositoryError> {
        if updated == 0 {
            return Ok(());
        }
        let changelog = InvoiceLineRow::generate_changelog(
            RowOrId::Row(line),
            self.connection,
            RowActionType::Upsert,
            SourceSiteId::CurrentSiteId,
        )?;
        ChangelogRepository::new(self.connection).insert(&changelog)?;
        Ok(())
    }

    pub fn update_note_by_invoice_and_item_id(
        &self,
        invoice: &str,
        item_link: &str,
        new_note: Option<String>,
    ) -> Result<(), RepositoryError> {
        diesel::update(invoice_line_with_links::table)
            .filter(invoice_line_with_links::invoice_id.eq(invoice))
            .filter(invoice_line_with_links::item_link_id.eq(item_link))
            .set(invoice_line_with_links::note.eq(new_note))
            .execute(self.connection.lock().connection())?;
        Ok(())
    }

    fn _delete(&self, invoice_line_id: &str) -> Result<(), RepositoryError> {
        diesel::delete(
            invoice_line_with_links::table.filter(invoice_line_with_links::id.eq(invoice_line_id)),
        )
        .execute(self.connection.lock().connection())?;
        Ok(())
    }

    pub fn delete(&self, invoice_line_id: &str) -> Result<(), RepositoryError> {
        let changelog = InvoiceLineRow::generate_changelog(
            RowOrId::Id(invoice_line_id),
            self.connection,
            RowActionType::Delete,
            SourceSiteId::CurrentSiteId,
        )?;
        ChangelogRepository::new(self.connection).insert(&changelog)?;
        self._delete(invoice_line_id)?;
        Ok(())
    }

    pub fn find_one_by_id(
        &self,
        invoice_line_id: &str,
    ) -> Result<Option<InvoiceLineRow>, RepositoryError> {
        let result = invoice_line
            .filter(id.eq(invoice_line_id))
            .first(self.connection.lock().connection())
            .optional()?;
        Ok(result)
    }

    pub fn find_many_by_id(&self, ids: &[String]) -> Result<Vec<InvoiceLineRow>, RepositoryError> {
        let result = invoice_line
            .filter(id.eq_any(ids))
            .load(self.connection.lock().connection())?;
        Ok(result)
    }

    pub fn find_one_by_legacy_goods_received_line_id(
        &self,
        goods_received_line_id: &str,
    ) -> Result<Option<InvoiceLineRow>, RepositoryError> {
        let result = invoice_line
            .filter(legacy_goods_received_line_id.eq(goods_received_line_id))
            .first(self.connection.lock().connection())
            .optional()?;
        Ok(result)
    }

    pub fn find_many_by_invoice_and_batch_id(
        &self,
        stock_line_id_param: &str,
        invoice_id_param: &str,
    ) -> Result<Vec<InvoiceLineRow>, RepositoryError> {
        Ok(invoice_line
            .filter(invoice_id.eq(invoice_id_param))
            .filter(stock_line_id.eq(stock_line_id_param))
            .load(self.connection.lock().connection())?)
    }

    pub fn find_many_by_invoice_id(
        &self,
        invoice_id_param: &str,
    ) -> Result<Vec<InvoiceLineRow>, RepositoryError> {
        let result = invoice_line
            .filter(invoice_id.eq(invoice_id_param))
            .get_results(self.connection.lock().connection())?;
        Ok(result)
    }

    pub fn check_exists_by_id(&self, record_id: &str) -> Result<bool, RepositoryError> {
        let exists: bool =
            diesel::select(diesel::dsl::exists(invoice_line.filter(id.eq(record_id))))
                .get_result(self.connection.lock().connection())?;
        Ok(exists)
    }
}

#[derive(Debug, Clone)]
pub struct InvoiceLineRowDelete(pub String);
impl Delete for InvoiceLineRowDelete {
    fn delete_sync(
        &self,
        con: &StorageConnection,
        sync_type: ChangelogSyncType,
    ) -> Result<(), RepositoryError> {
        let repo = InvoiceLineRowRepository::new(con);

        let changelog = match sync_type {
            ChangelogSyncType::SyncTypeV5V6 { source_site_id } => {
                InvoiceLineRow::generate_changelog(
                    RowOrId::Id(&self.0),
                    con,
                    RowActionType::Delete,
                    SourceSiteId::SourceSiteId(source_site_id),
                )?
            }
            ChangelogSyncType::SyncTypeV7 { changelog_row } => changelog_row,
        };

        repo._delete(&self.0)?;
        ChangelogRepository::new(con).insert(&changelog)?;
        Ok(())
    }
    // Test only
    fn assert_deleted(&self, con: &StorageConnection) {
        assert_eq!(
            InvoiceLineRowRepository::new(con).find_one_by_id(&self.0),
            Ok(None)
        )
    }
}

impl Upsert for InvoiceLineRow {
    fn upsert_sync(
        &self,
        con: &StorageConnection,
        sync_type: ChangelogSyncType,
    ) -> Result<(), RepositoryError> {
        InvoiceLineRowRepository::new(con)._upsert(self)?;

        let changelog = match sync_type {
            ChangelogSyncType::SyncTypeV5V6 { source_site_id } => {
                InvoiceLineRow::generate_changelog(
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
            InvoiceLineRowRepository::new(con).find_one_by_id(&self.id),
            Ok(Some(self.clone()))
        )
    }

    fn as_mut_any(&mut self) -> Option<&mut dyn Any> {
        Some(self)
    }
}
