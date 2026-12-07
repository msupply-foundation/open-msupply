use repository::{InvoiceRow, InvoiceType, ItemRow, ItemType, StorageConnection};

use crate::{
    invoice::{
        check_invoice_exists, check_invoice_is_editable, check_invoice_store, check_invoice_type,
    },
    invoice_line::{
        outbound_shipment_service_line::insert::validate::get_default_service_item,
        validate::{check_active_item_exists, check_line_exists, check_price_is_not_negative},
    },
};

use super::{InsertPrescriptionServiceLine, InsertPrescriptionServiceLineError};

type OutError = InsertPrescriptionServiceLineError;

pub fn validate(
    input: &InsertPrescriptionServiceLine,
    store_id: &str,
    connection: &StorageConnection,
) -> Result<(ItemRow, InvoiceRow), OutError> {
    if (check_line_exists(connection, &input.id)?).is_some() {
        return Err(OutError::LineAlreadyExists);
    }

    let item = match &input.item_id {
        None => {
            get_default_service_item(connection)?.ok_or(OutError::CannotFindDefaultServiceItem)?
        }
        Some(item_id) => {
            let item =
                check_active_item_exists(connection, item_id)?.ok_or(OutError::ItemNotFound)?;
            if item.r#type != ItemType::Service {
                return Err(OutError::NotAServiceItem);
            }
            item
        }
    };

    let invoice = check_invoice_exists(&input.invoice_id, connection)?
        .ok_or(OutError::InvoiceDoesNotExist)?;
    if !check_invoice_store(&invoice, store_id) {
        return Err(OutError::NotThisStoreInvoice);
    }
    if !check_invoice_type(&invoice, InvoiceType::Prescription) {
        return Err(OutError::NotAPrescription);
    }
    // New, Allocated and Picked; a Verified or Cancelled prescription is final.
    if !check_invoice_is_editable(&invoice) {
        return Err(OutError::CannotEditInvoice);
    }
    if !check_price_is_not_negative(Some(input.total_before_tax)) {
        return Err(OutError::TotalBeforeTaxBelowZero);
    }

    Ok((item, invoice))
}
