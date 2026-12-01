use super::tender_supplier_row::tender_supplier;
use crate::{RepositoryError, StorageConnection};
use diesel::prelude::*;

table! {
    tender_contract (id) {
        id -> Text,
        tender_supplier_id -> Text,
    }
}

allow_tables_to_appear_in_same_query!(tender_contract, tender_supplier);

/// The agreement reached with one invited supplier; at most one per invited supplier.
#[derive(Clone, Queryable, Insertable, AsChangeset, Debug, PartialEq, Default)]
#[diesel(table_name = tender_contract)]
pub struct TenderContractRow {
    pub id: String,
    pub tender_supplier_id: String,
}

pub struct TenderContractRowRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> TenderContractRowRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        TenderContractRowRepository { connection }
    }

    pub fn upsert_one(&self, row: &TenderContractRow) -> Result<(), RepositoryError> {
        diesel::insert_into(tender_contract::table)
            .values(row)
            .on_conflict(tender_contract::id)
            .do_update()
            .set(row)
            .execute(self.connection.lock().connection())?;
        Ok(())
    }

    pub fn find_one_by_id(&self, id: &str) -> Result<Option<TenderContractRow>, RepositoryError> {
        let result = tender_contract::table
            .filter(tender_contract::id.eq(id))
            .first(self.connection.lock().connection())
            .optional()?;
        Ok(result)
    }

    pub fn find_many_by_tender_supplier_ids(
        &self,
        tender_supplier_ids: &[String],
    ) -> Result<Vec<TenderContractRow>, RepositoryError> {
        Ok(tender_contract::table
            .filter(tender_contract::tender_supplier_id.eq_any(tender_supplier_ids))
            .order(tender_contract::id.asc())
            .load(self.connection.lock().connection())?)
    }

    pub fn delete(&self, id: &str) -> Result<(), RepositoryError> {
        diesel::delete(tender_contract::table)
            .filter(tender_contract::id.eq(id))
            .execute(self.connection.lock().connection())?;
        Ok(())
    }
}
