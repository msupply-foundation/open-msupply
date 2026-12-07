use chrono::Utc;

use repository::{
    InvoiceRow, InvoiceStatus, InvoiceType, NumberRowType, RepositoryError, StorageConnection,
};
use repository::{NameRowRepository, StockLine, StockLineRow};
use util::constants::INVENTORY_ADJUSTMENT_NAME_CODE;
use util::uuid::uuid;

use crate::NullableUpdate;
use crate::invoice::inventory_adjustment::UpdateInventoryAdjustmentReason;
use crate::invoice_line::stock_in_line::{InsertStockInLine, StockInType};
use crate::invoice_line::stock_out_line::{InsertStockOutLine, StockOutType};
use crate::number::next_number;

use super::{AdjustmentType, InsertInventoryAdjustment};

pub enum InsertStockInOrOutLine {
    StockIn(InsertStockInLine),
    StockOut(InsertStockOutLine),
}

pub struct GenerateResult {
    pub invoice: InvoiceRow,
    pub insert_stock_in_or_out_line: InsertStockInOrOutLine,
    pub update_inventory_adjustment_reason: UpdateInventoryAdjustmentReason,
}

pub fn generate(
    connection: &StorageConnection,
    store_id: &str,
    user_id: &str,
    InsertInventoryAdjustment {
        stock_line_id,
        adjustment,
        adjustment_type,
        reason_option_id,
        backdated_datetime: _, // Handled in insert.rs after generate
    }: InsertInventoryAdjustment,
    stock_line: StockLine,
) -> Result<GenerateResult, RepositoryError> {
    let current_datetime = Utc::now().naive_utc();

    let inventory_adjustment_name = NameRowRepository::new(connection)
        .find_one_by_code(INVENTORY_ADJUSTMENT_NAME_CODE)?
        .ok_or(RepositoryError::NotFound)?;

    let invoice_number = next_number(
        connection,
        &match adjustment_type {
            AdjustmentType::Addition => NumberRowType::InventoryAddition,
            AdjustmentType::Reduction => NumberRowType::InventoryReduction,
        },
        store_id,
    )?;

    let invoice = InvoiceRow {
        id: uuid(),
        user_id: Some(user_id.to_string()),
        name_id: inventory_adjustment_name.id,
        r#type: match adjustment_type {
            AdjustmentType::Addition => InvoiceType::InventoryAddition,
            AdjustmentType::Reduction => InvoiceType::InventoryReduction,
        },
        invoice_number,
        store_id: store_id.to_string(),
        created_datetime: current_datetime,
        status: InvoiceStatus::New,
        original_shipment_id: None,
        currency_rate: 1.0,
        // Default
        currency_id: None,
        on_hold: false,
        colour: None,
        comment: None,
        their_reference: None,
        tax_percentage: None,
        name_store_id: None,
        transport_reference: None,
        allocated_datetime: None,
        picked_datetime: None,
        shipped_datetime: None,
        delivered_datetime: None,
        received_datetime: None,
        verified_datetime: None,
        cancelled_datetime: None,
        linked_invoice_id: None,
        requisition_id: None,
        clinician_link_id: None,
        backdated_datetime: None,
        diagnosis_id: None,
        program_id: None,
        name_insurance_join_id: None,
        insurance_discount_amount: None,
        insurance_discount_percentage: None,
        is_cancellation: false,
        expected_delivery_date: None,
        default_donor_id: None,
        purchase_order_id: None,
        shipping_method_id: None,
        charges_local_currency: 0.0,
        charges_foreign_currency: 0.0,
        ..Default::default()
    };

    let StockLineRow {
        location_id,
        batch,
        expiry_date,
        pack_size,
        cost_price_per_pack,
        sell_price_per_pack,
        note,
        on_hold,
        item_variant_id,
        donor_id: donor_link_id,
        vvm_status_id,
        campaign_id,
        program_id,
        volume_per_pack,
        manufacturer_id,
        manufacture_date,
        ..
    } = stock_line.stock_line_row.clone();

    let invoice_id = invoice.id.clone();
    let invoice_line_id = uuid();

    let insert_stock_in_or_out_line = match adjustment_type {
        AdjustmentType::Addition => InsertStockInOrOutLine::StockIn(InsertStockInLine {
            status: None,
            r#type: StockInType::InventoryAddition,
            id: invoice_line_id.clone(),
            invoice_id,
            stock_line_id: Some(stock_line_id),
            number_of_packs: adjustment,
            // From existing stock line
            item_id: stock_line.item_row.id,
            // ideally this would just be an option for insert, rather than a nullable update?
            location: location_id.map(|id| NullableUpdate { value: Some(id) }),
            pack_size,
            batch,
            cost_price_per_pack,
            sell_price_per_pack,
            expiry_date,
            stock_on_hold: on_hold,
            note,
            item_variant_id,
            donor_id: donor_link_id,
            manufacturer_id,
            vvm_status_id,
            campaign_id,
            program_id,
            volume_per_pack: Some(volume_per_pack),
            manufacture_date,
            // Default
            barcode: None,
            total_before_tax: None,
            tax_percentage: None,
            shipped_number_of_packs: None,
            shipped_pack_size: None,
            purchase_order_line_id: None,
            reason_option_id: None,
        }),
        AdjustmentType::Reduction => InsertStockInOrOutLine::StockOut(InsertStockOutLine {
            r#type: StockOutType::InventoryReduction,
            id: invoice_line_id.clone(),
            invoice_id,
            stock_line_id,
            note,
            number_of_packs: adjustment,
            vvm_status_id,
            volume_per_pack: Some(volume_per_pack),
            campaign_id: Some(NullableUpdate { value: campaign_id }),
            program_id: Some(NullableUpdate { value: program_id }),
            // Default
            prescribed_quantity: None,
            total_before_tax: None,
            tax_percentage: None,
            location_id: None,
            batch: None,
            pack_size: None,
            expiry_date: None,
            cost_price_per_pack: None,
            sell_price_per_pack: None,
            item_variant_id: None,
            donor_id: None,
            manufacturer_id: None,
            received_number_of_packs: None,
            reason_option_id: None,
            transfer_comment: None,
        }),
    };

    let update_inventory_adjustment_reason = UpdateInventoryAdjustmentReason {
        reason_option_id,
        invoice_line_id,
    };

    Ok(GenerateResult {
        invoice,
        insert_stock_in_or_out_line,
        update_inventory_adjustment_reason,
    })
}
