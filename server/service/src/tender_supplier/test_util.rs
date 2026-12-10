//! Names for the invited supplier tests: external suppliers of store A, one on hold, one that
//! is a store, one that is only a customer and one store A doesn't see.

use repository::{
    NameRow, NameRowRepository, NameRowType, NameStoreJoinRepository, NameStoreJoinRow,
    StorageConnection, mock::mock_store_a,
};

pub(crate) const SUPPLIER_A: &str = "tender_supplier_a";
pub(crate) const SUPPLIER_B: &str = "tender_supplier_b";
pub(crate) const SUPPLIER_C: &str = "tender_supplier_c";
pub(crate) const SUPPLIER_ON_HOLD: &str = "tender_supplier_on_hold";
/// `name_store_c` is store C's name, and a supplier of store A in the mock data.
pub(crate) const SUPPLIER_STORE: &str = "name_store_c";
pub(crate) const CUSTOMER_ONLY: &str = "tender_customer_only";
pub(crate) const NOT_VISIBLE: &str = "tender_not_visible";

fn name(id: &str, code: &str, on_hold: bool) -> NameRow {
    NameRow {
        id: id.to_string(),
        name: format!("Name {code}"),
        code: code.to_string(),
        r#type: NameRowType::Facility,
        is_supplier: true,
        is_customer: true,
        on_hold,
        email: Some(format!("{code}@example.com")),
        phone: Some("+679 330 0000".to_string()),
        ..Default::default()
    }
}

fn join(name_id: &str, is_supplier: bool) -> NameStoreJoinRow {
    NameStoreJoinRow {
        id: format!("{name_id}_join"),
        name_id: name_id.to_string(),
        store_id: mock_store_a().id,
        name_is_customer: !is_supplier,
        name_is_supplier: is_supplier,
        visible: true,
    }
}

pub(crate) fn seed_supplier_names(connection: &StorageConnection) {
    let names = NameRowRepository::new(connection);
    let joins = NameStoreJoinRepository::new(connection);
    for (id, code, on_hold, joined_as_supplier) in [
        (SUPPLIER_A, "SUPA", false, Some(true)),
        (SUPPLIER_B, "SUPB", false, Some(true)),
        (SUPPLIER_C, "SUPC", false, Some(true)),
        (SUPPLIER_ON_HOLD, "HOLD", true, Some(true)),
        (CUSTOMER_ONLY, "CUST", false, Some(false)),
        (NOT_VISIBLE, "HIDE", false, None),
    ] {
        names.upsert_one(&name(id, code, on_hold)).unwrap();
        if let Some(is_supplier) = joined_as_supplier {
            joins.upsert_one(&join(id, is_supplier)).unwrap();
        }
    }
}
