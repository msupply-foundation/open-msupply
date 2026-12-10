use chrono::Utc;
use repository::{
    ActivityLogType, NumberRowType, RepositoryError, StorageConnection, TenderAdvertisingRoute,
    TenderMethod, TenderRow, TenderRowRepository, TenderSourcingType, TenderStatus, TenderTerm,
    TenderWorkflow, TransactionError,
};

use crate::{
    activity_log::activity_log_entry, hsh::is_central_server_connected_to_hsh, number::next_number,
    service_provider::ServiceContext, tender::common::can_create_tenders_in_store,
};

#[cfg(test)]
mod test;

#[derive(PartialEq, Debug)]
pub enum InsertTenderError {
    TenderAlreadyExists,
    /// The store isn't hosted by the central server.
    NotACentralServerStore,
    /// A competitive tender's method is RFQ or RFT.
    MethodRequiredForCompetitive,
    /// A direct-contracting tender has no method.
    MethodNotAllowedForDirectContracting,
    DatabaseError(RepositoryError),
}

#[derive(PartialEq, Debug, Clone, Default)]
pub struct InsertTenderInput {
    pub id: String,
    pub description: Option<String>,
    pub sourcing_type: TenderSourcingType,
    pub method: Option<TenderMethod>,
}

pub fn insert_tender(
    ctx: &ServiceContext,
    store_id: &str,
    input: InsertTenderInput,
) -> Result<TenderRow, InsertTenderError> {
    ctx.connection
        .transaction_sync(|connection| {
            validate(connection, store_id, &input)?;
            let tender = generate(connection, store_id, &ctx.user_id, input)?;
            TenderRowRepository::new(connection).upsert_one(&tender)?;

            activity_log_entry(
                ctx,
                ActivityLogType::TenderCreated,
                Some(tender.id.clone()),
                None,
                None,
            )?;

            Ok(tender)
        })
        .map_err(|error: TransactionError<InsertTenderError>| error.to_inner_error())
}

fn validate(
    connection: &StorageConnection,
    store_id: &str,
    input: &InsertTenderInput,
) -> Result<(), InsertTenderError> {
    // Any store's: a new tender's id mustn't be taken in any store
    if TenderRowRepository::new(connection)
        .find_one_by_id_any_store(&input.id)?
        .is_some()
    {
        return Err(InsertTenderError::TenderAlreadyExists);
    }
    if !can_create_tenders_in_store(connection, store_id)? {
        return Err(InsertTenderError::NotACentralServerStore);
    }
    match (input.sourcing_type, input.method) {
        (TenderSourcingType::Competitive, None) => {
            Err(InsertTenderError::MethodRequiredForCompetitive)
        }
        (TenderSourcingType::DirectContracting, Some(_)) => {
            Err(InsertTenderError::MethodNotAllowedForDirectContracting)
        }
        _ => Ok(()),
    }
}

fn generate(
    connection: &StorageConnection,
    store_id: &str,
    user_id: &str,
    InsertTenderInput {
        id,
        description,
        sourcing_type,
        method,
    }: InsertTenderInput,
) -> Result<TenderRow, RepositoryError> {
    // A direct-contracting tender starts as a one-off purchase; a competitive one has no term
    // chosen yet.
    let term = match sourcing_type {
        TenderSourcingType::DirectContracting => Some(TenderTerm::OneOff),
        TenderSourcingType::Competitive => None,
    };

    Ok(TenderRow {
        id,
        store_id: store_id.to_string(),
        tender_number: next_number(connection, &NumberRowType::Tender, store_id)?,
        status: TenderStatus::Planning,
        sourcing_type,
        advertising_route: new_tender_route(
            sourcing_type,
            is_central_server_connected_to_hsh(connection)?,
        ),
        description: description.filter(|description| !description.is_empty()),
        method,
        term,
        workflow: TenderWorkflow::Standard,
        created_datetime: Utc::now().naive_utc(),
        created_by: user_id.to_string(),
        ..Default::default()
    })
}

impl From<RepositoryError> for InsertTenderError {
    fn from(error: RepositoryError) -> Self {
        InsertTenderError::DatabaseError(error)
    }
}

/// A new tender's route (spec/procurement/sourcing/rules.md, "Advertising route"): a competitive
/// tender on a central server connected to HSH has none until the Source tab asks how it will
/// reach suppliers. Without HSH, and for direct contracting, it is sent by the user.
pub(crate) fn new_tender_route(
    sourcing_type: TenderSourcingType,
    hsh_connected: bool,
) -> Option<TenderAdvertisingRoute> {
    match sourcing_type {
        TenderSourcingType::Competitive if hsh_connected => None,
        _ => Some(TenderAdvertisingRoute::Other),
    }
}
