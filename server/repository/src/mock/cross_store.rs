//! Store B records for cross-store tests: a user working in store A names one of these and
//! must be refused. Not part of `MockDataInserts::all()`; a test adds them with
//! `mock_cross_store_data()` (and inserts the stock relocations, which `MockData` doesn't
//! hold, with their repositories).
use crate::{
    PurchaseOrderLineRow, RequisitionRow, RequisitionStatus, RequisitionType,
    StockRelocationLineRow, StockRelocationRow, StockRelocationStatus, assets::asset_row::AssetRow,
};

use super::{
    MockData, mock_item_a, mock_item_b_stock_line_a, mock_purchase_order_d, mock_store_a,
    mock_store_b, mock_user_account_a,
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

/// The store B records `MockData` can hold. The stock relocations aren't among them.
pub fn mock_cross_store_data() -> MockData {
    MockData {
        purchase_order_line: vec![mock_store_b_purchase_order_line()],
        requisitions: vec![mock_store_b_response_requisition()],
        assets: vec![mock_store_b_asset()],
        ..Default::default()
    }
}
