use crate::{
    ChangelogRepository, ChangelogSyncType, Delete, RepositoryError, RowActionType, SourceSiteId,
    StorageConnection, Upsert,
    db_diesel::{
        changelog::changelog::RowOrId, currency_row::currency, custom_fields_json::JsonValue,
        item_link_row::item_link, item_row::item, name_row::name, store_row::store,
    },
    diesel_macros::define_linked_tables,
};
use chrono::{NaiveDate, NaiveDateTime};
use diesel::prelude::*;
use diesel_derive_enum::DbEnum;
use serde::{Deserialize, Serialize};

table! {
    purchase_order_stats (purchase_order_id) {
        purchase_order_id -> Text,
        order_total_before_discount -> Double,
        order_total_after_discount -> Double,
        supplier_discountable_total -> Double,
    }
}

#[derive(Clone, Insertable, Queryable, Debug, PartialEq, Default)]
#[diesel(table_name = purchase_order_stats)]
pub struct PurchaseOrderStatsRow {
    pub purchase_order_id: String,
    pub order_total_before_discount: f64,
    pub order_total_after_discount: f64,
    /// The stock lines' total — service lines take no supplier discount
    pub supplier_discountable_total: f64,
}

define_linked_tables! {
    view: purchase_order = "purchase_order_view",
    core: purchase_order_with_links = "purchase_order",
    struct: PurchaseOrderRow,
    repo: PurchaseOrderRowRepository,
    shared: {
        store_id -> Text,
        created_by -> Nullable<Text>,
        purchase_order_number -> BigInt,
        status -> crate::db_diesel::purchase_order_row::PurchaseOrderStatusMapping,
        created_datetime -> Timestamp,
        confirmed_datetime -> Nullable<Timestamp>,
        target_months -> Nullable<Double>,
        comment -> Nullable<Text>,
        reference -> Nullable<Text>,
        currency_id -> Nullable<Text>,
        foreign_exchange_rate -> Double,
        shipping_method -> Nullable<Text>,
        sent_datetime -> Nullable<Timestamp>,
        contract_signed_date -> Nullable<Date>,
        advance_paid_date -> Nullable<Date>,
        received_at_port_date -> Nullable<Date>,
        requested_delivery_date -> Nullable<Date>,
        supplier_agent -> Nullable<Text>,
        authorising_officer_1 -> Nullable<Text>,
        authorising_officer_2 -> Nullable<Text>,
        additional_instructions -> Nullable<Text>,
        heading_message -> Nullable<Text>,
        freight_conditions -> Nullable<Text>,
        supplier_discount_percentage -> Nullable<Double>,
        request_approval_datetime -> Nullable<Timestamp>,
        finalised_datetime -> Nullable<Timestamp>,
        custom_fields -> Nullable<crate::db_diesel::custom_fields_json::CustomFieldsJson>,
        cancelled_datetime -> Nullable<Timestamp>,
    },
    links: {
        supplier_name_link_id -> supplier_name_id,
    },
    optional_links: {
        donor_link_id -> donor_id,
    }
}

joinable!(purchase_order -> purchase_order_stats (id));
joinable!(purchase_order -> name (supplier_name_id));
joinable!(purchase_order -> currency (currency_id));

allow_tables_to_appear_in_same_query!(purchase_order_stats, purchase_order);
allow_tables_to_appear_in_same_query!(purchase_order, item_link);
allow_tables_to_appear_in_same_query!(purchase_order, item);
allow_tables_to_appear_in_same_query!(purchase_order, name);
allow_tables_to_appear_in_same_query!(purchase_order, currency);
allow_tables_to_appear_in_same_query!(purchase_order, store);
allow_tables_to_appear_in_same_query!(purchase_order_stats, name);
allow_tables_to_appear_in_same_query!(purchase_order_stats, currency);

#[derive(Clone, Queryable, Debug, Serialize, Deserialize, Default, PartialEq)]
#[diesel(table_name = purchase_order)]
pub struct PurchaseOrderRow {
    pub id: String,
    pub store_id: String,
    pub created_by: Option<String>,
    pub purchase_order_number: i64,
    pub status: PurchaseOrderStatus,
    pub created_datetime: NaiveDateTime,
    pub confirmed_datetime: Option<NaiveDateTime>,
    pub target_months: Option<f64>,
    pub comment: Option<String>,
    pub reference: Option<String>,
    pub currency_id: Option<String>,
    pub foreign_exchange_rate: f64,
    pub shipping_method: Option<String>,
    pub sent_datetime: Option<NaiveDateTime>,
    pub contract_signed_date: Option<NaiveDate>,
    pub advance_paid_date: Option<NaiveDate>,
    pub received_at_port_date: Option<NaiveDate>,
    pub requested_delivery_date: Option<NaiveDate>,
    pub supplier_agent: Option<String>,
    pub authorising_officer_1: Option<String>,
    pub authorising_officer_2: Option<String>,
    pub additional_instructions: Option<String>,
    pub heading_message: Option<String>,
    pub freight_conditions: Option<String>,
    pub supplier_discount_percentage: Option<f64>,
    pub request_approval_datetime: Option<NaiveDateTime>,
    pub finalised_datetime: Option<NaiveDateTime>,
    pub custom_fields: Option<JsonValue>,
    pub cancelled_datetime: Option<NaiveDateTime>,
    // Resolved from name_link - must be last to match view column order
    pub supplier_name_id: String,
    pub donor_id: Option<String>,
}

impl PurchaseOrderRow {
    /// The share of a value that remains once the supplier discount is taken off.
    pub fn supplier_discount_factor(&self) -> f64 {
        1.0 - self.supplier_discount_percentage.unwrap_or(0.0) / 100.0
    }
}

#[derive(DbEnum, Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default, Ord, PartialOrd)]
#[cfg_attr(test, derive(strum::EnumIter))]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
#[DbValueStyle = "SCREAMING_SNAKE_CASE"]
pub enum PurchaseOrderStatus {
    #[default]
    New,
    RequestApproval,
    Confirmed,
    Sent,
    Finalised,
    Cancelled,
}
pub struct PurchaseOrderRowRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> PurchaseOrderRowRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        PurchaseOrderRowRepository { connection }
    }

    pub fn upsert_one(&self, purchase_order_row: &PurchaseOrderRow) -> Result<(), RepositoryError> {
        self._upsert(purchase_order_row)?;
        let changelog = PurchaseOrderRow::generate_changelog(
            RowOrId::Row(purchase_order_row),
            self.connection,
            RowActionType::Upsert,
            SourceSiteId::CurrentSiteId,
        )?;
        ChangelogRepository::new(self.connection).insert(&changelog)
    }

    pub fn find_all(&self) -> Result<Vec<PurchaseOrderRow>, RepositoryError> {
        let result = purchase_order::table.load(self.connection.lock().connection())?;
        Ok(result)
    }

    /// The store's row with this id. `None` when there's no such row or it's another store's:
    /// a request can't tell those apart.
    pub fn find_one_by_id(
        &self,
        store_id: &str,
        id: &str,
    ) -> Result<Option<PurchaseOrderRow>, RepositoryError> {
        let result = purchase_order::table
            .filter(purchase_order::id.eq(id))
            .filter(purchase_order::store_id.eq(store_id))
            .first(self.connection.lock().connection())
            .optional()?;
        Ok(result)
    }

    /// Reads any store's row. Request code reads within its store with `find_one_by_id`;
    /// call this directly only from sync, transfer processors, loaders, migrations, or with
    /// a comment saying why.
    pub fn find_one_by_id_any_store(
        &self,
        purchase_order_id: &str,
    ) -> Result<Option<PurchaseOrderRow>, RepositoryError> {
        let result = purchase_order::table
            .filter(purchase_order::id.eq(purchase_order_id))
            .first(self.connection.lock().connection())
            .optional()?;
        Ok(result)
    }

    pub fn check_exists_by_id(&self, purchase_order_id: &str) -> Result<bool, RepositoryError> {
        let exists: bool = diesel::select(diesel::dsl::exists(
            purchase_order::table.filter(purchase_order::id.eq(purchase_order_id)),
        ))
        .get_result(self.connection.lock().connection())?;
        Ok(exists)
    }

    pub fn delete(&self, purchase_order_id: &str) -> Result<(), RepositoryError> {
        let changelog = PurchaseOrderRow::generate_changelog(
            RowOrId::Id(purchase_order_id),
            self.connection,
            RowActionType::Delete,
            SourceSiteId::CurrentSiteId,
        )?;
        ChangelogRepository::new(self.connection).insert(&changelog)?;

        diesel::delete(purchase_order_with_links::table)
            .filter(purchase_order_with_links::id.eq(purchase_order_id))
            .execute(self.connection.lock().connection())?;
        Ok(())
    }

    pub fn find_max_purchase_order_number(
        &self,
        store_id: &str,
    ) -> Result<Option<i64>, RepositoryError> {
        let result = purchase_order::table
            .filter(purchase_order::store_id.eq(store_id))
            .select(diesel::dsl::max(purchase_order::purchase_order_number))
            .first(self.connection.lock().connection())?;
        Ok(result)
    }

    /// Reads any store's row. Request code reads within its store with `find_one_by_id`;
    /// call this directly only from sync, transfer processors, loaders, migrations, or with
    /// a comment saying why.
    pub fn find_many_by_id_any_store(
        &self,
        ids: &[String],
    ) -> Result<Vec<PurchaseOrderRow>, RepositoryError> {
        Ok(purchase_order::table
            .filter(purchase_order::id.eq_any(ids))
            .load(self.connection.lock().connection())?)
    }
}

impl Upsert for PurchaseOrderRow {
    fn upsert_sync(
        &self,
        con: &StorageConnection,
        sync_type: ChangelogSyncType,
    ) -> Result<(), RepositoryError> {
        PurchaseOrderRowRepository::new(con)._upsert(self)?;

        let changelog = match sync_type {
            ChangelogSyncType::SyncTypeV5V6 { source_site_id } => {
                PurchaseOrderRow::generate_changelog(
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
            PurchaseOrderRowRepository::new(con).find_one_by_id_any_store(&self.id),
            Ok(Some(self.clone()))
        )
    }

    fn as_mut_any(&mut self) -> Option<&mut dyn std::any::Any> {
        Some(self)
    }
}

#[derive(Debug, Clone)]
pub struct PurchaseOrderDelete(pub String);
impl Delete for PurchaseOrderDelete {
    fn delete_sync(
        &self,
        con: &StorageConnection,
        sync_type: ChangelogSyncType,
    ) -> Result<(), RepositoryError> {
        let changelog = match sync_type {
            ChangelogSyncType::SyncTypeV5V6 { source_site_id } => {
                PurchaseOrderRow::generate_changelog(
                    RowOrId::Id(&self.0),
                    con,
                    RowActionType::Delete,
                    SourceSiteId::SourceSiteId(source_site_id),
                )?
            }
            ChangelogSyncType::SyncTypeV7 { changelog_row } => changelog_row,
        };

        diesel::delete(purchase_order_with_links::table)
            .filter(purchase_order_with_links::id.eq(&self.0))
            .execute(con.lock().connection())?;
        ChangelogRepository::new(con).insert(&changelog)?;
        Ok(())
    }
    // Test only
    fn assert_deleted(&self, con: &StorageConnection) {
        assert_eq!(
            PurchaseOrderRowRepository::new(con).find_one_by_id_any_store(&self.0),
            Ok(None)
        )
    }
}

#[cfg(test)]
mod test {
    use crate::mock::{MockDataInserts, mock_name_c, mock_store_a};
    use crate::{
        PurchaseOrderRow, PurchaseOrderRowRepository, PurchaseOrderStatus, test_db::setup_all,
    };
    use strum::IntoEnumIterator;
    use util::uuid::uuid;

    #[actix_rt::test]
    async fn purchase_order_status() {
        let (_, connection, _, _) =
            setup_all("purchase_order_status", MockDataInserts::all()).await;

        let repo = PurchaseOrderRowRepository::new(&connection);
        // Try upsert all variants of PurchaseOrderStatus, confirm that diesel enums match postgres
        let mut po_number = 1;
        for status in PurchaseOrderStatus::iter() {
            let id = uuid();
            let row = PurchaseOrderRow {
                id: id.clone(),
                supplier_name_id: mock_name_c().id,
                status,
                store_id: mock_store_a().id.clone(),
                created_datetime: chrono::Utc::now().naive_utc(),
                purchase_order_number: po_number,

                ..Default::default()
            };
            po_number += 1;

            repo.upsert_one(&row).unwrap();

            let result = repo.find_one_by_id_any_store(&id).unwrap().unwrap();
            assert_eq!(result.status, row.status);
        }
    }
}
