use repository::{InvoiceLineRow, InvoiceLineType, ItemRow, StorageConnection};

use crate::invoice::common::{calculate_foreign_currency_total, calculate_total_after_tax};

use super::{InsertPrescriptionServiceLine, InsertPrescriptionServiceLineError};

pub fn generate(
    connection: &StorageConnection,
    InsertPrescriptionServiceLine {
        id,
        invoice_id,
        item_id: _,
        name,
        total_before_tax,
        tax_percentage,
        note,
    }: InsertPrescriptionServiceLine,
    item: ItemRow,
    currency_id: Option<String>,
    currency_rate: &f64,
) -> Result<InvoiceLineRow, InsertPrescriptionServiceLineError> {
    Ok(InvoiceLineRow {
        id,
        invoice_id,
        total_before_tax,
        total_after_tax: calculate_total_after_tax(total_before_tax, tax_percentage),
        tax_percentage,
        note,
        item_code: item.code,
        item_id: item.id,
        item_name: name.unwrap_or(item.name),
        r#type: InvoiceLineType::Service,
        // A prescription is in the home currency, so this comes out None, the
        // same as on its stock lines.
        foreign_currency_price_before_tax: calculate_foreign_currency_total(
            connection,
            total_before_tax,
            currency_id,
            currency_rate,
        )?,
        // Default
        stock_line_id: None,
        location_id: None,
        batch: None,
        expiry_date: None,
        manufacture_date: None,
        purchase_order_line_id: None,
        pack_size: 0.0,
        cost_price_per_pack: 0.0,
        sell_price_per_pack: 0.0,
        number_of_packs: 0.0,
        prescribed_quantity: None,
        item_variant_id: None,
        linked_invoice_id: None,
        donor_id: None,
        manufacturer_id: None,
        legacy_goods_received_line_id: None,
        transfer_comment: None,
        barcode: None,
        vvm_status_id: None,
        reason_option_id: None,
        campaign_id: None,
        program_id: None,
        shipped_number_of_packs: None,
        volume_per_pack: 0.0,
        shipped_pack_size: None,
        status: None,
        received_number_of_packs: None,
        linked_invoice_line_id: None,
    })
}
