use super::tender_row::{TenderRow, TenderStatus, tender};
use crate::{
    DBType, DatetimeFilter, EqualFilter, Pagination, RepositoryError, Sort, StorageConnection,
    StringFilter,
    diesel_macros::{
        apply_date_time_filter, apply_equal_filter, apply_sort, apply_sort_asc_nulls_first,
        apply_sort_no_case, apply_string_filter, apply_string_or_filter,
    },
};
use diesel::{
    dsl::{IntoBoxed, sql},
    prelude::*,
    sql_types::Integer,
};
use strum::IntoEnumIterator;

pub type Tender = TenderRow;

#[derive(Clone, Default)]
pub struct TenderFilter {
    pub id: Option<EqualFilter<String>>,
    pub store_id: Option<EqualFilter<String>>,
    pub status: Option<EqualFilter<TenderStatus>>,
    pub created_datetime: Option<DatetimeFilter>,
    /// A tender not yet advertised never matches.
    pub advertised_datetime: Option<DatetimeFilter>,
    /// Matches the description OR the reference (`like` is case-insensitive).
    pub description_or_reference: Option<StringFilter>,
}

#[derive(PartialEq, Debug)]
pub enum TenderSortField {
    Number,
    /// In the order of the status lifecycle, not alphabetical.
    Status,
    Description,
    CreatedDatetime,
    ResponseDeadlineDatetime,
}

pub type TenderSort = Sort<TenderSortField>;

type BoxedTenderQuery = IntoBoxed<'static, tender::table, DBType>;

pub struct TenderRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> TenderRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        TenderRepository { connection }
    }

    pub fn count(&self, filter: Option<TenderFilter>) -> Result<i64, RepositoryError> {
        let query = Self::create_filtered_query(filter);
        Ok(query
            .count()
            .get_result(self.connection.lock().connection())?)
    }

    pub fn query_by_filter(&self, filter: TenderFilter) -> Result<Vec<Tender>, RepositoryError> {
        self.query(Pagination::all(), Some(filter), None)
    }

    pub fn query_one(&self, filter: TenderFilter) -> Result<Option<Tender>, RepositoryError> {
        Ok(self.query_by_filter(filter)?.pop())
    }

    /// Without a sort, newest tender number first.
    pub fn query(
        &self,
        pagination: Pagination,
        filter: Option<TenderFilter>,
        sort: Option<TenderSort>,
    ) -> Result<Vec<Tender>, RepositoryError> {
        let mut query = Self::create_filtered_query(filter);

        match sort {
            Some(sort) => match sort.key {
                TenderSortField::Number => apply_sort!(query, sort, tender::tender_number),
                TenderSortField::Status => apply_sort!(query, sort, status_lifecycle_order()),
                TenderSortField::Description => {
                    apply_sort_no_case!(query, sort, tender::description)
                }
                TenderSortField::CreatedDatetime => {
                    apply_sort!(query, sort, tender::created_datetime)
                }
                TenderSortField::ResponseDeadlineDatetime => {
                    apply_sort_asc_nulls_first!(query, sort, tender::response_deadline_datetime)
                }
            },
            None => query = query.order(tender::tender_number.desc()),
        }

        // Stable tiebreaker so paginated results don't shuffle or drop rows
        // when the primary sort column has ties.
        let result = query
            .then_order_by(tender::id.asc())
            .offset(pagination.offset as i64)
            .limit(pagination.limit as i64)
            .load::<TenderRow>(self.connection.lock().connection())?;

        Ok(result)
    }

    pub fn create_filtered_query(filter: Option<TenderFilter>) -> BoxedTenderQuery {
        let mut query = tender::table.into_boxed();

        if let Some(TenderFilter {
            id,
            store_id,
            status,
            created_datetime,
            advertised_datetime,
            description_or_reference,
        }) = filter
        {
            // OR filters must come before AND filters
            if description_or_reference.is_some() {
                apply_string_filter!(query, description_or_reference.clone(), tender::description);
                apply_string_or_filter!(query, description_or_reference, tender::reference);
            }

            apply_equal_filter!(query, id, tender::id);
            apply_equal_filter!(query, store_id, tender::store_id);
            apply_equal_filter!(query, status, tender::status);
            apply_date_time_filter!(query, created_datetime, tender::created_datetime);
            apply_date_time_filter!(query, advertised_datetime, tender::advertised_datetime);
        }

        query
    }
}

/// The status's place in the lifecycle, for sorting.
fn status_lifecycle_order() -> diesel::expression::SqlLiteral<Integer> {
    let cases: String = TenderStatus::iter()
        .enumerate()
        .map(|(index, status)| format!(" WHEN '{}' THEN {index}", status.as_ref()))
        .collect();
    sql::<Integer>(&format!("CASE tender.status{cases} END"))
}

impl TenderFilter {
    pub fn new() -> TenderFilter {
        TenderFilter::default()
    }

    pub fn id(mut self, filter: EqualFilter<String>) -> Self {
        self.id = Some(filter);
        self
    }

    pub fn store_id(mut self, filter: EqualFilter<String>) -> Self {
        self.store_id = Some(filter);
        self
    }

    pub fn status(mut self, filter: EqualFilter<TenderStatus>) -> Self {
        self.status = Some(filter);
        self
    }

    pub fn created_datetime(mut self, filter: DatetimeFilter) -> Self {
        self.created_datetime = Some(filter);
        self
    }

    pub fn advertised_datetime(mut self, filter: DatetimeFilter) -> Self {
        self.advertised_datetime = Some(filter);
        self
    }

    pub fn description_or_reference(mut self, filter: StringFilter) -> Self {
        self.description_or_reference = Some(filter);
        self
    }
}

impl TenderStatus {
    pub fn equal_to(&self) -> EqualFilter<Self> {
        EqualFilter {
            equal_to: Some(*self),
            ..Default::default()
        }
    }
}
