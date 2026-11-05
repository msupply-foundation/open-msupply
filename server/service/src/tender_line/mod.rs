//! Tender lines: what a tender is for, one item per line. Lines are added and deleted only while
//! the tender is in Planning.

use repository::{
    RepositoryError, StorageConnection, TenderLineRow, TenderLineRowRepository, TenderRow,
    TenderStatus, TransactionError,
};

use crate::{
    invoice_line::validate::check_item_exists,
    service_provider::ServiceContext,
    tender::common::{TenderLookupError, find_store_tender},
};

#[cfg(test)]
mod test;

#[derive(PartialEq, Debug, Clone, Default)]
pub struct InsertTenderLineInput {
    pub id: String,
    pub tender_id: String,
    pub item_id: String,
}

#[derive(PartialEq, Debug)]
pub enum InsertTenderLineError {
    TenderLineAlreadyExists,
    TenderDoesNotExist,
    NotThisStoreTender,
    /// Lines change only while the tender is in Planning.
    TenderNotInPlanning,
    ItemDoesNotExist,
    NewlyCreatedLineDoesNotExist,
    DatabaseError(RepositoryError),
}

#[derive(PartialEq, Debug)]
pub enum DeleteTenderLineError {
    TenderLineDoesNotExist,
    NotThisStoreTender,
    /// Lines change only while the tender is in Planning.
    TenderNotInPlanning,
    DatabaseError(RepositoryError),
}

pub trait TenderLineServiceTrait: Sync + Send {
    fn insert_tender_line(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: InsertTenderLineInput,
    ) -> Result<TenderLineRow, InsertTenderLineError> {
        insert_tender_line(ctx, store_id, input)
    }

    fn delete_tender_line(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        id: &str,
    ) -> Result<String, DeleteTenderLineError> {
        delete_tender_line(ctx, store_id, id)
    }
}

pub struct TenderLineService;
impl TenderLineServiceTrait for TenderLineService {}

/// Adds the line after the tender's last line. The same item may be on several lines, for
/// example to ask for two pack sizes.
pub fn insert_tender_line(
    ctx: &ServiceContext,
    store_id: &str,
    input: InsertTenderLineInput,
) -> Result<TenderLineRow, InsertTenderLineError> {
    ctx.connection
        .transaction_sync(|connection| {
            let repository = TenderLineRowRepository::new(connection);
            if repository.find_one_by_id(&input.id)?.is_some() {
                return Err(InsertTenderLineError::TenderLineAlreadyExists);
            }
            let tender =
                find_store_tender(connection, store_id, &input.tender_id).map_err(|error| {
                    match error {
                        TenderLookupError::DoesNotExist => {
                            InsertTenderLineError::TenderDoesNotExist
                        }
                        TenderLookupError::NotThisStore => {
                            InsertTenderLineError::NotThisStoreTender
                        }
                        TenderLookupError::DatabaseError(error) => {
                            InsertTenderLineError::DatabaseError(error)
                        }
                    }
                })?;
            if tender.status != TenderStatus::Planning {
                return Err(InsertTenderLineError::TenderNotInPlanning);
            }
            if check_item_exists(connection, &input.item_id)?.is_none() {
                return Err(InsertTenderLineError::ItemDoesNotExist);
            }

            let line_number = repository.find_max_line_number(&tender.id)?.unwrap_or(0) + 1;
            repository.upsert_one(&TenderLineRow {
                id: input.id.clone(),
                tender_id: tender.id,
                line_number,
                item_id: input.item_id.clone(),
                item_name: None,
                unit_name: None,
                product_specifications: None,
            })?;

            repository
                .find_one_by_id(&input.id)?
                .ok_or(InsertTenderLineError::NewlyCreatedLineDoesNotExist)
        })
        .map_err(|error: TransactionError<InsertTenderLineError>| error.to_inner_error())
}

pub fn delete_tender_line(
    ctx: &ServiceContext,
    store_id: &str,
    id: &str,
) -> Result<String, DeleteTenderLineError> {
    ctx.connection
        .transaction_sync(|connection| {
            let repository = TenderLineRowRepository::new(connection);
            let line = repository
                .find_one_by_id(id)?
                .ok_or(DeleteTenderLineError::TenderLineDoesNotExist)?;
            let tender = line_tender(connection, store_id, &line)?;
            if tender.status != TenderStatus::Planning {
                return Err(DeleteTenderLineError::TenderNotInPlanning);
            }
            repository.delete(id)?;
            Ok(id.to_string())
        })
        .map_err(|error: TransactionError<DeleteTenderLineError>| error.to_inner_error())
}

fn line_tender(
    connection: &StorageConnection,
    store_id: &str,
    line: &TenderLineRow,
) -> Result<TenderRow, DeleteTenderLineError> {
    find_store_tender(connection, store_id, &line.tender_id).map_err(|error| match error {
        // A line always has its tender.
        TenderLookupError::DoesNotExist => DeleteTenderLineError::TenderLineDoesNotExist,
        TenderLookupError::NotThisStore => DeleteTenderLineError::NotThisStoreTender,
        TenderLookupError::DatabaseError(error) => DeleteTenderLineError::DatabaseError(error),
    })
}

impl From<RepositoryError> for InsertTenderLineError {
    fn from(error: RepositoryError) -> Self {
        InsertTenderLineError::DatabaseError(error)
    }
}

impl From<RepositoryError> for DeleteTenderLineError {
    fn from(error: RepositoryError) -> Self {
        DeleteTenderLineError::DatabaseError(error)
    }
}
