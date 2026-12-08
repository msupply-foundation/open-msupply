use super::tender_row::tender;
use crate::{RepositoryError, StorageConnection, db_diesel::currency_row::currency};
use chrono::NaiveDate;
use diesel::prelude::*;

table! {
    tender_exchange_rate (id) {
        id -> Text,
        tender_id -> Text,
        currency_id -> Text,
        rate -> Double,
        rate_date -> Date,
    }
}

joinable!(tender_exchange_rate -> tender (tender_id));
joinable!(tender_exchange_rate -> currency (currency_id));
allow_tables_to_appear_in_same_query!(tender_exchange_rate, tender);
allow_tables_to_appear_in_same_query!(tender_exchange_rate, currency);

/// The rate a tender converts one currency at; one row per tender and currency.
#[derive(Clone, Queryable, Insertable, AsChangeset, Debug, PartialEq, Default)]
#[diesel(treat_none_as_null = true)]
#[diesel(table_name = tender_exchange_rate)]
pub struct TenderExchangeRateRow {
    pub id: String,
    pub tender_id: String,
    pub currency_id: String,
    pub rate: f64,
    pub rate_date: NaiveDate,
}

pub struct TenderExchangeRateRowRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> TenderExchangeRateRowRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        TenderExchangeRateRowRepository { connection }
    }

    pub fn upsert_one(&self, row: &TenderExchangeRateRow) -> Result<(), RepositoryError> {
        diesel::insert_into(tender_exchange_rate::table)
            .values(row)
            .on_conflict(tender_exchange_rate::id)
            .do_update()
            .set(row)
            .execute(self.connection.lock().connection())?;
        Ok(())
    }

    /// The store's exchange rate with this id, by its tender's store. `None` when there's no such
    /// row or it's another store's: a request can't tell those apart.
    pub fn find_one_by_id(
        &self,
        store_id: &str,
        id: &str,
    ) -> Result<Option<TenderExchangeRateRow>, RepositoryError> {
        let result = tender_exchange_rate::table
            .filter(tender_exchange_rate::id.eq(id))
            .filter(
                tender_exchange_rate::tender_id.eq_any(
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
    ) -> Result<Option<TenderExchangeRateRow>, RepositoryError> {
        let result = tender_exchange_rate::table
            .filter(tender_exchange_rate::id.eq(id))
            .first(self.connection.lock().connection())
            .optional()?;
        Ok(result)
    }

    pub fn find_many_by_tender_id(
        &self,
        tender_id: &str,
    ) -> Result<Vec<TenderExchangeRateRow>, RepositoryError> {
        Ok(tender_exchange_rate::table
            .filter(tender_exchange_rate::tender_id.eq(tender_id))
            .order(tender_exchange_rate::id.asc())
            .load(self.connection.lock().connection())?)
    }

    pub fn delete(&self, id: &str) -> Result<(), RepositoryError> {
        diesel::delete(tender_exchange_rate::table)
            .filter(tender_exchange_rate::id.eq(id))
            .execute(self.connection.lock().connection())?;
        Ok(())
    }
}
