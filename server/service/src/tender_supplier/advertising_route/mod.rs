use repository::{
    ActivityLogType, RepositoryError, TenderAdvertisingRoute, TenderRow, TenderRowRepository,
    TenderStatus, TransactionError,
};
use serde::Serialize;

use crate::{
    activity_log::activity_log_entry_with_diff,
    service_provider::ServiceContext,
    tender::common::{TenderLookupError, find_store_tender_for_update},
};

#[cfg(test)]
mod test;

#[derive(PartialEq, Debug, Clone)]
pub struct UpdateTenderAdvertisingRouteInput {
    pub tender_id: String,
    pub advertising_route: TenderAdvertisingRoute,
}

#[derive(PartialEq, Debug)]
pub enum UpdateTenderAdvertisingRouteError {
    TenderDoesNotExist,
    NotThisStoreTender,
    /// The route changes only while the tender is in Planning.
    TenderNotInPlanning,
    /// HSH can be chosen only when the central server is connected to HSH.
    NotConnectedToHsh,
    UpdatedRecordNotFound,
    DatabaseError(RepositoryError),
}

/// Whether the central server is connected to Health Supply Hub. A new tender's route is HSH
/// when it is, and choosing HSH is rejected when it isn't.
// TO-DO: answer from the HSH connection once spec/procurement/hsh/ defines it; nothing does yet,
// so the server is never connected. `tender/insert` then calls this to give a new tender the HSH
// route, in place of always Other.
pub fn is_central_server_connected_to_hsh() -> bool {
    false
}

/// The route as a "advertising route changed" log entry holds it, keyed by the kebab-case name
/// of its `label.*` translation key, as the plan details' entries are.
#[derive(Serialize)]
#[serde(rename_all = "kebab-case")]
struct AdvertisingRouteLog {
    advertising_route: String,
}

impl From<&TenderRow> for AdvertisingRouteLog {
    fn from(tender: &TenderRow) -> Self {
        AdvertisingRouteLog {
            advertising_route: tender.advertising_route.as_ref().to_string(),
        }
    }
}

/// Changes how suppliers are reached (spec/procurement/sourcing/rules.md, "Advertising route").
/// Choosing the route the tender already has changes nothing and logs nothing.
pub fn update_tender_advertising_route(
    ctx: &ServiceContext,
    store_id: &str,
    input: UpdateTenderAdvertisingRouteInput,
) -> Result<TenderRow, UpdateTenderAdvertisingRouteError> {
    ctx.connection
        .transaction_sync(|connection| {
            let tender = find_store_tender_for_update(connection, store_id, &input.tender_id)?;
            if tender.status != TenderStatus::Planning {
                return Err(UpdateTenderAdvertisingRouteError::TenderNotInPlanning);
            }
            if tender.advertising_route == input.advertising_route {
                return Ok(tender);
            }
            if input.advertising_route == TenderAdvertisingRoute::Hsh
                && !is_central_server_connected_to_hsh()
            {
                return Err(UpdateTenderAdvertisingRouteError::NotConnectedToHsh);
            }

            let updated = TenderRow {
                advertising_route: input.advertising_route,
                ..tender.clone()
            };
            let repository = TenderRowRepository::new(connection);
            repository.upsert_one(&updated)?;

            activity_log_entry_with_diff(
                ctx,
                ActivityLogType::TenderAdvertisingRouteChanged,
                Some(updated.id.clone()),
                Some(&AdvertisingRouteLog::from(&tender)),
                &AdvertisingRouteLog::from(&updated),
            )?;

            repository
                .find_one_by_id(&updated.id)?
                .ok_or(UpdateTenderAdvertisingRouteError::UpdatedRecordNotFound)
        })
        .map_err(
            |error: TransactionError<UpdateTenderAdvertisingRouteError>| error.to_inner_error(),
        )
}

impl From<RepositoryError> for UpdateTenderAdvertisingRouteError {
    fn from(error: RepositoryError) -> Self {
        UpdateTenderAdvertisingRouteError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for UpdateTenderAdvertisingRouteError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            TenderLookupError::DoesNotExist => {
                UpdateTenderAdvertisingRouteError::TenderDoesNotExist
            }
            TenderLookupError::NotThisStore => {
                UpdateTenderAdvertisingRouteError::NotThisStoreTender
            }
            TenderLookupError::DatabaseError(error) => {
                UpdateTenderAdvertisingRouteError::DatabaseError(error)
            }
        }
    }
}
