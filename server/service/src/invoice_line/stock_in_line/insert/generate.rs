use crate::{
    barcode::find_confirmed,
    invoice::common::{
        GenerateVVMStatusLogInput, calculate_foreign_currency_total, calculate_total_after_tax,
        generate_invoice_user_id_update, generate_vvm_status_log,
    },
    invoice_line::stock_in_line::{
        StockInType, StockLineInput, convert_invoice_line_to_single_pack, generate_batch,
        should_update_stock,
    },
    preference::{ExternalInboundShipmentLinesMustBeAuthorised, Preference, PreferenceError},
    store_preference::get_store_preferences,
};
use repository::{
    InvoiceLineRow, InvoiceLineStatus, InvoiceLineType, InvoiceRow, ItemRow,
    PurchaseOrderRowRepository, RepositoryError, StockLineRow, StockLineRowRepository,
    StorageConnection, vvm_status::vvm_status_log_row::VVMStatusLogRow,
};
use util::barcode::standard_barcode;

use super::InsertStockInLine;

pub struct GenerateResult {
    pub invoice: Option<InvoiceRow>,
    pub invoice_line: InvoiceLineRow,
    pub stock_line: Option<StockLineRow>,
    pub vvm_status_log: Option<VVMStatusLogRow>,
}

pub fn generate(
    connection: &StorageConnection,
    user_id: &str,
    input: InsertStockInLine,
    item_row: ItemRow,
    existing_invoice_row: InvoiceRow,
) -> Result<GenerateResult, RepositoryError> {
    let input = with_scanned_item_variant(connection, input)?;
    let store_preferences = get_store_preferences(connection, &existing_invoice_row.store_id)?;
    let external_inbound_shipment_lines_must_be_authorised =
        ExternalInboundShipmentLinesMustBeAuthorised
            .load(connection, Some(existing_invoice_row.store_id.clone()))
            .map_err(PreferenceError::into_repository_error)?;

    let mut new_line = generate_line(
        connection,
        input.clone(),
        item_row,
        existing_invoice_row.clone(),
        external_inbound_shipment_lines_must_be_authorised,
    )?;

    // Check if the stock line already exists, if it does we may need to update it rather than replacing it
    // A new stock line's id, or stock the calling service already holds: the stock-in line
    // inputs don't take a stock line id
    let old_stock_line = match &input.stock_line_id {
        Some(stock_line_id) => {
            StockLineRowRepository::new(connection).find_one_by_id_any_store(stock_line_id)?
        }
        None => None,
    };

    let should_overwrite_stock_levels = match &input.r#type {
        // Even though we're `inserting` here, if a stock line already exists, we want to add to the existing quantity rather than replace it.
        // for inventory adjustments and customer returns
        StockInType::InventoryAddition => false,
        // For customer returns, we only want to overwrite stock levels if the stock line does't already exist
        StockInType::CustomerReturn => old_stock_line.is_none(),
        // For inbound shipments, we always create a new stock line, never update an existing one, so should overwrite stock levels based on the invoice when adding stock
        StockInType::InboundShipment => true,
    };

    if should_overwrite_stock_levels && store_preferences.pack_to_one {
        new_line = convert_invoice_line_to_single_pack(new_line);
    }

    let (batch_option, vvm_status_log) = if should_create_stock_line_for_new_line(
        &input.r#type,
        &existing_invoice_row,
        external_inbound_shipment_lines_must_be_authorised,
    ) {
        let batch = generate_batch(
            connection,
            new_line.clone(),
            StockLineInput {
                stock_line_id: input.stock_line_id.clone(),
                store_id: existing_invoice_row.store_id.clone(),
                supplier_id: existing_invoice_row.name_id.clone(),
                on_hold: input.stock_on_hold,
                overwrite_stock_levels: should_overwrite_stock_levels,
            },
        )?;

        // If a new stock line has been created, update the stock_line_id on the invoice line
        new_line.stock_line_id = Some(batch.id.clone());

        let vvm_status_log = if let Some(vvm_status_id) = input.vvm_status_id {
            Some(generate_vvm_status_log(GenerateVVMStatusLogInput {
                id: None,
                store_id: existing_invoice_row.store_id.clone(),
                created_by: user_id.to_string(),
                vvm_status_id,
                stock_line_id: batch.id.clone(),
                invoice_line_id: new_line.id.clone(),
                comment: None,
            }))
        } else {
            None
        };

        (Some(batch), vvm_status_log)
    } else {
        (None, None)
    };

    Ok(GenerateResult {
        invoice: generate_invoice_user_id_update(user_id, existing_invoice_row),
        invoice_line: new_line,
        stock_line: batch_option,
        vvm_status_log,
    })
}

fn generate_line(
    connection: &StorageConnection,
    InsertStockInLine {
        id,
        invoice_id,
        item_id,
        pack_size,
        batch,
        expiry_date,
        manufacture_date,
        sell_price_per_pack,
        cost_price_per_pack,
        number_of_packs,
        location,
        total_before_tax,
        note,
        stock_line_id,
        item_variant_id,
        vvm_status_id,
        donor_id,
        manufacturer_id,
        program_id,
        campaign_id,
        shipped_number_of_packs,
        volume_per_pack,
        shipped_pack_size,
        purchase_order_line_id,
        reason_option_id,
        barcode,
        status: requested_status,
        stock_on_hold: _,
        tax_percentage: _,
        r#type: _,
    }: InsertStockInLine,
    ItemRow {
        name: item_name,
        code: item_code,
        ..
    }: ItemRow,
    InvoiceRow {
        tax_percentage,
        default_donor_id,
        purchase_order_id,
        currency_id,
        currency_rate,
        ..
    }: InvoiceRow,
    external_inbound_shipment_lines_must_be_authorised: bool,
) -> Result<InvoiceLineRow, RepositoryError> {
    let total_before_tax = total_before_tax.unwrap_or(cost_price_per_pack * number_of_packs);
    let total_after_tax = calculate_total_after_tax(total_before_tax, tax_percentage);
    // The line's total in the shipment's currency: None on a home-currency
    // shipment, otherwise the local total at the shipment's own rate — the same
    // relation every later recalculation on the shipment keeps, so a line added
    // by hand carries the figure from the start rather than until something
    // else recomputes it.
    let foreign_currency_price_before_tax = calculate_foreign_currency_total(
        connection,
        total_before_tax,
        currency_id,
        &currency_rate,
    )?;
    // Default to the shipment's donor, then the linked purchase order's
    let donor_id = match donor_id.or(default_donor_id) {
        Some(donor_id) => Some(donor_id),
        None => match &purchase_order_id {
            // Any store's read: the shipment's own order, checked when the shipment was linked to it
            Some(po_id) => PurchaseOrderRowRepository::new(connection)
                .find_one_by_id_any_store(po_id)?
                .and_then(|po| po.donor_id),
            None => None,
        },
    };

    // External inbound shipment lines carry a status when the preference is
    // enabled: the one asked for, else Pending (OMS-FUN-ISE-001.12/.13)
    let add_status =
        purchase_order_id.is_some() && external_inbound_shipment_lines_must_be_authorised;
    let status = match add_status {
        true => Some(requested_status.unwrap_or(InvoiceLineStatus::Pending)),
        false => None,
    };

    Ok(InvoiceLineRow {
        id,
        invoice_id,
        item_id,
        location_id: location.map(|l| l.value).unwrap_or_default(),
        pack_size,
        batch,
        expiry_date,
        manufacture_date,
        purchase_order_line_id,
        sell_price_per_pack,
        cost_price_per_pack,
        r#type: InvoiceLineType::StockIn,
        number_of_packs,
        item_name,
        item_code,
        stock_line_id,
        total_before_tax,
        total_after_tax,
        tax_percentage,
        note,
        item_variant_id,
        vvm_status_id,
        donor_id,
        manufacturer_id,
        campaign_id,
        program_id,
        shipped_number_of_packs,
        volume_per_pack: volume_per_pack.unwrap_or(0.0),
        shipped_pack_size,
        foreign_currency_price_before_tax,
        linked_invoice_id: None,
        prescribed_quantity: None,
        reason_option_id,
        status,
        received_number_of_packs: None,
        linked_invoice_line_id: None,
        legacy_goods_received_line_id: None,
        transfer_comment: None,
        // An empty barcode is no barcode
        barcode: barcode.as_deref().and_then(standard_barcode),
    })
}

/// A scanned barcode confirmed for the item gives the line its item variant,
/// unless the line has one already. A barcode that isn't confirmed yet leaves the
/// line without one.
fn with_scanned_item_variant(
    connection: &StorageConnection,
    input: InsertStockInLine,
) -> Result<InsertStockInLine, RepositoryError> {
    if input.item_variant_id.is_some() {
        return Ok(input);
    }
    let Some(value) = input.barcode.as_deref().and_then(standard_barcode) else {
        return Ok(input);
    };
    let item_variant_id =
        find_confirmed(connection, &value, &input.item_id)?.map(|barcode| barcode.item_variant.id);
    Ok(InsertStockInLine {
        item_variant_id,
        ..input
    })
}

fn should_create_stock_line_for_new_line(
    stock_in_type: &StockInType,
    existing_invoice_row: &InvoiceRow,
    external_inbound_shipment_lines_must_be_authorised: bool,
) -> bool {
    match stock_in_type {
        StockInType::InboundShipment | StockInType::CustomerReturn => {
            if existing_invoice_row.purchase_order_id.is_some()
                && external_inbound_shipment_lines_must_be_authorised
            {
                // An external inbound shipment line under the authorisation preference never creates
                // stock on insert: the authorisation lock refuses a line added once Received, so even
                // a line inserted Passed waits for the receive, which skips pending and rejected lines.
                return false;
            }
            should_update_stock(existing_invoice_row)
        }
        StockInType::InventoryAddition => true,
    }
}
