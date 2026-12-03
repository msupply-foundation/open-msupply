use super::tender_row::tender;
use crate::{
    RepositoryError, StorageConnection, db_diesel::item_row::item,
    diesel_macros::define_linked_tables,
};
use diesel::prelude::*;

define_linked_tables! {
    view: tender_line = "tender_line_view",
    core: tender_line_with_links = "tender_line",
    struct: TenderLineRow,
    repo: TenderLineRowRepository,
    shared: {
        tender_id -> Text,
        line_number -> BigInt,
        item_name -> Nullable<Text>,
        unit_name -> Nullable<Text>,
        product_specifications -> Nullable<Text>,
        pack_size -> Nullable<Double>,
        number_of_packs -> Nullable<Integer>,
        total_quantity -> Nullable<Double>,
        supply_conditions -> Nullable<Text>,
        internal_comment -> Nullable<Text>,
        estimated_price_per_unit -> Nullable<Double>,
        evaluation_note -> Nullable<Text>,
        is_ranked_by_hand -> Bool,
    },
    links: {
        item_link_id -> item_id,
    },
    optional_links: {}
}

joinable!(tender_line -> tender (tender_id));
joinable!(tender_line -> item (item_id));
allow_tables_to_appear_in_same_query!(tender_line, tender);
allow_tables_to_appear_in_same_query!(tender_line, item);

#[derive(Clone, Queryable, Debug, PartialEq, Default)]
#[diesel(table_name = tender_line)]
pub struct TenderLineRow {
    pub id: String,
    pub tender_id: String,
    /// Unique within the tender; suppliers' quote templates refer to lines by number.
    pub line_number: i64,
    /// The item's name, unit and product specifications are copied onto the line when the
    /// tender is confirmed, and are blank until then.
    pub item_name: Option<String>,
    pub unit_name: Option<String>,
    pub product_specifications: Option<String>,
    /// The quantity asked for: blank until entered, as packs of a size or as a total.
    pub pack_size: Option<f64>,
    pub number_of_packs: Option<i32>,
    pub total_quantity: Option<f64>,
    pub supply_conditions: Option<String>,
    pub internal_comment: Option<String>,
    pub estimated_price_per_unit: Option<f64>,
    /// The evaluators' note on the line.
    pub evaluation_note: Option<String>,
    /// Whether the line's acceptable quotes are ranked by hand rather than by cost.
    pub is_ranked_by_hand: bool,
    // Resolved from item_link - must be last to match view column order
    pub item_id: String,
}

/// How many ids one statement names, so a long list stays within the database's limit on a
/// statement's parameters.
const ID_CHUNK_SIZE: usize = 500;

pub struct TenderLineRowRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> TenderLineRowRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        TenderLineRowRepository { connection }
    }

    pub fn upsert_one(&self, row: &TenderLineRow) -> Result<(), RepositoryError> {
        self._upsert(row)
    }

    /// The store's tender line with this id, by its tender's store. `None` when there's no such
    /// row or it's another store's: a request can't tell those apart.
    pub fn find_one_by_id(
        &self,
        store_id: &str,
        id: &str,
    ) -> Result<Option<TenderLineRow>, RepositoryError> {
        let result = tender_line::table
            .filter(tender_line::id.eq(id))
            .filter(
                tender_line::tender_id.eq_any(
                    tender::table
                        .filter(tender::store_id.eq(store_id))
                        .select(tender::id),
                ),
            )
            .first(self.connection.lock().connection())
            .optional()?;
        Ok(result)
    }

    /// The store's tender lines with these ids, as `find_one_by_id` finds each. An id with no
    /// row in the store has none in the result.
    pub fn find_many_by_id(
        &self,
        store_id: &str,
        ids: &[String],
    ) -> Result<Vec<TenderLineRow>, RepositoryError> {
        let mut rows = Vec::with_capacity(ids.len());
        for chunk in ids.chunks(ID_CHUNK_SIZE) {
            rows.extend(
                tender_line::table
                    .filter(tender_line::id.eq_any(chunk))
                    .filter(
                        tender_line::tender_id.eq_any(
                            tender::table
                                .filter(tender::store_id.eq(store_id))
                                .select(tender::id),
                        ),
                    )
                    .load::<TenderLineRow>(self.connection.lock().connection())?,
            );
        }
        Ok(rows)
    }

    /// Reads any store's row. Request code reads within its store with `find_one_by_id`;
    /// call this directly only from sync, transfer processors, loaders, migrations, or with
    /// a comment saying why.
    pub fn find_one_by_id_any_store(
        &self,
        id: &str,
    ) -> Result<Option<TenderLineRow>, RepositoryError> {
        let result = tender_line::table
            .filter(tender_line::id.eq(id))
            .first(self.connection.lock().connection())
            .optional()?;
        Ok(result)
    }

    pub fn find_max_line_number(&self, tender_id: &str) -> Result<Option<i64>, RepositoryError> {
        let result = tender_line::table
            .filter(tender_line::tender_id.eq(tender_id))
            .select(diesel::dsl::max(tender_line::line_number))
            .first(self.connection.lock().connection())?;
        Ok(result)
    }

    pub fn delete(&self, id: &str) -> Result<(), RepositoryError> {
        diesel::delete(tender_line_with_links::table)
            .filter(tender_line_with_links::id.eq(id))
            .execute(self.connection.lock().connection())?;
        Ok(())
    }

    pub fn delete_many(&self, ids: &[String]) -> Result<(), RepositoryError> {
        for chunk in ids.chunks(ID_CHUNK_SIZE) {
            diesel::delete(tender_line_with_links::table)
                .filter(tender_line_with_links::id.eq_any(chunk))
                .execute(self.connection.lock().connection())?;
        }
        Ok(())
    }

    /// Writes only the line's number, leaving the rest of the row as it is.
    pub fn update_line_number(&self, id: &str, line_number: i64) -> Result<(), RepositoryError> {
        diesel::update(tender_line_with_links::table)
            .filter(tender_line_with_links::id.eq(id))
            .set(tender_line_with_links::line_number.eq(line_number))
            .execute(self.connection.lock().connection())?;
        Ok(())
    }
}
