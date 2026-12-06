use super::{
    tender_line_row::tender_line,
    tender_quote_row::{TenderQuoteEvaluationOutcome, TenderQuoteRow, tender_quote},
    tender_supplier_row::tender_supplier,
};
use crate::{
    DBType, EqualFilter, Pagination, RepositoryError, Sort, StorageConnection,
    db_diesel::name_row::name,
    diesel_extensions::OrderByExtensions,
    diesel_macros::{apply_equal_filter, apply_sort, apply_sort_no_case},
};
use diesel::{dsl::IntoBoxed, prelude::*};

pub type TenderQuote = TenderQuoteRow;

#[derive(Clone, Default)]
pub struct TenderQuoteFilter {
    pub id: Option<EqualFilter<String>>,
    /// The tender the quote's line belongs to.
    pub tender_id: Option<EqualFilter<String>>,
    pub tender_line_id: Option<EqualFilter<String>>,
    pub tender_supplier_id: Option<EqualFilter<String>>,
    /// The invited supplier's name id.
    pub name_id: Option<EqualFilter<String>>,
    pub currency_id: Option<EqualFilter<String>>,
    pub evaluation_outcome: Option<EqualFilter<TenderQuoteEvaluationOutcome>>,
    pub is_preferred: Option<EqualFilter<bool>>,
}

#[derive(PartialEq, Debug)]
pub enum TenderQuoteSortField {
    /// The tender line's number, then the supplier's name.
    LineNumber,
    /// The supplier's name, then the tender line's number.
    SupplierName,
}

pub type TenderQuoteSort = Sort<TenderQuoteSortField>;

allow_tables_to_appear_in_same_query!(tender_quote, name);
allow_tables_to_appear_in_same_query!(tender_line, tender_supplier);
allow_tables_to_appear_in_same_query!(tender_line, name);

#[diesel::dsl::auto_type]
fn joined() -> _ {
    tender_quote::table
        .inner_join(tender_line::table.on(tender_line::id.eq(tender_quote::tender_line_id)))
        .inner_join(
            tender_supplier::table.on(tender_supplier::id.eq(tender_quote::tender_supplier_id)),
        )
        .inner_join(name::table.on(name::id.eq(tender_supplier::supplier_name_id)))
}

type Query = diesel::dsl::Select<joined, <tender_quote::table as diesel::Table>::AllColumns>;

fn query() -> Query {
    joined().select(tender_quote::all_columns)
}

type BoxedTenderQuoteQuery = IntoBoxed<'static, Query, DBType>;

pub struct TenderQuoteRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> TenderQuoteRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        TenderQuoteRepository { connection }
    }

    pub fn count(&self, filter: Option<TenderQuoteFilter>) -> Result<i64, RepositoryError> {
        let query = Self::create_filtered_query(filter);
        Ok(query
            .count()
            .get_result(self.connection.lock().connection())?)
    }

    pub fn query_by_filter(
        &self,
        filter: TenderQuoteFilter,
    ) -> Result<Vec<TenderQuote>, RepositoryError> {
        self.query(Pagination::all(), Some(filter), None)
    }

    pub fn query_one(
        &self,
        filter: TenderQuoteFilter,
    ) -> Result<Option<TenderQuote>, RepositoryError> {
        Ok(self.query_by_filter(filter)?.pop())
    }

    /// Without a sort, in line number, then supplier name, order.
    pub fn query(
        &self,
        pagination: Pagination,
        filter: Option<TenderQuoteFilter>,
        sort: Option<TenderQuoteSort>,
    ) -> Result<Vec<TenderQuote>, RepositoryError> {
        let mut query = Self::create_filtered_query(filter);

        let sort = sort.unwrap_or(TenderQuoteSort {
            key: TenderQuoteSortField::LineNumber,
            desc: None,
        });
        match sort.key {
            TenderQuoteSortField::LineNumber => {
                apply_sort!(query, sort, tender_line::line_number);
                query = query.then_order_by(name::name_.asc_no_case());
            }
            TenderQuoteSortField::SupplierName => {
                apply_sort_no_case!(query, sort, name::name_);
                query = query.then_order_by(tender_line::line_number.asc());
            }
        }

        let result = query
            .then_order_by(tender_quote::id.asc())
            .offset(pagination.offset as i64)
            .limit(pagination.limit as i64)
            .load::<TenderQuoteRow>(self.connection.lock().connection())?;
        Ok(result)
    }

    pub fn create_filtered_query(filter: Option<TenderQuoteFilter>) -> BoxedTenderQuoteQuery {
        let mut query = query().into_boxed();

        if let Some(TenderQuoteFilter {
            id,
            tender_id,
            tender_line_id,
            tender_supplier_id,
            name_id,
            currency_id,
            evaluation_outcome,
            is_preferred,
        }) = filter
        {
            apply_equal_filter!(query, id, tender_quote::id);
            apply_equal_filter!(query, tender_id, tender_line::tender_id);
            apply_equal_filter!(query, tender_line_id, tender_quote::tender_line_id);
            apply_equal_filter!(query, tender_supplier_id, tender_quote::tender_supplier_id);
            apply_equal_filter!(query, name_id, tender_supplier::supplier_name_id);
            apply_equal_filter!(query, currency_id, tender_quote::currency_id);
            apply_equal_filter!(query, evaluation_outcome, tender_quote::evaluation_outcome);
            apply_equal_filter!(query, is_preferred, tender_quote::is_preferred);
        }

        query
    }
}

impl TenderQuoteFilter {
    pub fn new() -> TenderQuoteFilter {
        TenderQuoteFilter::default()
    }

    pub fn id(mut self, filter: EqualFilter<String>) -> Self {
        self.id = Some(filter);
        self
    }

    pub fn tender_id(mut self, filter: EqualFilter<String>) -> Self {
        self.tender_id = Some(filter);
        self
    }

    pub fn tender_line_id(mut self, filter: EqualFilter<String>) -> Self {
        self.tender_line_id = Some(filter);
        self
    }

    pub fn tender_supplier_id(mut self, filter: EqualFilter<String>) -> Self {
        self.tender_supplier_id = Some(filter);
        self
    }

    pub fn name_id(mut self, filter: EqualFilter<String>) -> Self {
        self.name_id = Some(filter);
        self
    }

    pub fn currency_id(mut self, filter: EqualFilter<String>) -> Self {
        self.currency_id = Some(filter);
        self
    }

    pub fn evaluation_outcome(mut self, filter: EqualFilter<TenderQuoteEvaluationOutcome>) -> Self {
        self.evaluation_outcome = Some(filter);
        self
    }

    pub fn is_preferred(mut self, filter: EqualFilter<bool>) -> Self {
        self.is_preferred = Some(filter);
        self
    }
}

impl TenderQuoteEvaluationOutcome {
    pub fn equal_to(&self) -> EqualFilter<Self> {
        EqualFilter {
            equal_to: Some(*self),
            ..Default::default()
        }
    }
}
