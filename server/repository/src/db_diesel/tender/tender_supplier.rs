use super::tender_supplier_row::{TenderSupplierRow, tender_supplier};
use crate::{
    DBType, EqualFilter, Pagination, RepositoryError, Sort, StorageConnection,
    db_diesel::name_row::name,
    diesel_macros::{apply_equal_filter, apply_sort_no_case},
};
use diesel::{dsl::IntoBoxed, prelude::*};

pub type TenderSupplier = TenderSupplierRow;

#[derive(Clone, Default)]
pub struct TenderSupplierFilter {
    pub id: Option<EqualFilter<String>>,
    pub tender_id: Option<EqualFilter<String>>,
    /// The supplier's name id.
    pub name_id: Option<EqualFilter<String>>,
}

#[derive(PartialEq, Debug)]
pub enum TenderSupplierSortField {
    SupplierName,
}

pub type TenderSupplierSort = Sort<TenderSupplierSortField>;

#[diesel::dsl::auto_type]
fn joined() -> _ {
    tender_supplier::table.inner_join(name::table)
}

type Query = diesel::dsl::Select<joined, <tender_supplier::table as diesel::Table>::AllColumns>;

fn query() -> Query {
    joined().select(tender_supplier::all_columns)
}

type BoxedTenderSupplierQuery = IntoBoxed<'static, Query, DBType>;

pub struct TenderSupplierRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> TenderSupplierRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        TenderSupplierRepository { connection }
    }

    pub fn count(&self, filter: Option<TenderSupplierFilter>) -> Result<i64, RepositoryError> {
        let query = Self::create_filtered_query(filter);
        Ok(query
            .count()
            .get_result(self.connection.lock().connection())?)
    }

    pub fn query_by_filter(
        &self,
        filter: TenderSupplierFilter,
    ) -> Result<Vec<TenderSupplier>, RepositoryError> {
        self.query(Pagination::all(), Some(filter), None)
    }

    pub fn query_one(
        &self,
        filter: TenderSupplierFilter,
    ) -> Result<Option<TenderSupplier>, RepositoryError> {
        Ok(self.query_by_filter(filter)?.pop())
    }

    /// Without a sort, in supplier name order.
    pub fn query(
        &self,
        pagination: Pagination,
        filter: Option<TenderSupplierFilter>,
        sort: Option<TenderSupplierSort>,
    ) -> Result<Vec<TenderSupplier>, RepositoryError> {
        let mut query = Self::create_filtered_query(filter);

        let sort = sort.unwrap_or(TenderSupplierSort {
            key: TenderSupplierSortField::SupplierName,
            desc: None,
        });
        match sort.key {
            TenderSupplierSortField::SupplierName => apply_sort_no_case!(query, sort, name::name_),
        }

        let result = query
            .then_order_by(tender_supplier::id.asc())
            .offset(pagination.offset as i64)
            .limit(pagination.limit as i64)
            .load::<TenderSupplierRow>(self.connection.lock().connection())?;
        Ok(result)
    }

    pub fn create_filtered_query(filter: Option<TenderSupplierFilter>) -> BoxedTenderSupplierQuery {
        let mut query = query().into_boxed();

        if let Some(TenderSupplierFilter {
            id,
            tender_id,
            name_id,
        }) = filter
        {
            apply_equal_filter!(query, id, tender_supplier::id);
            apply_equal_filter!(query, tender_id, tender_supplier::tender_id);
            apply_equal_filter!(query, name_id, tender_supplier::supplier_name_id);
        }

        query
    }
}

impl TenderSupplierFilter {
    pub fn new() -> TenderSupplierFilter {
        TenderSupplierFilter::default()
    }

    pub fn id(mut self, filter: EqualFilter<String>) -> Self {
        self.id = Some(filter);
        self
    }

    pub fn tender_id(mut self, filter: EqualFilter<String>) -> Self {
        self.tender_id = Some(filter);
        self
    }

    pub fn name_id(mut self, filter: EqualFilter<String>) -> Self {
        self.name_id = Some(filter);
        self
    }
}
