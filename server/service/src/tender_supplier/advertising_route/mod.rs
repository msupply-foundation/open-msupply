use repository::{
    ActivityLogType, EqualFilter, RepositoryError, TenderAdvertisingRoute, TenderRow,
    TenderRowRepository, TenderStatus, TenderSupplierAddedBy, TenderSupplierFilter,
    TenderSupplierRepository, TransactionError,
};
use serde::Serialize;

use crate::{
    activity_log::activity_log_entry_with_diff,
    service_provider::ServiceContext,
    tender::common::{TenderLookupError, find_store_tender_for_update},
    tender_supplier::delete::{DeleteTenderSupplierError, delete_tender_supplier},
};

#[cfg(test)]
mod test;

#[derive(PartialEq, Debug, Clone)]
pub struct UpdateTenderAdvertisingRouteInput {
    pub tender_id: String,
    pub advertising_route: TenderAdvertisingRoute,
    /// Whether the user is a procurement approver (the "confirm tenders" ability), who alone can
    /// take a tender off HSH
    pub is_approver: bool,
}

#[derive(PartialEq, Debug)]
pub enum UpdateTenderAdvertisingRouteError {
    TenderDoesNotExist,
    NotThisStoreTender,
    /// The route changes only until the tender is sent: in Planning, or Confirmed and not yet
    /// uploaded to HSH.
    RouteLocked,
    /// HSH can be chosen only when the central server is connected to HSH.
    NotConnectedToHsh,
    /// Only a procurement approver can take a tender off HSH.
    OnlyApproverCanLeaveHsh,
    UpdatedRecordNotFound,
    DatabaseError(RepositoryError),
}

/// Whether the central server is connected to Health Supply Hub. A new tender's route is HSH
/// when it is, and choosing HSH is rejected when it isn't. How it is connected is
/// spec/procurement/hsh/'s.
pub use crate::hsh::is_central_server_connected_to_hsh;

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
            advertising_route: tender
                .advertising_route
                .map(|route| route.as_ref().to_string())
                .unwrap_or_default(),
        }
    }
}

/// Whether the route can still change: until the tender is sent. A tender uploaded to HSH is
/// held there, even while it is still Confirmed because publishing it hasn't finished.
pub fn route_can_change(tender: &TenderRow) -> bool {
    matches!(
        tender.status,
        TenderStatus::Planning | TenderStatus::Confirmed
    ) && tender.hsh_uploaded_datetime.is_none()
}

/// Chooses or changes how suppliers are reached (spec/procurement/sourcing/rules.md,
/// "Advertising route"). Choosing the route the tender already has changes nothing and logs
/// nothing. Choosing HSH removes the suppliers a user invited, as suppliers are invited on HSH.
pub fn update_tender_advertising_route(
    ctx: &ServiceContext,
    store_id: &str,
    input: UpdateTenderAdvertisingRouteInput,
) -> Result<TenderRow, UpdateTenderAdvertisingRouteError> {
    ctx.connection
        .transaction_sync(|connection| {
            let tender = find_store_tender_for_update(connection, store_id, &input.tender_id)?;
            if !route_can_change(&tender) {
                return Err(UpdateTenderAdvertisingRouteError::RouteLocked);
            }
            if tender.advertising_route == Some(input.advertising_route) {
                return Ok(tender);
            }
            if input.advertising_route == TenderAdvertisingRoute::Hsh
                && !is_central_server_connected_to_hsh(connection)?
            {
                return Err(UpdateTenderAdvertisingRouteError::NotConnectedToHsh);
            }
            if tender.advertising_route == Some(TenderAdvertisingRoute::Hsh) && !input.is_approver {
                return Err(UpdateTenderAdvertisingRouteError::OnlyApproverCanLeaveHsh);
            }

            if input.advertising_route == TenderAdvertisingRoute::Hsh {
                remove_suppliers_invited_by_hand(ctx, store_id, &tender.id)?;
            }

            let updated = TenderRow {
                advertising_route: Some(input.advertising_route),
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

/// On HSH, suppliers are invited on HSH, so the ones a user invited here are removed, each logged
/// as removed. Before the tender is sent none has quotes, so each can be removed.
fn remove_suppliers_invited_by_hand(
    ctx: &ServiceContext,
    store_id: &str,
    tender_id: &str,
) -> Result<(), UpdateTenderAdvertisingRouteError> {
    let invited = TenderSupplierRepository::new(&ctx.connection).query_by_filter(
        TenderSupplierFilter::new().tender_id(EqualFilter::equal_to(tender_id.to_string())),
    )?;
    for supplier in invited {
        if supplier.added_by != TenderSupplierAddedBy::User {
            continue;
        }
        delete_tender_supplier(ctx, store_id, &supplier.id).map_err(|error| match error {
            DeleteTenderSupplierError::DatabaseError(error) => error,
            other => {
                RepositoryError::as_db_error("Removing an invited supplier", format!("{other:?}"))
            }
        })?;
    }
    Ok(())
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
