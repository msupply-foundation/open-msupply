use super::tender_line_row::{TenderLineRow, tender_line};
use crate::{
    DBType, EqualFilter, RepositoryError, StorageConnection, diesel_macros::apply_equal_filter,
};
use diesel::{dsl::IntoBoxed, prelude::*};

pub type TenderLine = TenderLineRow;

#[derive(Clone, Default)]
pub struct TenderLineFilter {
    pub id: Option<EqualFilter<String>>,
    pub tender_id: Option<EqualFilter<String>>,
}

type BoxedTenderLineQuery = IntoBoxed<'static, tender_line::table, DBType>;

pub struct TenderLineRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> TenderLineRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        TenderLineRepository { connection }
    }

    pub fn count(&self, filter: Option<TenderLineFilter>) -> Result<i64, RepositoryError> {
        let query = Self::create_filtered_query(filter);
        Ok(query
            .count()
            .get_result(self.connection.lock().connection())?)
    }

    /// In tender, then line number, order.
    pub fn query_by_filter(
        &self,
        filter: TenderLineFilter,
    ) -> Result<Vec<TenderLine>, RepositoryError> {
        let result = Self::create_filtered_query(Some(filter))
            .order((tender_line::tender_id.asc(), tender_line::line_number.asc()))
            .load::<TenderLineRow>(self.connection.lock().connection())?;
        Ok(result)
    }

    pub fn create_filtered_query(filter: Option<TenderLineFilter>) -> BoxedTenderLineQuery {
        let mut query = tender_line::table.into_boxed();

        if let Some(TenderLineFilter { id, tender_id }) = filter {
            apply_equal_filter!(query, id, tender_line::id);
            apply_equal_filter!(query, tender_id, tender_line::tender_id);
        }

        query
    }
}

impl TenderLineFilter {
    pub fn new() -> TenderLineFilter {
        TenderLineFilter::default()
    }

    pub fn id(mut self, filter: EqualFilter<String>) -> Self {
        self.id = Some(filter);
        self
    }

    pub fn tender_id(mut self, filter: EqualFilter<String>) -> Self {
        self.tender_id = Some(filter);
        self
    }
}
