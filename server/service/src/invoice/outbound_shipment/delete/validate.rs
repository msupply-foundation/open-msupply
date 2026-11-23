use super::DeleteOutboundShipmentError;
use crate::invoice::{
    check_invoice_exists, check_invoice_is_editable, check_invoice_store, check_invoice_type,
};
use crate::validate::check_other_party_store_is_disabled;
use repository::{InvoiceRow, InvoiceType, StorageConnection};

pub fn validate(
    id: &str,
    store_id: &str,
    connection: &StorageConnection,
) -> Result<InvoiceRow, DeleteOutboundShipmentError> {
    use DeleteOutboundShipmentError::*;

    let invoice = check_invoice_exists(id, connection)?.ok_or(InvoiceDoesNotExist)?;
    if !check_invoice_store(&invoice, store_id) {
        return Err(NotThisStoreInvoice);
    }
    if !check_invoice_is_editable(&invoice) {
        return Err(CannotEditFinalised);
    }
    if check_other_party_store_is_disabled(connection, store_id, &invoice.name_id)? {
        return Err(OtherPartyStoreDisabled);
    }
    if !check_invoice_type(&invoice, InvoiceType::OutboundShipment) {
        return Err(NotAnOutboundShipment);
    }

    Ok(invoice)
}
