use repository::{
    InvoiceLine, InvoiceLineType, InvoiceRow, InvoiceType, ItemRow, ItemType, StorageConnection,
};

use crate::{
    invoice::{
        check_invoice_exists, check_invoice_is_editable, check_invoice_store, check_invoice_type,
    },
    invoice_line::validate::{
        check_active_item_exists, check_line_belongs_to_invoice, check_line_exists,
        check_price_is_not_negative,
    },
};

use super::{UpdatePrescriptionServiceLine, UpdatePrescriptionServiceLineError};

pub fn validate(
    input: &UpdatePrescriptionServiceLine,
    store_id: &str,
    connection: &StorageConnection,
) -> Result<(InvoiceLine, InvoiceRow, ItemRow), UpdatePrescriptionServiceLineError> {
    use UpdatePrescriptionServiceLineError::*;

    let line = check_line_exists(connection, &input.id)?.ok_or(LineDoesNotExist)?;
    let invoice = check_invoice_exists(&line.invoice_line_row.invoice_id, connection)?
        .ok_or(InvoiceDoesNotExist)?;

    if !check_invoice_store(&invoice, store_id) {
        return Err(NotThisStoreInvoice);
    }
    if !check_invoice_type(&invoice, InvoiceType::Prescription) {
        return Err(NotAPrescription);
    }
    // Otherwise a stock line could be turned into a service item, leaving its
    // stock line reserved against a charge
    if line.invoice_line_row.r#type != InvoiceLineType::Service {
        return Err(NotAServiceLine);
    }
    if !check_invoice_is_editable(&invoice) {
        return Err(CannotEditInvoice);
    }
    if !check_line_belongs_to_invoice(&line.invoice_line_row, &invoice) {
        return Err(NotThisInvoiceLine(line.invoice_line_row.invoice_id));
    }

    // The line's own item, resent unchanged, stays valid after it becomes inactive.
    let item = if let Some(item_id) = input.item_id.as_ref().filter(|id| **id != line.item_row.id) {
        check_active_item_exists(connection, item_id)?.ok_or(ItemNotFound)?
    } else {
        line.item_row.clone()
    };
    if item.r#type != ItemType::Service {
        return Err(NotAServiceItem);
    }
    if !check_price_is_not_negative(input.total_before_tax) {
        return Err(TotalBeforeTaxBelowZero);
    }

    Ok((line, invoice, item))
}
