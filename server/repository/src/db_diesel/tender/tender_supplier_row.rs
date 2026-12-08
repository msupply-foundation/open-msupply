use super::tender_row::tender;
use crate::{
    RepositoryError, StorageConnection,
    db_diesel::name_row::name,
    diesel_macros::{define_linked_tables, diesel_string_enum},
};
use chrono::{NaiveDate, NaiveDateTime};
use diesel::prelude::*;

diesel_string_enum! {
    #[derive(Clone, Copy, Eq, Hash, strum::EnumIter)]
    #[strum(serialize_all = "SCREAMING_SNAKE_CASE")]
    pub enum TenderSupplierAddedBy {
        #[default]
        User,
        Hsh,
    }
}

define_linked_tables! {
    view: tender_supplier = "tender_supplier_view",
    core: tender_supplier_with_links = "tender_supplier",
    struct: TenderSupplierRow,
    repo: TenderSupplierRowRepository,
    shared: {
        tender_id -> Text,
        added_by -> Text,
        date_sent -> Nullable<Date>,
        date_responded -> Nullable<Date>,
        supplier_reference -> Nullable<Text>,
        valid_until_date -> Nullable<Date>,
        supplier_comment -> Nullable<Text>,
        notes -> Nullable<Text>,
        quotes_file_name -> Nullable<Text>,
        quotes_loaded_datetime -> Nullable<Timestamp>,
    },
    links: {
        supplier_name_link_id -> supplier_name_id,
    },
    optional_links: {}
}

joinable!(tender_supplier -> tender (tender_id));
joinable!(tender_supplier -> name (supplier_name_id));
allow_tables_to_appear_in_same_query!(tender_supplier, tender);
allow_tables_to_appear_in_same_query!(tender_supplier, name);

/// A supplier taking part in a tender, invited at most once.
#[derive(Clone, Queryable, Debug, PartialEq, Default)]
#[diesel(table_name = tender_supplier)]
pub struct TenderSupplierRow {
    pub id: String,
    pub tender_id: String,
    pub added_by: TenderSupplierAddedBy,
    pub date_sent: Option<NaiveDate>,
    pub date_responded: Option<NaiveDate>,
    pub supplier_reference: Option<String>,
    pub valid_until_date: Option<NaiveDate>,
    pub supplier_comment: Option<String>,
    pub notes: Option<String>,
    /// The file the supplier's quotes were last loaded from, and when.
    pub quotes_file_name: Option<String>,
    pub quotes_loaded_datetime: Option<NaiveDateTime>,
    // Resolved from name_link - must be last to match view column order
    pub supplier_name_id: String,
}

pub struct TenderSupplierRowRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> TenderSupplierRowRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        TenderSupplierRowRepository { connection }
    }

    pub fn upsert_one(&self, row: &TenderSupplierRow) -> Result<(), RepositoryError> {
        self._upsert(row)
    }

    /// The store's invited supplier with this id, by its tender's store. `None` when there's no such
    /// row or it's another store's: a request can't tell those apart.
    pub fn find_one_by_id(
        &self,
        store_id: &str,
        id: &str,
    ) -> Result<Option<TenderSupplierRow>, RepositoryError> {
        let result = tender_supplier::table
            .filter(tender_supplier::id.eq(id))
            .filter(
                tender_supplier::tender_id.eq_any(
                    tender::table
                        .filter(tender::store_id.eq(store_id))
                        .select(tender::id),
                ),
            )
            .first(self.connection.lock().connection())
            .optional()?;
        Ok(result)
    }

    /// Reads any store's row. Request code reads within its store with `find_one_by_id`;
    /// call this directly only from sync, transfer processors, loaders, migrations, or with
    /// a comment saying why.
    pub fn find_one_by_id_any_store(
        &self,
        id: &str,
    ) -> Result<Option<TenderSupplierRow>, RepositoryError> {
        let result = tender_supplier::table
            .filter(tender_supplier::id.eq(id))
            .first(self.connection.lock().connection())
            .optional()?;
        Ok(result)
    }

    pub fn find_many_by_tender_id(
        &self,
        tender_id: &str,
    ) -> Result<Vec<TenderSupplierRow>, RepositoryError> {
        Ok(tender_supplier::table
            .filter(tender_supplier::tender_id.eq(tender_id))
            .order(tender_supplier::id.asc())
            .load(self.connection.lock().connection())?)
    }

    pub fn delete(&self, id: &str) -> Result<(), RepositoryError> {
        diesel::delete(tender_supplier_with_links::table)
            .filter(tender_supplier_with_links::id.eq(id))
            .execute(self.connection.lock().connection())?;
        Ok(())
    }
}
