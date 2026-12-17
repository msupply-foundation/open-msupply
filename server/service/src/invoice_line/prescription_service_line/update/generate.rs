use repository::{InvoiceLine, InvoiceLineRow, ItemRow, StorageConnection};

use crate::invoice::common::{calculate_foreign_currency_total, calculate_total_after_tax};

use super::{UpdatePrescriptionServiceLine, UpdatePrescriptionServiceLineError};

pub fn generate(
    connection: &StorageConnection,
    UpdatePrescriptionServiceLine {
        id: _,
        item_id: input_item_id,
        name: input_name,
        total_before_tax: input_total_before_tax,
        tax: input_tax,
        note: input_note,
    }: UpdatePrescriptionServiceLine,
    existing_line: InvoiceLine,
    ItemRow {
        id: item_id,
        name: item_name,
        code: item_code,
        ..
    }: ItemRow,
    currency_id: Option<String>,
    currency_rate: &f64,
) -> Result<InvoiceLineRow, UpdatePrescriptionServiceLineError> {
    // 1) Use name from input (if specified)
    // 2) else: if item has been updated use name from the updated item name
    // 3) else: use existing line name
    let item_changed = item_id != existing_line.item_row.id;
    let updated_item_name = if let Some(input_name) = input_name {
        Some(input_name)
    } else if item_changed {
        Some(item_name)
    } else {
        None
    };

    let mut update_line = existing_line.invoice_line_row;

    if let Some(item_name) = updated_item_name {
        update_line.item_name = item_name;
    }

    if item_changed {
        update_line.item_code = item_code;
    }

    if let Some(input_item_id) = input_item_id {
        update_line.item_id = input_item_id;
    }

    if let Some(total_before_tax) = input_total_before_tax {
        update_line.total_before_tax = total_before_tax;
    }

    if let Some(tax) = input_tax {
        update_line.tax_percentage = tax.percentage;
    }

    if let Some(note) = input_note {
        update_line.note = Some(note);
    }

    update_line.total_after_tax =
        calculate_total_after_tax(update_line.total_before_tax, update_line.tax_percentage);

    update_line.foreign_currency_price_before_tax = calculate_foreign_currency_total(
        connection,
        update_line.total_before_tax,
        currency_id,
        currency_rate,
    )?;

    Ok(update_line)
}
