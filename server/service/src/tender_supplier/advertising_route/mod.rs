use repository::{
    ActivityLogType, EqualFilter, RepositoryError, TenderAdvertisingRoute, TenderRow,
    TenderRowRepository, TenderSourcingType, TenderStatus, TenderSupplierAddedBy,
    TenderSupplierFilter, TenderSupplierRepository, TransactionError,
};
use serde::Serialize;

use super::delete::{DeleteTenderSupplierError, delete_tender_supplier};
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
    /// Whether the user can confirm tenders in the store, as a procurement approver can: only
    /// they can take a tender off HSH.
    pub user_can_confirm: bool,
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
    /// A supplier has been sent the tender (its date sent is recorded), so it can't be moved
    /// onto HSH, which would remove that supplier with its dates, reference and documents.
    TenderSentToSupplier,
    /// A direct-contracting tender is always sent by the user, to its one supplier.
    DirectContractingIsSentByUser,
    /// Only a user who can confirm tenders takes a tender off HSH.
    OnlyApproverCanLeaveHsh,
    UpdatedRecordNotFound,
    DatabaseError(RepositoryError),
}

/// Whether the central server is connected to Health Supply Hub. On a connected server a new
/// competitive tender starts with no route, and choosing HSH is rejected when it isn't connected.
/// How it is connected is spec/procurement/hsh/'s.
pub use crate::hsh::is_central_server_connected_to_hsh;

/// The route as a "advertising route changed" log entry holds it, keyed by the kebab-case name
/// of its `label.*` translation key, as the plan details' entries are.
/// A blank route is logged as blank.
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

/// Whether the route can still change: until the tender is sent. Once an upload to HSH has
/// started the tender is held there, as part of it may be on HSH, even while it is still
/// Confirmed because the upload or publishing it hasn't finished.
pub fn route_can_change(tender: &TenderRow) -> bool {
    matches!(
        tender.status,
        TenderStatus::Planning | TenderStatus::Confirmed
    ) && !tender.hsh_upload_started()
}

/// Chooses or changes how suppliers are reached (spec/procurement/sourcing/rules.md,
/// "Advertising route"). Choosing the route the tender already has changes nothing and logs
/// nothing. Moving a tender onto HSH removes the suppliers a user invited, as suppliers are
/// invited on HSH; each removal is logged as removing a supplier is.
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
            if input.advertising_route == TenderAdvertisingRoute::Hsh {
                if tender.sourcing_type == TenderSourcingType::DirectContracting {
                    return Err(UpdateTenderAdvertisingRouteError::DirectContractingIsSentByUser);
                }
                if !is_central_server_connected_to_hsh(connection)? {
                    return Err(UpdateTenderAdvertisingRouteError::NotConnectedToHsh);
                }
                if any_supplier_sent(connection, &tender.id)? {
                    return Err(UpdateTenderAdvertisingRouteError::TenderSentToSupplier);
                }
            }
            if tender.advertising_route == Some(TenderAdvertisingRoute::Hsh)
                && !input.user_can_confirm
            {
                return Err(UpdateTenderAdvertisingRouteError::OnlyApproverCanLeaveHsh);
            }

            if input.advertising_route == TenderAdvertisingRoute::Hsh {
                remove_suppliers_invited_by_users(ctx, store_id, &tender.id)?;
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

/// Whether any invited supplier has been sent the tender: its date sent is recorded, as it can
/// be at Confirmed before the tender is marked as sent.
fn any_supplier_sent(
    connection: &repository::StorageConnection,
    tender_id: &str,
) -> Result<bool, RepositoryError> {
    Ok(TenderSupplierRepository::new(connection)
        .query_by_filter(
            TenderSupplierFilter::new().tender_id(EqualFilter::equal_to(tender_id.to_string())),
        )?
        .iter()
        .any(|supplier| supplier.date_sent.is_some()))
}

/// The tender isn't sent yet, so its suppliers have no quotes and each one a user invited can be
/// removed.
fn remove_suppliers_invited_by_users(
    ctx: &ServiceContext,
    store_id: &str,
    tender_id: &str,
) -> Result<(), UpdateTenderAdvertisingRouteError> {
    let suppliers = TenderSupplierRepository::new(&ctx.connection).query_by_filter(
        TenderSupplierFilter::new().tender_id(EqualFilter::equal_to(tender_id.to_string())),
    )?;
    for supplier in suppliers
        .into_iter()
        .filter(|supplier| supplier.added_by == TenderSupplierAddedBy::User)
    {
        delete_tender_supplier(ctx, store_id, &supplier.id).map_err(|error| match error {
            DeleteTenderSupplierError::DatabaseError(error) => error.into(),
            error => {
                UpdateTenderAdvertisingRouteError::DatabaseError(RepositoryError::as_db_error(
                    "Couldn't remove an invited supplier",
                    format!("{error:?}"),
                ))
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
