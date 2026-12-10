use super::{BatchPair, UpdateStockOutLine, UpdateStockOutLineError};
use crate::{
    invoice::common::{
        GenerateVVMStatusLogInput, calculate_foreign_currency_total, calculate_total_after_tax,
        generate_vvm_status_log,
    },
    invoice_line::{stock_in_line::get_existing_vvm_status_log_id, stock_out_line::StockOutType},
    service_provider::ServiceContext,
};
use repository::{
    InvoiceLineRow, InvoiceRow, InvoiceStatus, InvoiceType, ItemRow, StockLine, StockLineRow,
    vvm_status::vvm_status_log_row::VVMStatusLogRow,
};

pub struct GenerateResult {
    pub update_line: InvoiceLineRow,
    pub batch_pair: BatchPair,
    pub vvm_status_log_option: Option<VVMStatusLogRow>,
}

pub fn generate(
    ctx: &ServiceContext,
    input: UpdateStockOutLine,
    existing_line: InvoiceLineRow,
    item_row: ItemRow,
    batch_pair: BatchPair,
    invoice: InvoiceRow,
) -> Result<GenerateResult, UpdateStockOutLineError> {
    let adjust_total_number_of_packs = invoice.status == InvoiceStatus::Picked;
    let vvm_status_changed = input.vvm_status_id.is_some()
        && batch_pair.main_batch.stock_line_row.vvm_status_id != input.vvm_status_id;

    let batch_pair = BatchPair {
        main_batch: generate_batch_update(
            &input,
            &existing_line,
            &batch_pair,
            adjust_total_number_of_packs,
            &invoice.r#type,
        ),
        previous_batch_option: generate_previous_batch_update(
            &existing_line,
            batch_pair.previous_batch_option,
            adjust_total_number_of_packs,
        ),
    };

    let mut new_line = generate_line(
        input.clone(),
        existing_line,
        item_row,
        batch_pair.main_batch.stock_line_row.clone(),
    );
    // The line's foreign price follows its new total, at the shipment's rate (#2997)
    new_line.foreign_currency_price_before_tax = calculate_foreign_currency_total(
        &ctx.connection,
        new_line.total_before_tax,
        invoice.currency_id.clone(),
        &invoice.currency_rate,
    )?;

    let vvm_status_log_option = if let Some(vvm_status_id) = input.vvm_status_id {
        if vvm_status_changed {
            let stock_line_id = batch_pair.main_batch.stock_line_row.id.clone();
            let existing_log_id =
                get_existing_vvm_status_log_id(&ctx.connection, &stock_line_id, &new_line.id)?;

            Some(generate_vvm_status_log(GenerateVVMStatusLogInput {
                id: existing_log_id,
                store_id: invoice.store_id.clone(),
                created_by: ctx.user_id.to_string(),
                vvm_status_id,
                stock_line_id,
                invoice_line_id: new_line.id.clone(),
                comment: Some(format!(
                    "Updated from {} #{}",
                    invoice.r#type, invoice.invoice_number
                )),
            }))
        } else {
            None
        }
    } else {
        None
    };

    Ok(GenerateResult {
        update_line: new_line,
        batch_pair,
        vvm_status_log_option,
    })
}

fn generate_batch_update(
    input: &UpdateStockOutLine,
    existing_line: &InvoiceLineRow,
    batch_pair: &BatchPair,
    adjust_total_number_of_packs: bool,
    invoice_type: &InvoiceType,
) -> StockLine {
    let mut update_batch = batch_pair.main_batch.clone();

    let reduction = batch_pair.get_main_batch_reduction(input.number_of_packs, existing_line);

    update_batch.stock_line_row.available_number_of_packs -= reduction;
    if adjust_total_number_of_packs {
        update_batch.stock_line_row.total_number_of_packs -= reduction;
        update_batch.stock_line_row.total_volume -=
            update_batch.stock_line_row.volume_per_pack * reduction;
    }
    // A prescription line update takes no VVM status, so an amount change
    // there must leave the batch's alone. Other lines send the status they
    // show every time, and sending none is how a status is cleared.
    if input.vvm_status_id.is_some() || *invoice_type != InvoiceType::Prescription {
        update_batch.stock_line_row.vvm_status_id = input.vvm_status_id.clone();
    }

    update_batch
}
fn generate_previous_batch_update(
    existing_line: &InvoiceLineRow,
    previous_batch_option: Option<StockLine>,
    adjust_total_number_of_packs: bool,
) -> Option<StockLine> {
    // If previous batch is present, this means batch was changes thus:
    // - release stock of the batch
    previous_batch_option.map(|mut previous_batch| {
        let addition = existing_line.number_of_packs;
        previous_batch.stock_line_row.available_number_of_packs += addition;
        if adjust_total_number_of_packs {
            previous_batch.stock_line_row.total_number_of_packs += addition;
        }
        previous_batch
    })
}

fn generate_line(
    input: UpdateStockOutLine,
    InvoiceLineRow {
        id,
        invoice_id,
        number_of_packs,
        prescribed_quantity,
        total_before_tax,
        total_after_tax,
        tax_percentage,
        r#type,
        note,
        foreign_currency_price_before_tax,
        sell_price_per_pack: invoice_line_sell_price_per_pack,
        cost_price_per_pack: invoice_line_cost_price_per_pack,
        donor_id: donor_link_id,
        campaign_id,
        program_id,
        shipped_number_of_packs,
        shipped_pack_size,
        manufacturer_id,
        reason_option_id: existing_reason_option_id,
        received_number_of_packs: existing_received_number_of_packs,
        transfer_comment: existing_transfer_comment,
        ..
    }: InvoiceLineRow,
    ItemRow {
        id: item_id,
        name: item_name,
        code: item_code,
        ..
    }: ItemRow,
    StockLineRow {
        id: stock_line_id,
        sell_price_per_pack: _,
        cost_price_per_pack: _,
        pack_size,
        batch,
        expiry_date,
        location_id,
        item_variant_id,
        vvm_status_id,
        volume_per_pack,
        barcode,
        ..
    }: StockLineRow,
) -> InvoiceLineRow {
    // Cost & sell prices shouldn't need adjusting when the invoice line is being updated
    let cost_price_per_pack = invoice_line_cost_price_per_pack;
    let sell_price_per_pack = invoice_line_sell_price_per_pack;

    let mut update_line: InvoiceLineRow = InvoiceLineRow {
        id,
        invoice_id,
        item_id,
        location_id,
        pack_size,
        batch,
        expiry_date,
        manufacture_date: None,
        purchase_order_line_id: None,
        sell_price_per_pack,
        cost_price_per_pack,
        number_of_packs,
        prescribed_quantity,
        item_name,
        item_code,
        stock_line_id: Some(stock_line_id),
        total_before_tax,
        total_after_tax,
        tax_percentage,
        r#type,
        note,
        foreign_currency_price_before_tax,
        item_variant_id,
        vvm_status_id: input.vvm_status_id.or(vvm_status_id),
        donor_id: donor_link_id,
        manufacturer_id,
        campaign_id,
        program_id,
        shipped_number_of_packs,
        volume_per_pack,
        shipped_pack_size,
        reason_option_id: input
            .reason_option_id
            .as_ref()
            .map(|u| u.value.clone())
            .unwrap_or(existing_reason_option_id),
        linked_invoice_id: None,
        status: None,
        received_number_of_packs: input
            .received_number_of_packs
            .as_ref()
            .map(|u| u.value)
            .unwrap_or(existing_received_number_of_packs),
        linked_invoice_line_id: None,
        legacy_goods_received_line_id: None,
        transfer_comment: input
            .transfer_comment
            .as_ref()
            .map(|u| u.value.clone())
            .unwrap_or(existing_transfer_comment),
        // Follows the stock line it issues. Copying a barcode never proposes one.
        barcode,
    };

    if let Some(number_of_packs) = input.number_of_packs {
        update_line.number_of_packs = number_of_packs;
    }

    update_line.total_before_tax = if let Some(total_before_tax) = input.total_before_tax {
        total_before_tax
    } else if let Some(number_of_packs) = input.number_of_packs {
        update_line.sell_price_per_pack * number_of_packs
    } else if input.stock_line_id.is_some() {
        sell_price_per_pack * number_of_packs
    } else {
        update_line.total_before_tax
    };

    if let Some(tax) = input.tax {
        update_line.tax_percentage = tax.percentage;
    }

    // Update the note only if a new value is provided;
    // otherwise, retain the existing value.
    if let Some(note) = input.note {
        update_line.note = Some(note);
    }

    if let Some(prescribed_quantity) = input.prescribed_quantity {
        update_line.prescribed_quantity = Some(prescribed_quantity);
    }

    if matches!(input.r#type, Some(StockOutType::OutboundShipment)) {
        update_line.shipped_number_of_packs = Some(update_line.number_of_packs);
        update_line.shipped_pack_size = Some(update_line.pack_size);
    }

    update_line.total_after_tax =
        calculate_total_after_tax(update_line.total_before_tax, update_line.tax_percentage);

    update_line
}
