use super::tender_exchange_rate_row::{TenderExchangeRateRow, tender_exchange_rate};
use crate::{
    DBType, EqualFilter, RepositoryError, StorageConnection, diesel_macros::apply_equal_filter,
};
use diesel::{dsl::IntoBoxed, prelude::*};

pub type TenderExchangeRate = TenderExchangeRateRow;

#[derive(Clone, Default)]
pub struct TenderExchangeRateFilter {
    pub id: Option<EqualFilter<String>>,
    pub tender_id: Option<EqualFilter<String>>,
    pub currency_id: Option<EqualFilter<String>>,
}

type BoxedTenderExchangeRateQuery = IntoBoxed<'static, tender_exchange_rate::table, DBType>;

pub struct TenderExchangeRateRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> TenderExchangeRateRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        TenderExchangeRateRepository { connection }
    }

    pub fn count(&self, filter: Option<TenderExchangeRateFilter>) -> Result<i64, RepositoryError> {
        let query = Self::create_filtered_query(filter);
        Ok(query
            .count()
            .get_result(self.connection.lock().connection())?)
    }

    /// In tender, then currency, order.
    pub fn query_by_filter(
        &self,
        filter: TenderExchangeRateFilter,
    ) -> Result<Vec<TenderExchangeRate>, RepositoryError> {
        let result = Self::create_filtered_query(Some(filter))
            .order((
                tender_exchange_rate::tender_id.asc(),
                tender_exchange_rate::currency_id.asc(),
            ))
            .load::<TenderExchangeRateRow>(self.connection.lock().connection())?;
        Ok(result)
    }

    pub fn query_one(
        &self,
        filter: TenderExchangeRateFilter,
    ) -> Result<Option<TenderExchangeRate>, RepositoryError> {
        Ok(self.query_by_filter(filter)?.pop())
    }

    pub fn create_filtered_query(
        filter: Option<TenderExchangeRateFilter>,
    ) -> BoxedTenderExchangeRateQuery {
        let mut query = tender_exchange_rate::table.into_boxed();

        if let Some(TenderExchangeRateFilter {
            id,
            tender_id,
            currency_id,
        }) = filter
        {
            apply_equal_filter!(query, id, tender_exchange_rate::id);
            apply_equal_filter!(query, tender_id, tender_exchange_rate::tender_id);
            apply_equal_filter!(query, currency_id, tender_exchange_rate::currency_id);
        }

        query
    }
}

impl TenderExchangeRateFilter {
    pub fn new() -> TenderExchangeRateFilter {
        TenderExchangeRateFilter::default()
    }

    pub fn id(mut self, filter: EqualFilter<String>) -> Self {
        self.id = Some(filter);
        self
    }

    pub fn tender_id(mut self, filter: EqualFilter<String>) -> Self {
        self.tender_id = Some(filter);
        self
    }

    pub fn currency_id(mut self, filter: EqualFilter<String>) -> Self {
        self.currency_id = Some(filter);
        self
    }
}
