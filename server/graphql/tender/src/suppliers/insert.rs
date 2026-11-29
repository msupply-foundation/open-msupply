use std::collections::HashSet;

use async_graphql::*;
use graphql_core::{
    ContextExt,
    simple_generic_errors::{RecordAlreadyExist, RecordBelongsToAnotherStore, RecordNotFound},
    standard_graphql_error::StandardGraphqlError::InternalError,
};
use service::{
    tender::today_in_time_zone,
    tender_supplier::{
        InsertTenderSupplier, InsertTenderSuppliersError as ServiceError,
        InsertTenderSuppliersInput as ServiceInput,
    },
};

use super::{
    errors::{NotASupplierOfStore, SupplierAlreadyInvited, SupplierIsAStore, SupplierIsOnHold},
    query::tender_suppliers_with_details,
    types::TenderSupplierConnector,
};
use crate::{
    errors::{SuppliersInvitedOnHsh, TenderIsFinalised, TooManySuppliersForDirectContracting},
    mutations::mutate_tender_context,
    queries::parse_time_zone,
};

#[derive(InputObject)]
pub struct InsertTenderSupplierInput {
    /// The new invited supplier's id
    pub id: String,
    /// The supplier's name id
    pub name_id: String,
}

#[derive(InputObject)]
pub struct InsertTenderSuppliersInput {
    pub tender_id: String,
    pub suppliers: Vec<InsertTenderSupplierInput>,
}

#[derive(Interface)]
#[graphql(field(name = "description", ty = "&str"))]
pub enum InsertTenderSuppliersErrorInterface {
    RecordNotFound(RecordNotFound),
    RecordBelongsToAnotherStore(RecordBelongsToAnotherStore),
    RecordAlreadyExist(RecordAlreadyExist),
    TenderIsFinalised(TenderIsFinalised),
    SuppliersInvitedOnHsh(SuppliersInvitedOnHsh),
    NotASupplierOfStore(NotASupplierOfStore),
    SupplierIsAStore(SupplierIsAStore),
    SupplierIsOnHold(SupplierIsOnHold),
    SupplierAlreadyInvited(SupplierAlreadyInvited),
    TooManySuppliersForDirectContracting(TooManySuppliersForDirectContracting),
}

#[derive(SimpleObject)]
pub struct InsertTenderSuppliersError {
    pub error: InsertTenderSuppliersErrorInterface,
}

/// The invited suppliers, or why none was invited
#[derive(Union)]
pub enum InsertTenderSuppliersResponse {
    Error(InsertTenderSuppliersError),
    Response(TenderSupplierConnector),
}

pub fn insert_tender_suppliers(
    ctx: &Context<'_>,
    store_id: &str,
    input: InsertTenderSuppliersInput,
    timezone_offset: Option<i32>,
) -> Result<InsertTenderSuppliersResponse> {
    let today = today_in_time_zone(&parse_time_zone(timezone_offset)?);
    let service_context = mutate_tender_context(ctx, store_id)?;
    let service = &ctx.service_provider().tender_supplier_service;
    let tender_id = input.tender_id.clone();
    let result = service.insert_tender_suppliers(
        &service_context,
        store_id,
        ServiceInput {
            tender_id: input.tender_id,
            suppliers: input
                .suppliers
                .into_iter()
                .map(|supplier| InsertTenderSupplier {
                    id: supplier.id,
                    name_id: supplier.name_id,
                })
                .collect(),
        },
        today,
    );

    let inserted: HashSet<String> = match result {
        Ok(rows) => rows.into_iter().map(|row| row.id).collect(),
        Err(error) => {
            return Ok(InsertTenderSuppliersResponse::Error(
                InsertTenderSuppliersError {
                    error: map_error(error)?,
                },
            ));
        }
    };
    let suppliers = tender_suppliers_with_details(ctx, &service_context, store_id, &tender_id)?
        .into_iter()
        .filter(|supplier| inserted.contains(&supplier.tender_supplier.id))
        .collect();
    Ok(InsertTenderSuppliersResponse::Response(
        TenderSupplierConnector::from_domain(suppliers),
    ))
}

fn map_error(error: ServiceError) -> Result<InsertTenderSuppliersErrorInterface> {
    use InsertTenderSuppliersErrorInterface as Interface;
    let formatted_error = format!("{error:#?}");

    let structured = match error {
        ServiceError::TenderDoesNotExist => Interface::RecordNotFound(RecordNotFound),
        ServiceError::NotThisStoreTender => {
            Interface::RecordBelongsToAnotherStore(RecordBelongsToAnotherStore)
        }
        ServiceError::TenderSupplierAlreadyExists(_) => {
            Interface::RecordAlreadyExist(RecordAlreadyExist)
        }
        ServiceError::TenderIsFinalised => Interface::TenderIsFinalised(TenderIsFinalised),
        ServiceError::TenderAdvertisedThroughHsh => {
            Interface::SuppliersInvitedOnHsh(SuppliersInvitedOnHsh)
        }
        ServiceError::NotASupplierOfStore(name_id) => {
            Interface::NotASupplierOfStore(NotASupplierOfStore(name_id))
        }
        ServiceError::SupplierIsAStore(name_id) => {
            Interface::SupplierIsAStore(SupplierIsAStore(name_id))
        }
        ServiceError::SupplierIsOnHold(name_id) => {
            Interface::SupplierIsOnHold(SupplierIsOnHold(name_id))
        }
        ServiceError::SupplierAlreadyInvited(name_id) => {
            Interface::SupplierAlreadyInvited(SupplierAlreadyInvited(name_id))
        }
        ServiceError::TooManySuppliersForDirectContracting => {
            Interface::TooManySuppliersForDirectContracting(TooManySuppliersForDirectContracting)
        }
        ServiceError::DatabaseError(_) => {
            return Err(InternalError(formatted_error).extend());
        }
    };

    Ok(structured)
}
