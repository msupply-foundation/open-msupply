use chrono::Utc;
use repository::{
    ActivityLogType, EqualFilter, ItemRowRepository, RepositoryError, StorageConnection,
    TenderLineFilter, TenderLineRepository, TenderLineRowRepository, TenderRow,
    TenderRowRepository, TenderStatus, TransactionError, UnitRowRepository,
};
use serde::Serialize;

use crate::{
    activity_log::activity_log_entry_with_diff,
    preference::{CanConfirmOwnTender, Preference},
    service_provider::ServiceContext,
    tender::{
        TenderConfirmGap,
        common::{TenderLookupError, find_store_tender, find_store_tender_for_update},
        confirm_gaps::tender_confirm_gaps,
    },
};

#[cfg(test)]
pub(crate) mod test;

#[derive(PartialEq, Debug, Clone, Default)]
pub struct ConfirmTenderInput {
    pub id: String,
}

#[derive(PartialEq, Debug)]
pub enum ConfirmTenderError {
    TenderDoesNotExist,
    NotThisStoreTender,
    /// Only a tender in Planning can be confirmed.
    TenderNotInPlanning,
    /// The store's preference stops the user who created a tender from confirming it.
    CannotConfirmOwnTender,
    /// Every page's gaps, in the order [`tender_confirm_gaps`] gives them.
    TenderHasGaps(Vec<TenderConfirmGap>),
    UpdatedRecordNotFound,
    DatabaseError(RepositoryError),
}

/// Confirms a tender in Planning: records who confirmed it and when, and keeps each line's item
/// name and unit as they are now (spec/procurement/sourcing/rules.md, "Confirming", and
/// spec/procurement/rules.md, "Freezing item details at confirmation"). The "confirm tenders"
/// ability is checked by the API layer.
pub fn confirm_tender(
    ctx: &ServiceContext,
    store_id: &str,
    input: ConfirmTenderInput,
) -> Result<TenderRow, ConfirmTenderError> {
    ctx.connection
        .transaction_sync(|connection| {
            let tender = find_store_tender_for_update(connection, store_id, &input.id)?;
            validate(connection, &tender, &ctx.user_id)?;

            let confirmed = TenderRow {
                status: TenderStatus::Confirmed,
                confirmed_datetime: Some(Utc::now().naive_utc()),
                confirmed_by: Some(ctx.user_id.clone()),
                ..tender.clone()
            };
            let repository = TenderRowRepository::new(connection);
            repository.upsert_one(&confirmed)?;
            freeze_item_details(connection, &confirmed.id)?;

            activity_log_entry_with_diff(
                ctx,
                ActivityLogType::TenderConfirmed,
                Some(confirmed.id.clone()),
                Some(&StatusLog::from(&tender)),
                &StatusLog::from(&confirmed),
            )?;

            repository
                .find_one_by_id(&confirmed.id)?
                .ok_or(ConfirmTenderError::UpdatedRecordNotFound)
        })
        .map_err(|error: TransactionError<ConfirmTenderError>| error.to_inner_error())
}

fn validate(
    connection: &StorageConnection,
    tender: &TenderRow,
    user_id: &str,
) -> Result<(), ConfirmTenderError> {
    if tender.status != TenderStatus::Planning {
        return Err(ConfirmTenderError::TenderNotInPlanning);
    }
    if is_own_tender_blocked(connection, tender, user_id)? {
        return Err(ConfirmTenderError::CannotConfirmOwnTender);
    }
    let gaps = tender_confirm_gaps(connection, tender)?;
    if !gaps.is_empty() {
        return Err(ConfirmTenderError::TenderHasGaps(gaps));
    }
    Ok(())
}

/// Whether the store's "confirm own tender" preference stops `user_id` confirming the tender:
/// it is off, and they created it (spec/procurement/rules.md, "Roles and permissions").
pub(crate) fn is_own_tender_blocked(
    connection: &StorageConnection,
    tender: &TenderRow,
    user_id: &str,
) -> Result<bool, RepositoryError> {
    if tender.created_by != user_id {
        return Ok(false);
    }
    let can_confirm_own = CanConfirmOwnTender
        .load(connection, Some(tender.store_id.clone()))
        .map_err(|error| RepositoryError::DBError {
            msg: error.to_string(),
            extra: String::new(),
        })?;
    Ok(!can_confirm_own)
}

/// Whether the store's "confirm own tender" preference stops the context's user confirming the
/// tender, for the front end to say why before they try.
pub fn own_tender_confirm_blocked(
    ctx: &ServiceContext,
    store_id: &str,
    tender_id: &str,
) -> Result<bool, ConfirmTenderError> {
    let tender = find_store_tender(&ctx.connection, store_id, tender_id)?;
    Ok(is_own_tender_blocked(
        &ctx.connection,
        &tender,
        &ctx.user_id,
    )?)
}

/// Copies each line's item name and unit name onto the line. Product specifications stay blank
/// until the item record holds them.
fn freeze_item_details(
    connection: &StorageConnection,
    tender_id: &str,
) -> Result<(), RepositoryError> {
    let lines = TenderLineRepository::new(connection).query_by_filter(
        TenderLineFilter::new().tender_id(EqualFilter::equal_to(tender_id.to_string())),
    )?;
    let item_ids: Vec<String> = lines.iter().map(|line| line.item_id.clone()).collect();
    let items = ItemRowRepository::new(connection).find_many_by_id(&item_ids)?;
    let unit_ids: Vec<String> = items
        .iter()
        .filter_map(|item| item.unit_id.clone())
        .collect();
    let units = UnitRowRepository::new(connection).find_many_by_id(&unit_ids)?;

    let line_repository = TenderLineRowRepository::new(connection);
    for line in lines {
        let item = items.iter().find(|item| item.id == line.item_id);
        let unit = item
            .and_then(|item| item.unit_id.as_ref())
            .and_then(|unit_id| units.iter().find(|unit| &unit.id == unit_id));
        line_repository.upsert_one(&repository::TenderLineRow {
            item_name: item.map(|item| item.name.clone()),
            unit_name: unit.map(|unit| unit.name.clone()),
            ..line
        })?;
    }
    Ok(())
}

/// A status move, as its log entry holds it. Shared by the status moves in this module's
/// siblings.
#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) struct StatusLog {
    status: String,
}

impl From<&TenderRow> for StatusLog {
    fn from(tender: &TenderRow) -> Self {
        StatusLog {
            status: tender.status.as_ref().to_string(),
        }
    }
}

impl From<RepositoryError> for ConfirmTenderError {
    fn from(error: RepositoryError) -> Self {
        ConfirmTenderError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for ConfirmTenderError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            TenderLookupError::DoesNotExist => ConfirmTenderError::TenderDoesNotExist,
            TenderLookupError::NotThisStore => ConfirmTenderError::NotThisStoreTender,
            TenderLookupError::DatabaseError(error) => ConfirmTenderError::DatabaseError(error),
        }
    }
}
