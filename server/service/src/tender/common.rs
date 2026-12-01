use std::collections::HashSet;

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

/// The tender, as `find_store_tender` finds it, read under its row's lock (`SELECT … FOR UPDATE`
/// on Postgres) for the rest of the transaction. Every change that writes the whole tender row
/// back reads it this way, so two changes at once run one after the other and neither writes back
/// a row the other has already changed. SQLite runs one write transaction at a time, so there the
/// lock is a plain read.
pub(crate) fn find_store_tender_for_update(
    connection: &StorageConnection,
    store_id: &str,
    id: &str,
) -> Result<TenderRow, TenderLookupError> {
    let tender = TenderRowRepository::new(connection)
        .find_one_by_id_for_update(id)?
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

/// Which of the tenders have ever been confirmed, as [`tender_ever_confirmed`] decides it for
/// one tender, in a single query.
pub fn tenders_ever_confirmed(
    connection: &StorageConnection,
    tender_ids: Vec<String>,
) -> Result<HashSet<String>, RepositoryError> {
    Ok(ActivityLogRepository::new(connection)
        .query_by_filter(
            ActivityLogFilter::new()
                .record_id(EqualFilter::equal_any(tender_ids))
                .r#type(ActivityLogType::TenderConfirmed.equal_to()),
        )?
        .into_iter()
        .filter_map(|log| log.activity_log_row.record_id)
        .collect())
}

/// The high-risk tender log events. Whether an event is high risk depends only on the event:
/// changing, replacing or deleting a supplier's quotes is high risk, and no other event is.
pub const HIGH_RISK_TENDER_LOG_TYPES: &[ActivityLogType] = &[
    ActivityLogType::TenderQuoteChanged,
    ActivityLogType::TenderQuotesReplaced,
    ActivityLogType::TenderQuoteDeleted,
];

pub fn is_high_risk_tender_log(log_type: &ActivityLogType) -> bool {
    HIGH_RISK_TENDER_LOG_TYPES.contains(log_type)
}

/// The length of a tender's contract period in whole months (spec/procurement/data.md § tender).
/// Years, where a row has them, count as 12 months each; days are left out, because months
/// can't hold them exactly. 0 or less means the period has no length.
pub fn contract_period_months(tender: &TenderRow) -> i32 {
    tender
        .contract_period_years
        .unwrap_or(0)
        .saturating_mul(12)
        .saturating_add(tender.contract_period_months.unwrap_or(0))
}

/// A log value for an optional enum column, in its stored form.
pub(crate) fn enum_text<T: AsRef<str>>(value: &Option<T>) -> Option<String> {
    value.as_ref().map(|value| value.as_ref().to_string())
}

#[cfg(test)]
mod test {
    use super::*;

    /// spec/procurement/overview/rules.md § Activity log: changing, replacing or deleting a
    /// supplier's quotes is high risk, and nothing else a tender logs is.
    #[test]
    fn only_changing_replacing_and_deleting_quotes_are_high_risk() {
        for log_type in [
            ActivityLogType::TenderQuoteChanged,
            ActivityLogType::TenderQuotesReplaced,
            ActivityLogType::TenderQuoteDeleted,
        ] {
            assert!(is_high_risk_tender_log(&log_type), "{log_type:?}");
        }
        for log_type in [
            ActivityLogType::TenderCreated,
            ActivityLogType::TenderQuotesLoaded,
            ActivityLogType::TenderQuoteEvaluated,
            ActivityLogType::TenderLineEvaluationChanged,
        ] {
            assert!(!is_high_risk_tender_log(&log_type), "{log_type:?}");
        }
        assert_eq!(HIGH_RISK_TENDER_LOG_TYPES.len(), 3);
    }
}
