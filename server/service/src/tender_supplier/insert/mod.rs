use std::collections::HashSet;

use chrono::NaiveDate;
use repository::{
    ActivityLogType, EqualFilter, NameFilter, NameRepository, RepositoryError, StorageConnection,
    TenderAdvertisingRoute, TenderRow, TenderSourcingType, TenderStatus, TenderSupplierAddedBy,
    TenderSupplierFilter, TenderSupplierRepository, TenderSupplierRow, TenderSupplierRowRepository,
    TransactionError,
};

use super::{common::SupplierLog, suppliers_locked};
use crate::{
    activity_log::activity_log_entry,
    service_provider::ServiceContext,
    tender::common::{TenderLookupError, find_store_tender},
};

#[cfg(test)]
mod test;

/// One supplier to invite: the new invited supplier's id and the supplier's name id.
#[derive(PartialEq, Debug, Clone)]
pub struct InsertTenderSupplier {
    pub id: String,
    pub name_id: String,
}

#[derive(PartialEq, Debug, Clone)]
pub struct InsertTenderSuppliersInput {
    pub tender_id: String,
    pub suppliers: Vec<InsertTenderSupplier>,
}

/// Why the suppliers can't be invited. A rejection about one supplier names it by its name id.
#[derive(PartialEq, Debug)]
pub enum InsertTenderSuppliersError {
    TenderDoesNotExist,
    /// Nothing on a finalised tender can change.
    TenderIsFinalised,
    /// On the Health Supply Hub route suppliers are invited on HSH, and HSH adds them as they
    /// respond there.
    TenderAdvertisedThroughHsh,
    /// An invited supplier already has the id, or two suppliers in the request share it.
    TenderSupplierAlreadyExists(String),
    /// The name isn't a supplier of the tender's store, or doesn't exist.
    NotASupplierOfStore(String),
    /// The supplier is itself a store: purchase orders go only to external suppliers.
    SupplierIsAStore(String),
    SupplierIsOnHold(String),
    /// The supplier is already invited to the tender, or named twice in the request.
    SupplierAlreadyInvited(String),
    /// A direct-contracting tender invites one supplier.
    TooManySuppliersForDirectContracting,
    DatabaseError(RepositoryError),
}

/// Invites the suppliers, all of them or none (spec/procurement/sourcing/rules.md, "Inviting
/// suppliers"). Each is recorded as added by a user and logged on its own. A supplier invited
/// once the tender is Advertised is given `today` as its date sent.
pub fn insert_tender_suppliers(
    ctx: &ServiceContext,
    store_id: &str,
    input: InsertTenderSuppliersInput,
    today: NaiveDate,
) -> Result<Vec<TenderSupplierRow>, InsertTenderSuppliersError> {
    ctx.connection
        .transaction_sync(|connection| {
            let tender = find_store_tender(connection, store_id, &input.tender_id)?;
            let names = validate(connection, store_id, &tender, &input)?;

            let date_sent = sent_from_status(tender.status).then_some(today);
            let repository = TenderSupplierRowRepository::new(connection);
            let mut inserted = Vec::new();
            for (supplier, name) in input.suppliers.iter().zip(names) {
                let row = TenderSupplierRow {
                    id: supplier.id.clone(),
                    tender_id: tender.id.clone(),
                    supplier_name_id: supplier.name_id.clone(),
                    added_by: TenderSupplierAddedBy::User,
                    date_sent,
                    ..Default::default()
                };
                repository.upsert_one(&row)?;
                activity_log_entry(
                    ctx,
                    ActivityLogType::TenderSupplierAdded,
                    Some(tender.id.clone()),
                    None,
                    Some(SupplierLog { supplier: &name }.to_json()),
                )?;
                inserted.push(
                    repository
                        // Any store's read: the supplier just added to the store's tender
                        .find_one_by_id_any_store(&row.id)?
                        .ok_or(RepositoryError::NotFound)?,
                );
            }
            Ok(inserted)
        })
        .map_err(|error: TransactionError<InsertTenderSuppliersError>| error.to_inner_error())
}

/// Whether the tender has been sent to suppliers: from Advertised on.
fn sent_from_status(status: TenderStatus) -> bool {
    !matches!(status, TenderStatus::Planning | TenderStatus::Confirmed)
}

/// Checks every supplier can be invited, and returns each one's name in input order.
fn validate(
    connection: &StorageConnection,
    store_id: &str,
    tender: &TenderRow,
    input: &InsertTenderSuppliersInput,
) -> Result<Vec<String>, InsertTenderSuppliersError> {
    use InsertTenderSuppliersError as Error;

    if suppliers_locked(tender) {
        return Err(Error::TenderIsFinalised);
    }
    if tender.advertising_route == Some(TenderAdvertisingRoute::Hsh) {
        return Err(Error::TenderAdvertisedThroughHsh);
    }

    let row_repository = TenderSupplierRowRepository::new(connection);
    let invited: HashSet<String> = TenderSupplierRepository::new(connection)
        .query_by_filter(
            TenderSupplierFilter::new().tender_id(EqualFilter::equal_to(tender.id.clone())),
        )?
        .into_iter()
        .map(|supplier| supplier.supplier_name_id)
        .collect();

    let mut requested = HashSet::new();
    let mut requested_ids = HashSet::new();
    let mut names = Vec::new();
    for supplier in &input.suppliers {
        // Any store's: a new invitation's id mustn't be taken in any store. An id repeated in
        // the request would overwrite the first row and log both invitations.
        if row_repository
            .find_one_by_id_any_store(&supplier.id)?
            .is_some()
            || !requested_ids.insert(supplier.id.as_str())
        {
            return Err(Error::TenderSupplierAlreadyExists(supplier.id.clone()));
        }
        // A supplier of the store is a name visible in it and marked as its supplier.
        let name = NameRepository::new(connection)
            .query_one(
                store_id,
                NameFilter::new()
                    .id(EqualFilter::equal_to(supplier.name_id.clone()))
                    .is_visible(true)
                    .match_is_supplier(true),
            )?
            .ok_or_else(|| Error::NotASupplierOfStore(supplier.name_id.clone()))?;
        if name.store_row.is_some() {
            return Err(Error::SupplierIsAStore(supplier.name_id.clone()));
        }
        if name.name_row.on_hold {
            return Err(Error::SupplierIsOnHold(supplier.name_id.clone()));
        }
        if invited.contains(&supplier.name_id) || !requested.insert(supplier.name_id.clone()) {
            return Err(Error::SupplierAlreadyInvited(supplier.name_id.clone()));
        }
        names.push(name.name_row.name);
    }

    if tender.sourcing_type == TenderSourcingType::DirectContracting
        && invited.len() + input.suppliers.len() > 1
    {
        return Err(Error::TooManySuppliersForDirectContracting);
    }

    Ok(names)
}

impl From<RepositoryError> for InsertTenderSuppliersError {
    fn from(error: RepositoryError) -> Self {
        InsertTenderSuppliersError::DatabaseError(error)
    }
}

impl From<TenderLookupError> for InsertTenderSuppliersError {
    fn from(error: TenderLookupError) -> Self {
        match error {
            TenderLookupError::DoesNotExist => InsertTenderSuppliersError::TenderDoesNotExist,
            TenderLookupError::DatabaseError(error) => {
                InsertTenderSuppliersError::DatabaseError(error)
            }
        }
    }
}
