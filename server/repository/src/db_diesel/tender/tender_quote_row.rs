use super::{tender_line_row::tender_line, tender_supplier_row::tender_supplier};
use crate::{
    RepositoryError, StorageConnection, db_diesel::currency_row::currency,
    diesel_macros::diesel_string_enum,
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

diesel_string_enum! {
    #[derive(Clone, Copy, Eq, Hash, strum::EnumIter)]
    #[strum(serialize_all = "SCREAMING_SNAKE_CASE")]
    pub enum TenderDeliveryMethod {
        #[default]
        Sea,
        Air,
        Road,
    }
}

table! {
    tender_quote (id) {
        id -> Text,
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
        brand_name -> Nullable<Text>,
        country_of_origin -> Nullable<Text>,
        manufacturer_lead_time_weeks -> Integer,
        delivery_time_weeks -> Integer,
        delivery_method -> Nullable<Text>,
        lead_time_comment -> Nullable<Text>,
        supplier_comment -> Nullable<Text>,
        price_adjustment_percent -> Double,
        evaluator_comment -> Nullable<Text>,
        hsh_quote_line_id -> Nullable<Text>,
    }
}

joinable!(tender_quote -> currency (currency_id));
allow_tables_to_appear_in_same_query!(tender_quote, currency);

allow_tables_to_appear_in_same_query!(tender_quote, tender_supplier);
allow_tables_to_appear_in_same_query!(tender_quote, tender_line);

/// One product an invited supplier offers for one tender line.
#[derive(Clone, Queryable, Insertable, AsChangeset, Debug, PartialEq, Default)]
#[diesel(treat_none_as_null = true)]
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
    pub manufacturer: String,
    pub brand_name: Option<String>,
    pub country_of_origin: Option<String>,
    pub manufacturer_lead_time_weeks: i32,
    pub delivery_time_weeks: i32,
    /// Blank when the supplier gave none that reads as sea, air or road, as a quote from Health
    /// Supply Hub can be.
    pub delivery_method: Option<TenderDeliveryMethod>,
    pub lead_time_comment: Option<String>,
    pub supplier_comment: Option<String>,
    /// The evaluators' adjustment to the price, as a percentage; 0 unless changed.
    pub price_adjustment_percent: f64,
    pub evaluator_comment: Option<String>,
    /// HSH's id for the quote line the quote was downloaded from; blank for a quote loaded from
    /// a template. A quote with one can't be deleted or replaced.
    pub hsh_quote_line_id: Option<String>,
}

pub struct TenderQuoteRowRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> TenderQuoteRowRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        TenderQuoteRowRepository { connection }
    }

    pub fn upsert_one(&self, row: &TenderQuoteRow) -> Result<(), RepositoryError> {
        diesel::insert_into(tender_quote::table)
            .values(row)
            .on_conflict(tender_quote::id)
            .do_update()
            .set(row)
            .execute(self.connection.lock().connection())?;
        Ok(())
    }

    pub fn find_one_by_id(&self, id: &str) -> Result<Option<TenderQuoteRow>, RepositoryError> {
        let result = tender_quote::table
            .filter(tender_quote::id.eq(id))
            .first(self.connection.lock().connection())
            .optional()?;
        Ok(result)
    }

    pub fn find_many_by_tender_line_ids(
        &self,
        tender_line_ids: &[String],
    ) -> Result<Vec<TenderQuoteRow>, RepositoryError> {
        Ok(tender_quote::table
            .filter(tender_quote::tender_line_id.eq_any(tender_line_ids))
            .order(tender_quote::id.asc())
            .load(self.connection.lock().connection())?)
    }

    pub fn delete(&self, id: &str) -> Result<(), RepositoryError> {
        diesel::delete(tender_quote::table)
            .filter(tender_quote::id.eq(id))
            .execute(self.connection.lock().connection())?;
        Ok(())
    }
}
