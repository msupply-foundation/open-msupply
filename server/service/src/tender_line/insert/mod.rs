use repository::{
    ActivityLogType, RepositoryError, StorageConnection, TenderLineRow, TenderLineRowRepository,
    TenderRow, TransactionError,
};

use crate::{
    activity_log::activity_log_entry,
    invoice_line::validate::check_active_item_exists,
    service_provider::ServiceContext,
    tender::common::{TenderLookupError, find_store_tender},
    tender_line::{
        common::{estimated_price_allowed, line_item_details, lines_editable, visible_items},
        log::{TenderLineIdentityLog, to_json},
        quantity::{TenderLineQuantityError, TenderLineQuantityInput},
    },
};

#[cfg(test)]
mod test;

#[derive(PartialEq, Debug, Clone, Default)]
pub struct InsertTenderLineInput {
    pub id: String,
    pub tender_id: String,
    pub item_id: String,
    pub quantity: TenderLineQuantityInput,
    pub supply_conditions: Option<String>,
    pub internal_comment: Option<String>,
    /// Per unit, in the store's currency.
    pub estimated_price_per_unit: Option<f64>,
}

#[derive(PartialEq, Debug)]
pub enum InsertTenderLineError {
    TenderLineAlreadyExists,
    TenderDoesNotExist,
    /// Lines change only while the tender is in Planning.
    TenderNotInPlanning,
    ItemDoesNotExist,
    /// A tender line is for an item visible in the tender's store.
    ItemNotVisibleInStore,
    InvalidQuantity(TenderLineQuantityError),
    /// The estimated price is zero or more.
    NegativeEstimatedPrice,
    NewlyCreatedLineDoesNotExist,
    DatabaseError(RepositoryError),
}

/// Adds the line after the tender's last line. The same item may be on several lines, for
/// example to ask for two pack sizes.
pub fn insert_tender_line(
    ctx: &ServiceContext,
    store_id: &str,
    input: InsertTenderLineInput,
) -> Result<TenderLineRow, InsertTenderLineError> {
    ctx.connection
        .transaction_sync(|connection| {
            let tender = find_store_tender(connection, store_id, &input.tender_id)?;
            if !lines_editable(&tender) {
                return Err(InsertTenderLineError::TenderNotInPlanning);
            }
            let line_number = TenderLineRowRepository::new(connection)
                .find_max_line_number(&tender.id)?
                .unwrap_or(0)
                + 1;
            let line = add_line(connection, store_id, &tender, line_number, input)?;

            let item = line_item_details(connection, &tender, &line)?;
            activity_log_entry(
                ctx,
                ActivityLogType::TenderLineAdded,
                Some(tender.id.clone()),
                None,
                to_json(&TenderLineIdentityLog::new(&line, &item)),
            )?;
            Ok(line)
        })
        .map_err(|error: TransactionError<InsertTenderLineError>| error.to_inner_error())
}

/// Checks a new line as every way of adding one does, and writes it with the given number:
/// its id is new, its item is visible in the store, its quantity is in one of the states a
/// line is saved in and its estimated price isn't negative.
pub(crate) fn add_line(
    connection: &StorageConnection,
    store_id: &str,
    tender: &TenderRow,
    line_number: i64,
    input: InsertTenderLineInput,
) -> Result<TenderLineRow, InsertTenderLineError> {
    let repository = TenderLineRowRepository::new(connection);
    // Any store's: a new line's id mustn't be taken in any store
    if repository.find_one_by_id_any_store(&input.id)?.is_some() {
        return Err(InsertTenderLineError::TenderLineAlreadyExists);
    }
    if check_active_item_exists(connection, &input.item_id)?.is_none() {
        return Err(InsertTenderLineError::ItemDoesNotExist);
    }
    if visible_items(connection, store_id, vec![input.item_id.clone()])?.is_empty() {
        return Err(InsertTenderLineError::ItemNotVisibleInStore);
    }
    let quantity = input
        .quantity
        .validate()
        .map_err(InsertTenderLineError::InvalidQuantity)?;
    if !estimated_price_allowed(input.estimated_price_per_unit) {
        return Err(InsertTenderLineError::NegativeEstimatedPrice);
    }

    repository.upsert_one(&TenderLineRow {
        id: input.id.clone(),
        tender_id: tender.id.clone(),
        line_number,
        item_id: input.item_id,
        pack_size: quantity.pack_size,
        number_of_packs: quantity.number_of_packs,
        total_quantity: quantity.total_quantity,
        supply_conditions: non_blank(input.supply_conditions),
        internal_comment: non_blank(input.internal_comment),
        estimated_price_per_unit: input.estimated_price_per_unit,
        ..Default::default()
    })?;

    repository
        // Any store's read: the line just added to the store's tender
        .find_one_by_id_any_store(&input.id)?
        .ok_or(InsertTenderLineError::NewlyCreatedLineDoesNotExist)
}

/// A note of only white space is no note.
pub(crate) fn non_blank(text: Option<String>) -> Option<String> {
    text.filter(|text| !text.trim().is_empty())
}

impl From<RepositoryError> for InsertTenderLineError {
    fn from(error: RepositoryError) -> Self {
        InsertTenderLineError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for InsertTenderLineError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            TenderLookupError::DoesNotExist => InsertTenderLineError::TenderDoesNotExist,
            TenderLookupError::DatabaseError(error) => InsertTenderLineError::DatabaseError(error),
        }
    }
}
