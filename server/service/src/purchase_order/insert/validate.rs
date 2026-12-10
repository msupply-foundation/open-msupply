use crate::validate::{CheckOtherPartyType, OtherPartyErrors, check_other_party};

use super::{InsertPurchaseOrderError, InsertPurchaseOrderInput};
use repository::{NameRow, PurchaseOrderRowRepository, StorageConnection};

pub fn validate(
    input: &InsertPurchaseOrderInput,
    store_id: &str,
    connection: &StorageConnection,
) -> Result<NameRow, InsertPurchaseOrderError> {
    // Any store's: a new order's id mustn't be taken in any store
    if PurchaseOrderRowRepository::new(connection)
        .find_one_by_id_any_store(&input.id)?
        .is_some()
    {
        return Err(InsertPurchaseOrderError::PurchaseOrderAlreadyExists);
    }

    let other_party = check_other_party(
        connection,
        store_id,
        &input.supplier_id,
        CheckOtherPartyType::Supplier,
    )
    .map_err(|error| match error {
        OtherPartyErrors::OtherPartyDoesNotExist => InsertPurchaseOrderError::SupplierDoesNotExist,
        OtherPartyErrors::TypeMismatched => InsertPurchaseOrderError::NotASupplier,
        _ => InsertPurchaseOrderError::SupplierDoesNotExist,
    })?;

    Ok(other_party.name_row)
}
