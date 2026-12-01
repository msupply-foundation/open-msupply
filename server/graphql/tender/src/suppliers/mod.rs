//! A tender's suppliers (spec/procurement/sourcing): the advertising route, the invited
//! suppliers and their response details.

use async_graphql::*;
use graphql_core::{
    ContextExt, pagination::PaginationInput, standard_graphql_error::validate_auth,
};
use service::auth::{Resource, ResourceAccessRequest};

pub mod advertising_route;
pub mod delete;
pub mod errors;
pub mod insert;
pub mod query;
pub mod types;
pub mod update;

#[cfg(test)]
mod tests;

use advertising_route::{
    UpdateTenderAdvertisingRouteInput, UpdateTenderAdvertisingRouteResponse,
    update_tender_advertising_route,
};
use delete::{DeleteTenderSupplierResponseWithId, delete_tender_suppliers};
use insert::{InsertTenderSuppliersInput, InsertTenderSuppliersResponse, insert_tender_suppliers};
use query::{
    TenderInvitableSupplierFilterInput, TenderInvitableSuppliersResponse, TenderSuppliersResponse,
    get_invitable_suppliers, get_tender_suppliers,
};
use update::{UpdateTenderSupplierInput, UpdateTenderSupplierResponse, update_tender_supplier};

/// Checks the user can view tenders in the store, and returns their id.
pub(crate) fn query_tender_access(ctx: &Context<'_>, store_id: &str) -> Result<String> {
    let user = validate_auth(
        ctx,
        &ResourceAccessRequest {
            resource: Resource::QueryTender,
            store_id: Some(store_id.to_string()),
            require_central_standalone: false,
        },
    )?;
    Ok(user.user_id)
}

#[derive(Default, Clone)]
pub struct TenderSupplierQueries;

#[Object]
impl TenderSupplierQueries {
    /// The tender's invited suppliers, in supplier name order, with their response details and
    /// how each responded
    pub async fn tender_suppliers(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        tender_id: String,
    ) -> Result<TenderSuppliersResponse> {
        get_tender_suppliers(ctx, &store_id, &tender_id)
    }

    /// The store's suppliers that can be invited to the tender and aren't yet, in name order:
    /// not stores, not on hold and not already invited
    pub async fn tender_invitable_suppliers(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        tender_id: String,
        page: Option<PaginationInput>,
        filter: Option<TenderInvitableSupplierFilterInput>,
    ) -> Result<TenderInvitableSuppliersResponse> {
        get_invitable_suppliers(ctx, &store_id, &tender_id, page, filter)
    }

    /// Whether the central server is connected to Health Supply Hub, so a tender can be
    /// advertised through it
    pub async fn tender_hsh_connected(&self, ctx: &Context<'_>, store_id: String) -> Result<bool> {
        query_tender_access(ctx, &store_id)?;
        let service_context = ctx.service_provider().basic_context()?;
        Ok(
            service::tender_supplier::is_central_server_connected_to_hsh(
                &service_context.connection,
            )?,
        )
    }
}

#[derive(Default, Clone)]
pub struct TenderSupplierMutations;

#[Object]
impl TenderSupplierMutations {
    /// Changes how suppliers are reached, while the tender is in Planning
    pub async fn update_tender_advertising_route(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UpdateTenderAdvertisingRouteInput,
    ) -> Result<UpdateTenderAdvertisingRouteResponse> {
        update_tender_advertising_route(ctx, &store_id, input)
    }

    /// Invites the suppliers, all of them or none
    pub async fn insert_tender_suppliers(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: InsertTenderSuppliersInput,
        #[graphql(desc = "Timezone offset, in hours, today is counted in")] timezone_offset: Option<
            i32,
        >,
    ) -> Result<InsertTenderSuppliersResponse> {
        insert_tender_suppliers(ctx, &store_id, input, timezone_offset)
    }

    /// One result per invited supplier
    pub async fn delete_tender_suppliers(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        ids: Vec<String>,
    ) -> Result<Vec<DeleteTenderSupplierResponseWithId>> {
        delete_tender_suppliers(ctx, &store_id, ids)
    }

    /// Changes an invited supplier's response details
    pub async fn update_tender_supplier(
        &self,
        ctx: &Context<'_>,
        store_id: String,
        input: UpdateTenderSupplierInput,
        #[graphql(desc = "Timezone offset, in hours, today is counted in")] timezone_offset: Option<
            i32,
        >,
    ) -> Result<UpdateTenderSupplierResponse> {
        update_tender_supplier(ctx, &store_id, input, timezone_offset)
    }
}
