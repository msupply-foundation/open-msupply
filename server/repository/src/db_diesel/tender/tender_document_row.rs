use super::tender_row::tender;
use crate::{RepositoryError, StorageConnection, diesel_macros::diesel_string_enum};
use diesel::prelude::*;

diesel_string_enum! {
    /// Which purpose fits which owner is a service rule: `Internal`, `ForSuppliers` and
    /// `Approval` on the tender itself, `FromSupplier` and `ReturnedQuoteTemplate` on an invited
    /// supplier, `ItemSpecific` on a quote, and `Negotiation`, `SignedAgreement` and
    /// `ContractReview` on a contract.
    #[derive(Clone, Copy, Eq, Hash, strum::EnumIter)]
    #[strum(serialize_all = "SCREAMING_SNAKE_CASE")]
    pub enum TenderDocumentPurpose {
        #[default]
        Internal,
        ForSuppliers,
        Approval,
        FromSupplier,
        ReturnedQuoteTemplate,
        ItemSpecific,
        Negotiation,
        SignedAgreement,
        ContractReview,
    }
}

table! {
    tender_document (id) {
        id -> Text,
        tender_id -> Text,
        tender_supplier_id -> Nullable<Text>,
        tender_quote_id -> Nullable<Text>,
        tender_contract_id -> Nullable<Text>,
        purpose -> Text,
        hsh_file_id -> Nullable<Text>,
    }
}

joinable!(tender_document -> tender (tender_id));
allow_tables_to_appear_in_same_query!(tender_document, tender);

/// A document attached to a tender or one of its parts. Each version is a
/// `tender_document_version` row pointing at this row; a version's number is its place in
/// upload order. `tender_id` is always filled; at most one of the part columns is, and when none is
/// the document belongs to the tender itself.
#[derive(Clone, Queryable, Insertable, AsChangeset, Debug, PartialEq, Default)]
#[diesel(treat_none_as_null = true)]
#[diesel(table_name = tender_document)]
pub struct TenderDocumentRow {
    pub id: String,
    pub tender_id: String,
    pub tender_supplier_id: Option<String>,
    pub tender_quote_id: Option<String>,
    pub tender_contract_id: Option<String>,
    pub purpose: TenderDocumentPurpose,
    /// HSH's id for the file the document was downloaded from; blank for one a user uploaded.
    /// The version HSH sent can't be removed.
    pub hsh_file_id: Option<String>,
}

pub struct TenderDocumentRowRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> TenderDocumentRowRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        TenderDocumentRowRepository { connection }
    }

    pub fn upsert_one(&self, row: &TenderDocumentRow) -> Result<(), RepositoryError> {
        diesel::insert_into(tender_document::table)
            .values(row)
            .on_conflict(tender_document::id)
            .do_update()
            .set(row)
            .execute(self.connection.lock().connection())?;
        Ok(())
    }

    /// The store's tender document with this id, by its tender's store. `None` when there's no such
    /// row or it's another store's: a request can't tell those apart.
    pub fn find_one_by_id(
        &self,
        store_id: &str,
        id: &str,
    ) -> Result<Option<TenderDocumentRow>, RepositoryError> {
        let result = tender_document::table
            .filter(tender_document::id.eq(id))
            .filter(
                tender_document::tender_id.eq_any(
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
    ) -> Result<Option<TenderDocumentRow>, RepositoryError> {
        let result = tender_document::table
            .filter(tender_document::id.eq(id))
            .first(self.connection.lock().connection())
            .optional()?;
        Ok(result)
    }

    pub fn delete(&self, id: &str) -> Result<(), RepositoryError> {
        diesel::delete(tender_document::table)
            .filter(tender_document::id.eq(id))
            .execute(self.connection.lock().connection())?;
        Ok(())
    }
}
