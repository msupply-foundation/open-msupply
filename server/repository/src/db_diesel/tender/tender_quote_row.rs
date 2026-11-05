use super::{tender_line_row::tender_line, tender_supplier_row::tender_supplier};
use crate::{RepositoryError, StorageConnection, diesel_macros::diesel_string_enum};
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

table! {
    tender_quote (id) {
        id -> Text,
        tender_supplier_id -> Text,
        tender_line_id -> Text,
        evaluation_outcome -> Text,
        is_preferred -> Bool,
        rank -> Nullable<Integer>,
        change_reason -> Nullable<Text>,
    }
}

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
