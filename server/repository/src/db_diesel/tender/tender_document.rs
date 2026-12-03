use super::tender_document_row::{TenderDocumentPurpose, TenderDocumentRow, tender_document};
use crate::{
    DBType, EqualFilter, RepositoryError, StorageConnection, diesel_macros::apply_equal_filter,
};
use diesel::{dsl::IntoBoxed, prelude::*};

pub type TenderDocument = TenderDocumentRow;

/// A document of the tender itself has every part column null: use `is_null: Some(true)` on
/// the three part filters to find only those.
#[derive(Clone, Default)]
pub struct TenderDocumentFilter {
    pub id: Option<EqualFilter<String>>,
    pub tender_id: Option<EqualFilter<String>>,
    pub tender_supplier_id: Option<EqualFilter<String>>,
    pub tender_quote_id: Option<EqualFilter<String>>,
    pub tender_contract_id: Option<EqualFilter<String>>,
    pub purpose: Option<EqualFilter<TenderDocumentPurpose>>,
}

type BoxedTenderDocumentQuery = IntoBoxed<'static, tender_document::table, DBType>;

pub struct TenderDocumentRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> TenderDocumentRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        TenderDocumentRepository { connection }
    }

    pub fn count(&self, filter: Option<TenderDocumentFilter>) -> Result<i64, RepositoryError> {
        let query = Self::create_filtered_query(filter);
        Ok(query
            .count()
            .get_result(self.connection.lock().connection())?)
    }

    pub fn query_by_filter(
        &self,
        filter: TenderDocumentFilter,
    ) -> Result<Vec<TenderDocument>, RepositoryError> {
        let result = Self::create_filtered_query(Some(filter))
            .order(tender_document::id.asc())
            .load::<TenderDocumentRow>(self.connection.lock().connection())?;
        Ok(result)
    }

    pub fn create_filtered_query(filter: Option<TenderDocumentFilter>) -> BoxedTenderDocumentQuery {
        let mut query = tender_document::table.into_boxed();

        if let Some(TenderDocumentFilter {
            id,
            tender_id,
            tender_supplier_id,
            tender_quote_id,
            tender_contract_id,
            purpose,
        }) = filter
        {
            apply_equal_filter!(query, id, tender_document::id);
            apply_equal_filter!(query, tender_id, tender_document::tender_id);
            apply_equal_filter!(
                query,
                tender_supplier_id,
                tender_document::tender_supplier_id
            );
            apply_equal_filter!(query, tender_quote_id, tender_document::tender_quote_id);
            apply_equal_filter!(
                query,
                tender_contract_id,
                tender_document::tender_contract_id
            );
            apply_equal_filter!(query, purpose, tender_document::purpose);
        }

        query
    }
}

impl TenderDocumentFilter {
    pub fn new() -> TenderDocumentFilter {
        TenderDocumentFilter::default()
    }

    pub fn id(mut self, filter: EqualFilter<String>) -> Self {
        self.id = Some(filter);
        self
    }

    pub fn tender_id(mut self, filter: EqualFilter<String>) -> Self {
        self.tender_id = Some(filter);
        self
    }

    pub fn tender_supplier_id(mut self, filter: EqualFilter<String>) -> Self {
        self.tender_supplier_id = Some(filter);
        self
    }

    pub fn tender_quote_id(mut self, filter: EqualFilter<String>) -> Self {
        self.tender_quote_id = Some(filter);
        self
    }

    pub fn tender_contract_id(mut self, filter: EqualFilter<String>) -> Self {
        self.tender_contract_id = Some(filter);
        self
    }

    pub fn purpose(mut self, filter: EqualFilter<TenderDocumentPurpose>) -> Self {
        self.purpose = Some(filter);
        self
    }
}
