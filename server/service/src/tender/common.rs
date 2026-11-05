use repository::{
    ActivityLogType, EqualFilter, RepositoryError, StorageConnection, TenderRow,
    TenderRowRepository,
    activity_log::{ActivityLogFilter, ActivityLogRepository},
};

use crate::{auth::is_store_active_on_site, sync::CentralServerConfig};

/// Why a tender named in a request can't be used by the request's store.
#[derive(Debug, PartialEq)]
pub(crate) enum TenderLookupError {
    DoesNotExist,
    NotThisStore,
    DatabaseError(RepositoryError),
}

impl From<RepositoryError> for TenderLookupError {
    fn from(error: RepositoryError) -> Self {
        TenderLookupError::DatabaseError(error)
    }
}

/// The tender, when it exists and belongs to the store.
pub(crate) fn find_store_tender(
    connection: &StorageConnection,
    store_id: &str,
    id: &str,
) -> Result<TenderRow, TenderLookupError> {
    let tender = TenderRowRepository::new(connection)
        .find_one_by_id(id)?
        .ok_or(TenderLookupError::DoesNotExist)?;
    if tender.store_id != store_id {
        return Err(TenderLookupError::NotThisStore);
    }
    Ok(tender)
}

/// Tenders are run by central stores: a tender can be created only in a store hosted by the
/// central server.
pub(crate) fn can_create_tenders_in_store(
    connection: &StorageConnection,
    store_id: &str,
) -> Result<bool, RepositoryError> {
    Ok(CentralServerConfig::is_central_server() && is_store_active_on_site(connection, store_id)?)
}

/// Whether the tender has ever been confirmed, from its log: returning a tender to Planning
/// clears its confirmation date, but its `TENDER_CONFIRMED` entry is kept.
pub fn tender_ever_confirmed(
    connection: &StorageConnection,
    tender_id: &str,
) -> Result<bool, RepositoryError> {
    let count = ActivityLogRepository::new(connection).count(Some(
        ActivityLogFilter::new()
            .record_id(EqualFilter::equal_to(tender_id.to_string()))
            .r#type(ActivityLogType::TenderConfirmed.equal_to()),
    ))?;
    Ok(count > 0)
}

/// Whether a tender log event is high risk. It depends only on the event: changing a supplier's
/// quote is high risk, and no other event is.
pub fn is_high_risk_tender_log(log_type: &ActivityLogType) -> bool {
    matches!(log_type, ActivityLogType::TenderQuoteChanged)
}

/// A log value for an optional enum column, in its stored form.
pub(crate) fn enum_text<T: AsRef<str>>(value: &Option<T>) -> Option<String> {
    value.as_ref().map(|value| value.as_ref().to_string())
}
