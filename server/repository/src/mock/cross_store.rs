//! Store B records for cross-store tests: a user working in store A names one of these and
//! must be refused. Not part of `MockDataInserts::all()`; a test adds them with
//! `mock_cross_store_data()` (and inserts the stock relocations and the VVM status log, which
//! `MockData` doesn't hold, with their repositories).
use chrono::NaiveDate;

use crate::{
    InvoiceLineRow, InvoiceLineType, PurchaseOrderLineRow, RequisitionRow, RequisitionStatus,
    RequisitionType, StockRelocationLineRow, StockRelocationRow, StockRelocationStatus,
    assets::asset_row::AssetRow, vvm_status::vvm_status_log_row::VVMStatusLogRow,
};

use super::{
    MockData, mock_item_a, mock_item_b_stock_line_a, mock_outbound_shipment_e,
    mock_purchase_order_d, mock_stock_line_a, mock_store_a, mock_store_b, mock_user_account_a,
    mock_vvm_status_a,
};

/// A line on store B's purchase order
pub fn mock_store_b_purchase_order_line() -> PurchaseOrderLineRow {
    PurchaseOrderLineRow {
        id: "store_b_purchase_order_line".to_string(),
        purchase_order_id: mock_purchase_order_d().id,
        store_id: mock_store_b().id,
        line_number: 1,
        item_id: mock_item_a().id,
        ..Default::default()
    }
}

/// Store B's customer requisition
pub fn mock_store_b_response_requisition() -> RequisitionRow {
    RequisitionRow {
        id: "store_b_response_requisition".to_string(),
        requisition_number: 1,
        name_id: "name_store_a".to_string(),
        store_id: mock_store_b().id,
        r#type: RequisitionType::Response,
        status: RequisitionStatus::New,
        max_months_of_stock: 1.0,
        min_months_of_stock: 0.9,
        ..Default::default()
    }
}

/// Store B's equipment
pub fn mock_store_b_asset() -> AssetRow {
    AssetRow {
        id: "store_b_asset".to_string(),
        asset_number: Some("store_b_asset".to_string()),
        store_id: Some(mock_store_b().id),
        ..Default::default()
    }
}

fn stock_relocation(id: &str, store_id: String) -> StockRelocationRow {
    StockRelocationRow {
        id: id.to_string(),
        store_id,
        status: StockRelocationStatus::New,
        created_by: mock_user_account_a().id,
        ..Default::default()
    }
}

/// Store A's own stock relocation, to name store B's line from
pub fn mock_store_a_stock_relocation() -> StockRelocationRow {
    stock_relocation("store_a_stock_relocation", mock_store_a().id)
}

/// Store B's stock relocation
pub fn mock_store_b_stock_relocation() -> StockRelocationRow {
    stock_relocation("store_b_stock_relocation", mock_store_b().id)
}

/// A line on store B's stock relocation, moving store B's stock
pub fn mock_store_b_stock_relocation_line() -> StockRelocationLineRow {
    StockRelocationLineRow {
        id: "store_b_stock_relocation_line".to_string(),
        stock_relocation_id: mock_store_b_stock_relocation().id,
        stock_line_id: mock_item_b_stock_line_a().id,
        number_of_packs: 1.0,
        ..Default::default()
    }
}

/// A VVM status entry for store B's stock
pub fn mock_store_b_vvm_status_log() -> VVMStatusLogRow {
    VVMStatusLogRow {
        id: "store_b_vvm_status_log".to_string(),
        status_id: mock_vvm_status_a().id,
        created_datetime: NaiveDate::from_ymd_opt(2024, 1, 1)
            .unwrap()
            .and_hms_opt(0, 0, 0)
            .unwrap(),
        stock_line_id: mock_item_b_stock_line_a().id,
        comment: Some("store B's entry".to_string()),
        created_by: mock_user_account_a().id,
        invoice_line_id: None,
        store_id: mock_store_b().id,
    }
}

/// A line on store A's new outbound shipment, issuing store A's stock, to change to store B's
/// stock. Not in `mock_cross_store_data()`, which holds store B's records.
pub fn mock_store_a_outbound_shipment_line() -> InvoiceLineRow {
    InvoiceLineRow {
        id: "store_a_outbound_shipment_line".to_string(),
        invoice_id: mock_outbound_shipment_e().id,
        item_id: mock_stock_line_a().item_id,
        item_name: "Item A".to_string(),
        item_code: "item_a_code".to_string(),
        stock_line_id: Some(mock_stock_line_a().id),
        pack_size: mock_stock_line_a().pack_size,
        r#type: InvoiceLineType::StockOut,
        number_of_packs: 1.0,
        ..Default::default()
    }
}

/// The store B records `MockData` can hold. The stock relocations aren't among them.
pub fn mock_cross_store_data() -> MockData {
    MockData {
        purchase_order_line: vec![mock_store_b_purchase_order_line()],
        requisitions: vec![mock_store_b_response_requisition()],
        assets: vec![mock_store_b_asset()],
        ..Default::default()
    }
}
