use super::{tender_document_row::tender_document, tender_row::tender};
use crate::{RepositoryError, StorageConnection};
use chrono::NaiveDateTime;
use diesel::prelude::*;

table! {
    tender_document_version (id) {
        id -> Text,
        tender_document_id -> Text,
        file_name -> Text,
        mime_type -> Nullable<Text>,
        total_bytes -> Integer,
        created_datetime -> Timestamp,
        created_by -> Text,
        removed_datetime -> Nullable<Timestamp>,
    }
}

allow_tables_to_appear_in_same_query!(tender_document_version, tender_document);
allow_tables_to_appear_in_same_query!(tender_document_version, tender);

/// One version of a tender document: the file stored under the document, by the version's id.
/// A version's number is its place among the document's versions that haven't been removed, in
/// upload order.
///
/// A removed version keeps its row, marked removed, because its file is kept. So does a version
/// whose document row is deleted with its tender, supplier or quote.
#[derive(Clone, Queryable, Insertable, AsChangeset, Debug, PartialEq, Default)]
#[diesel(treat_none_as_null = true)]
#[diesel(table_name = tender_document_version)]
pub struct TenderDocumentVersionRow {
    pub id: String,
    pub tender_document_id: String,
    pub file_name: String,
    pub mime_type: Option<String>,
    pub total_bytes: i32,
    pub created_datetime: NaiveDateTime,
    /// The user who uploaded the file, or who downloaded it from Health Supply Hub.
    pub created_by: String,
    pub removed_datetime: Option<NaiveDateTime>,
}

pub struct TenderDocumentVersionRowRepository<'a> {
    connection: &'a StorageConnection,
}

impl<'a> TenderDocumentVersionRowRepository<'a> {
    pub fn new(connection: &'a StorageConnection) -> Self {
        TenderDocumentVersionRowRepository { connection }
    }

    pub fn upsert_one(&self, row: &TenderDocumentVersionRow) -> Result<(), RepositoryError> {
        diesel::insert_into(tender_document_version::table)
            .values(row)
            .on_conflict(tender_document_version::id)
            .do_update()
            .set(row)
            .execute(self.connection.lock().connection())?;
        Ok(())
    }

    /// The version, removed or not.
    /// The store's document version with this id, by its tender's store. `None` when there's no such
    /// row or it's another store's: a request can't tell those apart.
    pub fn find_one_by_id(
        &self,
        store_id: &str,
        id: &str,
    ) -> Result<Option<TenderDocumentVersionRow>, RepositoryError> {
        let result = tender_document_version::table
            .filter(tender_document_version::id.eq(id))
            .filter(
                tender_document_version::tender_document_id.eq_any(
                    tender_document::table
                        .filter(
                            tender_document::tender_id.eq_any(
                                tender::table
                                    .filter(tender::store_id.eq(store_id))
                                    .select(tender::id),
                            ),
                        )
                        .select(tender_document::id),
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
    ) -> Result<Option<TenderDocumentVersionRow>, RepositoryError> {
        let result = tender_document_version::table
            .filter(tender_document_version::id.eq(id))
            .first(self.connection.lock().connection())
            .optional()?;
        Ok(result)
    }

    /// The documents' versions that haven't been removed, oldest first.
    pub fn find_many_by_document_ids(
        &self,
        document_ids: &[String],
    ) -> Result<Vec<TenderDocumentVersionRow>, RepositoryError> {
        let result = tender_document_version::table
            .filter(tender_document_version::tender_document_id.eq_any(document_ids))
            .filter(tender_document_version::removed_datetime.is_null())
            .order((
                tender_document_version::created_datetime.asc(),
                tender_document_version::id.asc(),
            ))
            .load(self.connection.lock().connection())?;
        Ok(result)
    }

    /// Marks the version removed. One already removed keeps the time it was first removed.
    pub fn mark_removed(&self, id: &str, datetime: NaiveDateTime) -> Result<(), RepositoryError> {
        diesel::update(tender_document_version::table)
            .filter(tender_document_version::id.eq(id))
            .filter(tender_document_version::removed_datetime.is_null())
            .set(tender_document_version::removed_datetime.eq(datetime))
            .execute(self.connection.lock().connection())?;
        Ok(())
    }

    /// Marks every version of the documents removed. One already removed keeps the time it was
    /// first removed.
    pub fn mark_removed_by_document_ids(
        &self,
        document_ids: &[String],
        datetime: NaiveDateTime,
    ) -> Result<(), RepositoryError> {
        diesel::update(tender_document_version::table)
            .filter(tender_document_version::tender_document_id.eq_any(document_ids))
            .filter(tender_document_version::removed_datetime.is_null())
            .set(tender_document_version::removed_datetime.eq(datetime))
            .execute(self.connection.lock().connection())?;
        Ok(())
    }
}
