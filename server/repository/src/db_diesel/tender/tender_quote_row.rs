use super::{
    TENDER_IDS_PER_STATEMENT, tender_line_row::tender_line, tender_row::tender,
    tender_supplier_row::tender_supplier,
};
use crate::{
    RepositoryError, StorageConnection,
    db_diesel::currency_row::currency,
    diesel_macros::{define_linked_tables, diesel_string_enum},
};
use diesel::prelude::*;

diesel_string_enum! {
    #[derive(Clone, Copy, Eq, Hash, strum::EnumIter)]
    #[strum(serialize_all = "SCREAMING_SNAKE_CASE")]
    pub enum TenderQuoteEvaluationOutcome {
        #[default]
        NotEvaluated,
        Acceptable,
        Disqualified,
    }
}

define_linked_tables! {
    view: tender_quote = "tender_quote_view",
    core: tender_quote_with_links = "tender_quote",
    struct: TenderQuoteRow,
    repo: TenderQuoteRowRepository,
    shared: {
        tender_supplier_id -> Text,
        tender_line_id -> Text,
        evaluation_outcome -> Text,
        is_preferred -> Bool,
        rank -> Nullable<Integer>,
        change_reason -> Nullable<Text>,
        supplier_reference -> Nullable<Text>,
        offered_number_of_packs -> Double,
        offered_pack_size -> Double,
        price_per_pack -> Double,
        currency_id -> Text,
        shelf_life -> Text,
        manufacturer -> Text,
        delivery_time -> Text,
        delivery_method -> Text,
        supplier_comment -> Nullable<Text>,
        price_adjustment_percent -> Double,
        evaluator_comment -> Nullable<Text>,
        hsh_quote_line_id -> Nullable<Text>,
    },
    links: {},
    optional_links: {
        manufacturer_link_id -> manufacturer_id,
    }
}

joinable!(tender_quote -> currency (currency_id));
allow_tables_to_appear_in_same_query!(tender_quote, currency);

allow_tables_to_appear_in_same_query!(tender_quote, tender_supplier);
allow_tables_to_appear_in_same_query!(tender_quote, tender_line);
allow_tables_to_appear_in_same_query!(tender_quote, tender);

/// One product an invited supplier offers for one tender line.
#[derive(Clone, Queryable, Debug, PartialEq, Default)]
#[diesel(table_name = tender_quote)]
pub struct TenderQuoteRow {
    pub id: String,
    pub tender_supplier_id: String,
    pub tender_line_id: String,
    pub evaluation_outcome: TenderQuoteEvaluationOutcome,
    /// A choice made among a line's acceptable quotes.
    pub is_preferred: bool,
    pub rank: Option<i32>,
    /// The reason given for the quote's latest change.
    pub change_reason: Option<String>,
    /// What the supplier offers, as loaded from their quote template.
    pub supplier_reference: Option<String>,
    pub offered_number_of_packs: f64,
    pub offered_pack_size: f64,
    pub price_per_pack: f64,
    pub currency_id: String,
    /// A period after manufacture or the expiry date of stock already made, as the supplier
    /// gives it.
    pub shelf_life: String,
    /// The manufacturer as the supplier wrote it. [`Self::manufacturer_id`] links it to the
    /// manufacturer name of that name, when there is one.
    pub manufacturer: String,
    /// How long the goods take to arrive, as the supplier gives it, such as "12 weeks".
    pub delivery_time: String,
    /// `SEA`, `AIR` or `ROAD`, or any other method as the supplier gave it.
    pub delivery_method: String,
    pub supplier_comment: Option<String>,
    /// The evaluators' adjustment to the price, as a percentage; 0 unless changed.
    pub price_adjustment_percent: f64,
    pub evaluator_comment: Option<String>,
    /// HSH's id for the quote line the quote was downloaded from; blank for a quote loaded from
    /// a template. A quote with one can't be deleted or replaced.
    pub hsh_quote_line_id: Option<String>,
    // Resolved from name_link - must be last to match view column order
    pub manufacturer_id: Option<String>,
}

pub struct TenderQuoteRowRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> TenderQuoteRowRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        TenderQuoteRowRepository { connection }
    }

    pub fn upsert_one(&self, row: &TenderQuoteRow) -> Result<(), RepositoryError> {
        self._upsert(row)
    }

    /// The store's quote with this id, by its tender's store. `None` when there's no such
    /// row or it's another store's: a request can't tell those apart.
    pub fn find_one_by_id(
        &self,
        store_id: &str,
        id: &str,
    ) -> Result<Option<TenderQuoteRow>, RepositoryError> {
        let result = tender_quote::table
            .filter(tender_quote::id.eq(id))
            .filter(
                tender_quote::tender_line_id.eq_any(
                    tender_line::table
                        .filter(
                            tender_line::tender_id.eq_any(
                                tender::table
                                    .filter(tender::store_id.eq(store_id))
                                    .select(tender::id),
                            ),
                        )
                        .select(tender_line::id),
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
    ) -> Result<Option<TenderQuoteRow>, RepositoryError> {
        let result = tender_quote::table
            .filter(tender_quote::id.eq(id))
            .first(self.connection.lock().connection())
            .optional()?;
        Ok(result)
    }

    /// The quotes on these lines, in id order. A whole tender's line ids are read a batch at a
    /// time (`TENDER_IDS_PER_STATEMENT`).
    pub fn find_many_by_tender_line_ids(
        &self,
        tender_line_ids: &[String],
    ) -> Result<Vec<TenderQuoteRow>, RepositoryError> {
        let mut rows = Vec::new();
        for chunk in tender_line_ids.chunks(TENDER_IDS_PER_STATEMENT) {
            rows.extend(
                tender_quote::table
                    .filter(tender_quote::tender_line_id.eq_any(chunk))
                    .load::<TenderQuoteRow>(self.connection.lock().connection())?,
            );
        }
        rows.sort_by(|a, b| a.id.cmp(&b.id));
        Ok(rows)
    }

    pub fn delete(&self, id: &str) -> Result<(), RepositoryError> {
        diesel::delete(tender_quote_with_links::table)
            .filter(tender_quote_with_links::id.eq(id))
            .execute(self.connection.lock().connection())?;
        Ok(())
    }
}
