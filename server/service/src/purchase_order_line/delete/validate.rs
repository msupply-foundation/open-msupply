use repository::{
    PurchaseOrderLineRow, PurchaseOrderLineRowRepository, PurchaseOrderRowRepository,
    StorageConnection,
};

use crate::{
    purchase_order::validate::purchase_order_is_editable,
    purchase_order_line::delete::DeletePurchaseOrderLineError,
};

pub fn validate(
    id: &str,
    store_id: &str,
    connection: &StorageConnection,
) -> Result<PurchaseOrderLineRow, DeletePurchaseOrderLineError> {
    let purchase_order_line = PurchaseOrderLineRowRepository::new(connection)
        .find_one_by_id(store_id, id)?
        .ok_or(DeletePurchaseOrderLineError::PurchaseOrderLineDoesNotExist)?;

    let purchase_order = PurchaseOrderRowRepository::new(connection)
        .find_one_by_id(store_id, &purchase_order_line.purchase_order_id)?
        .ok_or(DeletePurchaseOrderLineError::PurchaseOrderDoesNotExist)?;

    if !purchase_order_is_editable(&purchase_order) {
        return Err(DeletePurchaseOrderLineError::CannotEditPurchaseOrder);
    }

    Ok(purchase_order_line)
}
