use chrono::{NaiveDate, Utc};
use repository::{
    ActivityLogType, EqualFilter, RepositoryError, StorageConnection, TenderAdvertisingRoute,
    TenderRow, TenderRowRepository, TenderStatus, TenderSupplierFilter, TenderSupplierRepository,
    TenderSupplierRow, TenderSupplierRowRepository, TransactionError,
};

use crate::{
    activity_log::activity_log_entry_with_diff,
    service_provider::ServiceContext,
    tender::{
        common::{TenderLookupError, find_store_tender_for_update},
        confirm::StatusLog,
    },
};

#[cfg(test)]
mod test;

#[derive(PartialEq, Debug, Clone, Default)]
pub struct MarkTenderAsSentInput {
    pub id: String,
}

#[derive(PartialEq, Debug)]
pub enum MarkTenderAsSentError {
    TenderDoesNotExist,
    NotThisStoreTender,
    /// Only a confirmed tender can be marked as sent.
    TenderNotConfirmed,
    /// A tender advertised through HSH is uploaded to HSH instead.
    TenderAdvertisedThroughHsh,
    NoInvitedSupplier,
    UpdatedRecordNotFound,
    DatabaseError(RepositoryError),
}

/// Marks a confirmed tender as sent to its suppliers, moving it to Advertised. Each invited
/// supplier with no date sent gets `today`, where that keeps its response-detail dates valid
/// (spec/procurement/sourcing/rules.md, "Marking as sent" and "Supplier response details").
/// It can't be undone.
pub fn mark_tender_as_sent(
    ctx: &ServiceContext,
    store_id: &str,
    input: MarkTenderAsSentInput,
    today: NaiveDate,
) -> Result<TenderRow, MarkTenderAsSentError> {
    ctx.connection
        .transaction_sync(|connection| {
            let tender = find_store_tender_for_update(connection, store_id, &input.id)?;
            let suppliers = validate(connection, &tender)?;

            let advertised = TenderRow {
                status: TenderStatus::Advertised,
                advertised_datetime: Some(Utc::now().naive_utc()),
                ..tender.clone()
            };
            let repository = TenderRowRepository::new(connection);
            repository.upsert_one(&advertised)?;

            let supplier_repository = TenderSupplierRowRepository::new(connection);
            for supplier in suppliers {
                if supplier.date_sent.is_none() && date_sent_keeps_rules(&supplier, today) {
                    supplier_repository.upsert_one(&TenderSupplierRow {
                        date_sent: Some(today),
                        ..supplier
                    })?;
                }
            }

            activity_log_entry_with_diff(
                ctx,
                ActivityLogType::TenderAdvertised,
                Some(advertised.id.clone()),
                Some(&StatusLog::from(&tender)),
                &StatusLog::from(&advertised),
            )?;

            repository
                .find_one_by_id(&advertised.id)?
                .ok_or(MarkTenderAsSentError::UpdatedRecordNotFound)
        })
        .map_err(|error: TransactionError<MarkTenderAsSentError>| error.to_inner_error())
}

/// The tender's invited suppliers, when it can be marked as sent.
fn validate(
    connection: &StorageConnection,
    tender: &TenderRow,
) -> Result<Vec<TenderSupplierRow>, MarkTenderAsSentError> {
    if tender.status != TenderStatus::Confirmed {
        return Err(MarkTenderAsSentError::TenderNotConfirmed);
    }
    if tender.advertising_route == Some(TenderAdvertisingRoute::Hsh) {
        return Err(MarkTenderAsSentError::TenderAdvertisedThroughHsh);
    }
    let suppliers = TenderSupplierRepository::new(connection).query_by_filter(
        TenderSupplierFilter::new().tender_id(EqualFilter::equal_to(tender.id.clone())),
    )?;
    if suppliers.is_empty() {
        return Err(MarkTenderAsSentError::NoInvitedSupplier);
    }
    Ok(suppliers)
}

/// Whether `today` as the supplier's date sent keeps its response details valid: the date
/// responded can't be earlier than the date sent, and the valid-until date must be later than
/// the date responded, or than the date sent when there is no date responded.
pub(crate) fn date_sent_keeps_rules(supplier: &TenderSupplierRow, today: NaiveDate) -> bool {
    match supplier.date_responded {
        Some(responded) => responded >= today,
        None => supplier
            .valid_until_date
            .is_none_or(|valid_until| valid_until > today),
    }
}

impl From<RepositoryError> for MarkTenderAsSentError {
    fn from(error: RepositoryError) -> Self {
        MarkTenderAsSentError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for MarkTenderAsSentError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            TenderLookupError::DoesNotExist => MarkTenderAsSentError::TenderDoesNotExist,
            TenderLookupError::NotThisStore => MarkTenderAsSentError::NotThisStoreTender,
            TenderLookupError::DatabaseError(error) => MarkTenderAsSentError::DatabaseError(error),
        }
    }
}
