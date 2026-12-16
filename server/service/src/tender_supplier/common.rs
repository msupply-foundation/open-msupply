use repository::{NameRowRepository, RepositoryError, StorageConnection, TenderSupplierRow};
use serde::Serialize;

/// The supplier's name, which every supplier log entry holds so it names the supplier.
pub(super) fn supplier_name(
    connection: &StorageConnection,
    supplier: &TenderSupplierRow,
) -> Result<String, RepositoryError> {
    Ok(NameRowRepository::new(connection)
        .find_one_by_id(&supplier.supplier_name_id)?
        .map(|name| name.name)
        .unwrap_or_default())
}

/// The new values of a "supplier invited" or "invited supplier removed" log entry.
#[derive(Serialize)]
pub(super) struct SupplierLog<'a> {
    pub supplier: &'a str,
}

impl SupplierLog<'_> {
    pub fn to_json(&self) -> String {
        serde_json::to_string(self).unwrap_or_default()
    }
}
