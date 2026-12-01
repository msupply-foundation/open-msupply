use crate::{
    invoice::{
        check_invoice_exists, check_invoice_is_editable, check_invoice_store, check_invoice_type,
    },
    invoice_line::validate::{check_line_belongs_to_invoice, check_line_row_exists},
};
use repository::{InvoiceLineRow, InvoiceLineType, InvoiceType, StorageConnection};

use super::{DeletePrescriptionServiceLine, DeletePrescriptionServiceLineError};

pub fn validate(
    input: &DeletePrescriptionServiceLine,
    store_id: &str,
    connection: &StorageConnection,
) -> Result<InvoiceLineRow, DeletePrescriptionServiceLineError> {
    use DeletePrescriptionServiceLineError::*;

    let line = check_line_row_exists(connection, &input.id)?.ok_or(LineDoesNotExist)?;
    let invoice = check_invoice_exists(&line.invoice_id, connection)?.ok_or(InvoiceDoesNotExist)?;

    if !check_invoice_store(&invoice, store_id) {
        return Err(NotThisStoreInvoice);
    }
    if !check_invoice_type(&invoice, InvoiceType::Prescription) {
        return Err(NotAPrescription);
    }
    // A stock line is deleted with deletePrescriptionLine, which gives its
    // stock back
    if line.r#type != InvoiceLineType::Service {
        return Err(NotAServiceLine);
    }
    if !check_invoice_is_editable(&invoice) {
        return Err(CannotEditInvoice);
    }
    if !check_line_belongs_to_invoice(&line, &invoice) {
        return Err(NotThisInvoiceLine(line.invoice_id));
    }

    Ok(line)
}
