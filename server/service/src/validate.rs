//! Shared checks for service validation.
//!
//! A record a request names by id is read within the request's store, through its row
//! repository's store-scoped lookup, e.g.
//! `LocationRowRepository::new(connection).find_one_by_id(store_id, id)?` followed by
//! `.ok_or(LocationDoesNotExist)?`. Another store's record reads as not found: the request
//! gets the module's "does not exist" error, so the answer says nothing about other stores'
//! records. Equipment has its own rule, read with
//! `AssetRowRepository::find_one_by_id(asset_store_access(store_id), id)`: equipment with no
//! store is usable from any store, and on the central server so is every store's.
//! A query repository read that filters on the record's own store is store-scoped the same
//! way, e.g. the stock-out line's `check_batch_exists`, which needs the stock line's item too.
//!
//! Those repositories read across stores only with `find_one_by_id_any_store` (and
//! `find_many_by_id_any_store`). Call those from sync, transfer processors, loaders and
//! migrations, or with a comment saying why.
//!
//! Record kinds without a store-scoped lookup yet follow the older shape:
//! - `check_<record>_in_store(connection, store_id, id)` loads the record by id and
//!   answers whether it exists in that store, e.g. `crate::check_location_in_store`.
//! - `check_<record>_store(&row, store_id)` checks a row that's already loaded, e.g.
//!   `invoice::validate::check_invoice_store`.
//!   [`check_store_id_matches`] compares two store ids.
//!
//! A `check_<record>_exists(id, connection)` check (e.g.
//! `asset::validate::check_asset_exists`) only looks the record up and doesn't check its
//! store.

use chrono::{NaiveDate, Utc};
use repository::{
    EqualFilter, Name, NameFilter, NameRepository, Patient, PatientFilter, PatientRepository,
    RepositoryError, StorageConnection, StoreRowRepository, StringFilter,
    property::{PropertyFilter, PropertyRepository},
};

/// Whether two store ids are the same store, e.g. a loaded row's and the request's.
pub fn check_store_id_matches(store_id_a: &str, store_id_b: &str) -> bool {
    store_id_a == store_id_b
}

pub fn check_date_is_not_in_future(date: &NaiveDate) -> bool {
    date <= &Utc::now().naive_utc().date()
}

pub fn check_store_exists(
    connection: &StorageConnection,
    store_id: &str,
) -> Result<bool, RepositoryError> {
    Ok(StoreRowRepository::new(connection)
        .find_one_by_id(store_id)?
        .is_some())
}

pub enum OtherPartyErrors {
    OtherPartyDoesNotExist,
    OtherPartyNotVisible,
    TypeMismatched,
    DatabaseError(RepositoryError),
}

#[derive(PartialEq)]
pub enum CheckOtherPartyType {
    Customer,
    Supplier,
    Manufacturer,
    Donor,
    Patient,
}

pub fn get_other_party(
    connection: &StorageConnection,
    store_id: &str,
    other_party_id: &str,
) -> Result<Option<Name>, RepositoryError> {
    let mut results = NameRepository::new(connection).query_by_filter(
        store_id,
        NameFilter::new().id(EqualFilter::equal_to(other_party_id.to_string())),
    )?;

    if results.is_empty() {
        return Ok(None);
    }

    // If names have been merged, there could be multiple results, if so we need to return the one with the name_store_join if it exists
    // Revist this code in https://github.com/msupply-foundation/open-msupply/issues/9824
    let name_with_join = results
        .iter()
        .find(|name| name.name_store_join_row.is_some());

    if let Some(name) = name_with_join {
        return Ok(Some(name.to_owned()));
    }

    Ok(results.pop())
}

pub fn check_patient_exists(
    connection: &StorageConnection,
    patient_id: &str,
) -> Result<Option<Patient>, RepositoryError> {
    PatientRepository::new(connection).query_one(
        PatientFilter::new().id(EqualFilter::equal_to(patient_id.to_string())),
        None,
    )
}

pub fn check_other_party(
    connection: &StorageConnection,
    store_id: &str,
    other_party_id: &str,
    other_party_type: CheckOtherPartyType,
) -> Result<Name, OtherPartyErrors> {
    if other_party_type == CheckOtherPartyType::Patient {
        let patient = check_patient_exists(connection, other_party_id)?
            .ok_or(OtherPartyErrors::OtherPartyDoesNotExist)?;

        return Ok(Name {
            name_row: patient,
            name_store_join_row: None,
            store_row: None,
            properties: None,
        });
    }

    let other_party = get_other_party(connection, store_id, other_party_id)?
        .ok_or(OtherPartyErrors::OtherPartyDoesNotExist)?;

    // is_manufacturer/is_donor are flags on name_row itself, so they are well-defined even for
    // names with no name_store_join - check them before visibility, so that callers which allow
    // invisible names (by ignoring OtherPartyNotVisible) still get the type check
    match other_party_type {
        CheckOtherPartyType::Manufacturer => {
            if !other_party.is_manufacturer() {
                return Err(OtherPartyErrors::TypeMismatched);
            }
        }
        CheckOtherPartyType::Donor => {
            if !other_party.is_donor() {
                return Err(OtherPartyErrors::TypeMismatched);
            }
        }
        _ => {}
    };

    if !other_party.is_visible() {
        return Err(OtherPartyErrors::OtherPartyNotVisible);
    }

    // is_customer/is_supplier come from name_store_join, so they can only be checked for
    // visible names
    match other_party_type {
        CheckOtherPartyType::Customer => {
            if !other_party.is_customer() {
                return Err(OtherPartyErrors::TypeMismatched);
            }
        }
        CheckOtherPartyType::Supplier => {
            if !other_party.is_supplier() {
                return Err(OtherPartyErrors::TypeMismatched);
            }
        }
        // Already handled above
        CheckOtherPartyType::Manufacturer
        | CheckOtherPartyType::Donor
        | CheckOtherPartyType::Patient => {}
    };

    Ok(other_party)
}

/// Whether the other party is a store that has been disabled. Reads the store
/// directly rather than through the name query: that also joins each name to its
/// name_store_join, which on SQLite builds every name visible in the store first,
/// and this check runs for every line of a batch (#1355). A store's disabled state
/// doesn't depend on who asks, so the asking store isn't needed.
pub fn check_other_party_store_is_disabled(
    connection: &StorageConnection,
    _store_id: &str,
    other_party_id: &str,
) -> Result<bool, RepositoryError> {
    Ok(StoreRowRepository::new(connection)
        .find_one_by_name_id(other_party_id)?
        .is_some_and(|store| store.is_disabled))
}

pub fn check_property_key_does_not_exist(
    connection: &StorageConnection,
    key: &str,
    property_id: &str,
) -> Result<bool, RepositoryError> {
    let filter = PropertyFilter::new()
        .key(StringFilter::equal_to(key))
        .id(EqualFilter::not_equal_to(property_id.to_string()));

    let found = PropertyRepository::new(connection).query_by_filter(filter)?;

    Ok(found.is_empty())
}

impl From<RepositoryError> for OtherPartyErrors {
    fn from(error: RepositoryError) -> Self {
        Self::DatabaseError(error)
    }
}

#[cfg(test)]
mod test {
    use repository::{
        StoreRow, StoreRowRepository,
        mock::{MockDataInserts, mock_name_a, mock_name_store_b, mock_store_a, mock_store_b},
        test_db::setup_all,
    };

    use super::check_other_party_store_is_disabled;

    #[actix_rt::test]
    async fn other_party_store_is_disabled() {
        let (_, connection, _, _) =
            setup_all("other_party_store_is_disabled", MockDataInserts::all()).await;
        let is_disabled = |other_party_id: &str| {
            check_other_party_store_is_disabled(&connection, &mock_store_a().id, other_party_id)
                .unwrap()
        };

        assert!(!is_disabled(&mock_name_store_b().id));
        // A name that isn't a store, and one that doesn't exist
        assert!(!is_disabled(&mock_name_a().id));
        assert!(!is_disabled("unknown_name"));

        StoreRowRepository::new(&connection)
            .upsert_one(&StoreRow {
                is_disabled: true,
                ..mock_store_b()
            })
            .unwrap();
        assert!(is_disabled(&mock_name_store_b().id));
    }
}
