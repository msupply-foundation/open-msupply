use repository::{
    ActivityLogType, RepositoryError, TenderLineRow, TenderLineRowRepository, TenderStatus,
    TransactionError,
};

use crate::{
    NullableUpdate,
    activity_log::activity_log_entry_with_diff_keeping,
    service_provider::ServiceContext,
    tender_line::{
        common::{LineLookupError, find_store_line, line_item_details, lines_editable},
        insert::non_blank,
        log::{LINE_IDENTITY_KEYS, TenderLineLog},
        quantity::{TenderLineQuantityError, TenderLineQuantityInput},
    },
};

#[cfg(test)]
mod test;

/// One line's quantity, notes and estimated price. A field left `None` is not changed; a
/// `NullableUpdate` with no value clears it. The quantity is replaced as a whole.
#[derive(PartialEq, Debug, Clone, Default)]
pub struct UpdateTenderLineInput {
    pub id: String,
    pub quantity: Option<TenderLineQuantityInput>,
    pub supply_conditions: Option<NullableUpdate<String>>,
    pub internal_comment: Option<NullableUpdate<String>>,
    /// Per unit, in the store's currency.
    pub estimated_price_per_unit: Option<NullableUpdate<f64>>,
}

#[derive(PartialEq, Debug)]
pub enum UpdateTenderLineError {
    TenderLineDoesNotExist,
    NotThisStoreTender,
    /// The quantity, supply conditions and estimated price change only in Planning.
    TenderNotInPlanning,
    /// Nothing on a finalised tender can change, the internal comment included.
    TenderIsFinalised,
    InvalidQuantity(TenderLineQuantityError),
    UpdatedLineDoesNotExist,
    DatabaseError(RepositoryError),
}

/// Changes the line. A change that leaves every value as it was changes nothing and isn't
/// logged, so saving an unchanged line is accepted at any status.
pub fn update_tender_line(
    ctx: &ServiceContext,
    store_id: &str,
    input: UpdateTenderLineInput,
) -> Result<TenderLineRow, UpdateTenderLineError> {
    ctx.connection
        .transaction_sync(|connection| {
            let (line, tender) = find_store_line(connection, store_id, &input.id)?;
            let updated = generate(&line, &input)?;
            if updated == line {
                return Ok(line);
            }

            if tender.status == TenderStatus::Finalised {
                return Err(UpdateTenderLineError::TenderIsFinalised);
            }
            let only_internal_comment = TenderLineRow {
                internal_comment: line.internal_comment.clone(),
                ..updated.clone()
            } == line;
            if !only_internal_comment && !lines_editable(&tender) {
                return Err(UpdateTenderLineError::TenderNotInPlanning);
            }

            let repository = TenderLineRowRepository::new(connection);
            repository.upsert_one(&updated)?;

            let item = line_item_details(connection, &tender, &line)?;
            activity_log_entry_with_diff_keeping(
                ctx,
                ActivityLogType::TenderLineChanged,
                Some(tender.id.clone()),
                Some(&TenderLineLog::new(&line, &item)),
                &TenderLineLog::new(&updated, &item),
                LINE_IDENTITY_KEYS,
            )?;

            repository
                .find_one_by_id(&updated.id)?
                .ok_or(UpdateTenderLineError::UpdatedLineDoesNotExist)
        })
        .map_err(|error: TransactionError<UpdateTenderLineError>| error.to_inner_error())
}

fn generate(
    line: &TenderLineRow,
    input: &UpdateTenderLineInput,
) -> Result<TenderLineRow, UpdateTenderLineError> {
    let mut updated = line.clone();
    if let Some(quantity) = input.quantity {
        let quantity = quantity
            .validate()
            .map_err(UpdateTenderLineError::InvalidQuantity)?;
        updated.pack_size = quantity.pack_size;
        updated.number_of_packs = quantity.number_of_packs;
        updated.total_quantity = quantity.total_quantity;
    }
    if let Some(NullableUpdate { value }) = &input.supply_conditions {
        updated.supply_conditions = non_blank(value.clone());
    }
    if let Some(NullableUpdate { value }) = &input.internal_comment {
        updated.internal_comment = non_blank(value.clone());
    }
    if let Some(NullableUpdate { value }) = input.estimated_price_per_unit {
        updated.estimated_price_per_unit = value;
    }
    Ok(updated)
}

impl From<RepositoryError> for UpdateTenderLineError {
    fn from(error: RepositoryError) -> Self {
        UpdateTenderLineError::DatabaseError(error)
    }
}

impl From<LineLookupError> for UpdateTenderLineError {
    fn from(error: LineLookupError) -> Self {
        match error {
            LineLookupError::DoesNotExist => UpdateTenderLineError::TenderLineDoesNotExist,
            LineLookupError::NotThisStore => UpdateTenderLineError::NotThisStoreTender,
            LineLookupError::DatabaseError(error) => UpdateTenderLineError::DatabaseError(error),
        }
    }
}
