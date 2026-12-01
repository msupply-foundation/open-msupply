use super::tender_line_row::{TenderLineRow, tender_line};
use crate::{
    DBType, EqualFilter, Pagination, RepositoryError, Sort, StorageConnection, StringFilter,
    db_diesel::item_row::item,
    diesel_macros::{apply_equal_filter, apply_sort, apply_string_filter, apply_string_or_filter},
};
use diesel::{dsl::IntoBoxed, prelude::*};

pub type TenderLine = TenderLineRow;

#[derive(Clone, Default)]
pub struct TenderLineFilter {
    pub id: Option<EqualFilter<String>>,
    pub tender_id: Option<EqualFilter<String>>,
    pub item_id: Option<EqualFilter<String>>,
    /// Matches the item's code OR its name (`like` is case-insensitive).
    pub item_code_or_name: Option<StringFilter>,
    /// `true` matches lines with no total quantity, `false` lines with one.
    pub total_quantity_is_null: Option<bool>,
}

#[derive(PartialEq, Debug)]
pub enum TenderLineSortField {
    LineNumber,
}

pub type TenderLineSort = Sort<TenderLineSortField>;

#[diesel::dsl::auto_type]
fn joined() -> _ {
    tender_line::table.inner_join(item::table)
}

type Query = diesel::dsl::Select<joined, <tender_line::table as diesel::Table>::AllColumns>;

fn query() -> Query {
    joined().select(tender_line::all_columns)
}

type BoxedTenderLineQuery = IntoBoxed<'static, Query, DBType>;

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
        self.query(Pagination::all(), Some(filter), None)
    }

    pub fn query_one(
        &self,
        filter: TenderLineFilter,
    ) -> Result<Option<TenderLine>, RepositoryError> {
        Ok(self.query_by_filter(filter)?.pop())
    }

    /// Without a sort, in tender, then line number, order.
    pub fn query(
        &self,
        pagination: Pagination,
        filter: Option<TenderLineFilter>,
        sort: Option<TenderLineSort>,
    ) -> Result<Vec<TenderLine>, RepositoryError> {
        let mut query = Self::create_filtered_query(filter);

        match sort {
            Some(sort) => match sort.key {
                TenderLineSortField::LineNumber => {
                    apply_sort!(query, sort, tender_line::line_number)
                }
            },
            None => {
                query = query.order((tender_line::tender_id.asc(), tender_line::line_number.asc()))
            }
        }

        let result = query
            .then_order_by(tender_line::id.asc())
            .offset(pagination.offset as i64)
            .limit(pagination.limit as i64)
            .load::<TenderLineRow>(self.connection.lock().connection())?;
        Ok(result)
    }

    pub fn create_filtered_query(filter: Option<TenderLineFilter>) -> BoxedTenderLineQuery {
        let mut query = query().into_boxed();

        if let Some(TenderLineFilter {
            id,
            tender_id,
            item_id,
            item_code_or_name,
            total_quantity_is_null,
        }) = filter
        {
            // OR filters must come before AND filters
            if item_code_or_name.is_some() {
                apply_string_filter!(query, item_code_or_name.clone(), item::code);
                apply_string_or_filter!(query, item_code_or_name.clone(), item::name);
                // The name the list shows once the tender is confirmed.
                apply_string_or_filter!(query, item_code_or_name, tender_line::item_name);
            }

            apply_equal_filter!(query, id, tender_line::id);
            apply_equal_filter!(query, tender_id, tender_line::tender_id);
            apply_equal_filter!(query, item_id, tender_line::item_id);

            match total_quantity_is_null {
                Some(true) => query = query.filter(tender_line::total_quantity.is_null()),
                Some(false) => query = query.filter(tender_line::total_quantity.is_not_null()),
                None => {}
            }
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

    pub fn item_id(mut self, filter: EqualFilter<String>) -> Self {
        self.item_id = Some(filter);
        self
    }

    pub fn item_code_or_name(mut self, filter: StringFilter) -> Self {
        self.item_code_or_name = Some(filter);
        self
    }

    pub fn total_quantity_is_null(mut self, value: bool) -> Self {
        self.total_quantity_is_null = Some(value);
        self
    }
}
