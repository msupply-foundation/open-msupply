use crate::{
    invoice::{
        check_invoice_exists, check_invoice_lines_are_editable, check_invoice_store,
        check_invoice_type, inbound_shipment::InboundShipmentType,
    },
    invoice_line::{
        stock_in_line::DeleteStockInLine,
        validate::{check_line_belongs_to_invoice, check_line_row_exists},
    },
    validate::check_other_party_store_is_disabled,
};
use repository::{InvoiceLineRow, InvoiceType, StorageConnection};

use super::DeleteInboundShipmentServiceLineError;

pub fn validate(
    input: &DeleteStockInLine,
    store_id: &str,
    connection: &StorageConnection,
    inbound_shipment_type: Option<InboundShipmentType>,
) -> Result<InvoiceLineRow, DeleteInboundShipmentServiceLineError> {
    use DeleteInboundShipmentServiceLineError::*;

    let line = check_line_row_exists(connection, &input.id)?.ok_or(LineDoesNotExist)?;
    let invoice = check_invoice_exists(&line.invoice_id, connection)?.ok_or(InvoiceDoesNotExist)?;

    if !check_invoice_store(&invoice, store_id) {
        return Err(NotThisStoreInvoice);
    }
    if !check_invoice_type(&invoice, InvoiceType::InboundShipment) {
        return Err(NotAnInboundShipment);
    }
    if let Some(inbound_type) = inbound_shipment_type
        && !inbound_type.matches_input(invoice.purchase_order_id.is_some())
    {
        return Err(WrongInboundShipmentType);
    }
    if !check_invoice_lines_are_editable(&invoice) {
        return Err(CannotEditInvoice);
    }
    if check_other_party_store_is_disabled(connection, store_id, &invoice.name_id)? {
        return Err(CannotEditInvoice);
    }
    if !check_line_belongs_to_invoice(&line, &invoice) {
        return Err(NotThisInvoiceLine(line.invoice_id));
    }

    Ok(line)
}
