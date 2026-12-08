use super::DeletePurchaseOrderError;
use repository::{
    PurchaseOrderRow, PurchaseOrderRowRepository, PurchaseOrderStatus, StorageConnection,
};

pub fn validate(
    id: &str,
    store_id: &str,
    connection: &StorageConnection,
) -> Result<PurchaseOrderRow, DeletePurchaseOrderError> {
    use DeletePurchaseOrderError::*;

    let purchase_order = PurchaseOrderRowRepository::new(connection)
        .find_one_by_id(store_id, id)?
        .ok_or(PurchaseOrderDoesNotExist)?;

    // Only allow deletion of purchase orders with New or RequestApproval status
    if !matches!(
        purchase_order.status,
        PurchaseOrderStatus::New | PurchaseOrderStatus::RequestApproval
    ) {
        return Err(CannotDeletePurchaseOrder);
    }

    Ok(purchase_order)
}
