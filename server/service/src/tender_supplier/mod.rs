//! A tender's suppliers: who is invited to quote (spec/procurement/sourcing). The tender's
//! advertising route is here too, as it decides how suppliers are reached.

use chrono::NaiveDate;
use repository::{Name, PaginationOption, TenderRow, TenderStatus, TenderSupplierRow};

use crate::{InputWithResult, ListResult, service_provider::ServiceContext};

pub mod advertising_route;
mod common;
pub mod delete;
pub mod insert;
pub mod query;
pub mod update;

#[cfg(test)]
pub(crate) mod test_util;

pub use advertising_route::{
    UpdateTenderAdvertisingRouteError, UpdateTenderAdvertisingRouteInput,
    is_central_server_connected_to_hsh,
};
pub use delete::DeleteTenderSupplierError;
pub use insert::{InsertTenderSupplier, InsertTenderSuppliersError, InsertTenderSuppliersInput};
pub use query::{
    GetInvitableSuppliersError, GetTenderSuppliersError, InvitableSupplierFilter,
    TenderSupplierCounts, TenderSupplierWithDetails,
};
pub use update::{UpdateTenderSupplierError, UpdateTenderSupplierInput};

pub trait TenderSupplierServiceTrait: Sync + Send {
    fn update_tender_advertising_route(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: UpdateTenderAdvertisingRouteInput,
    ) -> Result<TenderRow, UpdateTenderAdvertisingRouteError> {
        advertising_route::update_tender_advertising_route(ctx, store_id, input)
    }

    /// `today` is the user's day: a supplier invited once the tender is Advertised is sent the
    /// tender on it.
    fn insert_tender_suppliers(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: InsertTenderSuppliersInput,
        today: NaiveDate,
    ) -> Result<Vec<TenderSupplierRow>, InsertTenderSuppliersError> {
        insert::insert_tender_suppliers(ctx, store_id, input, today)
    }

    fn delete_tender_suppliers(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        ids: Vec<String>,
    ) -> Vec<InputWithResult<String, Result<String, DeleteTenderSupplierError>>> {
        delete::delete_tender_suppliers(ctx, store_id, ids)
    }

    /// `today` is the user's day: no date can be later than it.
    fn update_tender_supplier(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        input: UpdateTenderSupplierInput,
        today: NaiveDate,
    ) -> Result<TenderSupplierRow, UpdateTenderSupplierError> {
        update::update_tender_supplier(ctx, store_id, input, today)
    }

    fn get_tender_suppliers(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        tender_id: &str,
    ) -> Result<Vec<TenderSupplierWithDetails>, GetTenderSuppliersError> {
        query::get_tender_suppliers(ctx, store_id, tender_id)
    }

    fn get_invitable_suppliers(
        &self,
        ctx: &ServiceContext,
        store_id: &str,
        tender_id: &str,
        pagination: Option<PaginationOption>,
        filter: InvitableSupplierFilter,
    ) -> Result<ListResult<Name>, GetInvitableSuppliersError> {
        query::get_invitable_suppliers(ctx, store_id, tender_id, pagination, filter)
    }
}

pub struct TenderSupplierService;
impl TenderSupplierServiceTrait for TenderSupplierService {}

/// Suppliers can be invited and removed, and their response details changed, at every status
/// until the tender is Finalised (spec/procurement/sourcing/rules.md, "Editing by status").
pub(crate) fn suppliers_locked(tender: &TenderRow) -> bool {
    tender.status == TenderStatus::Finalised
}
