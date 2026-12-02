//! Store B records for cross-store tests: a user working in store A names one of these and
//! must be refused. Not part of `MockDataInserts::all()`; a test adds them with
//! `mock_cross_store_data()` (and inserts the stock relocations and the VVM status log, which
//! `MockData` doesn't hold, with their repositories, as with the tenders and their parts).
use chrono::NaiveDate;

use crate::{
    InvoiceLineRow, InvoiceLineType, InvoiceRow, InvoiceStatus, InvoiceType, PurchaseOrderLineRow,
    RequisitionRow, RequisitionStatus, RequisitionType, StockRelocationLineRow, StockRelocationRow,
    StockRelocationStatus, TenderDocumentPurpose, TenderDocumentRow, TenderDocumentVersionRow,
    TenderLineRow, TenderQuoteEvaluationOutcome, TenderQuoteRow, TenderRow, TenderSourcingType,
    TenderStatus, TenderSupplierAddedBy, TenderSupplierRow, assets::asset_row::AssetRow,
    vvm_status::vvm_status_log_row::VVMStatusLogRow,
};

use super::{
    MockData, currency_a, mock_default_service_item, mock_item_a, mock_item_b_stock_line_a,
    mock_name_a, mock_outbound_shipment_e, mock_purchase_order_d, mock_stock_line_a, mock_store_a,
    mock_store_b, mock_user_account_a, mock_vvm_status_a,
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

/// Store B's new prescription
pub fn mock_store_b_prescription() -> InvoiceRow {
    InvoiceRow {
        id: "store_b_prescription".to_string(),
        name_id: "testId".to_string(),
        store_id: mock_store_b().id,
        invoice_number: 1,
        r#type: InvoiceType::Prescription,
        status: InvoiceStatus::New,
        created_datetime: NaiveDate::from_ymd_opt(2024, 1, 1)
            .unwrap()
            .and_hms_opt(0, 0, 0)
            .unwrap(),
        ..Default::default()
    }
}

/// A service line (a fee) on store B's prescription
pub fn mock_store_b_prescription_service_line() -> InvoiceLineRow {
    InvoiceLineRow {
        id: "store_b_prescription_service_line".to_string(),
        invoice_id: mock_store_b_prescription().id,
        item_id: mock_default_service_item().id,
        item_name: mock_default_service_item().name,
        item_code: mock_default_service_item().code,
        r#type: InvoiceLineType::Service,
        total_before_tax: 1.0,
        total_after_tax: 1.0,
        ..Default::default()
    }
}

fn tender(id: &str, store_id: String) -> TenderRow {
    TenderRow {
        id: id.to_string(),
        store_id,
        tender_number: 1,
        status: TenderStatus::Planning,
        sourcing_type: TenderSourcingType::Competitive,
        created_datetime: NaiveDate::from_ymd_opt(2024, 1, 1)
            .unwrap()
            .and_hms_opt(0, 0, 0)
            .unwrap(),
        created_by: mock_user_account_a().id,
        ..Default::default()
    }
}

/// Store A's own tender, to name store B's tender parts from. Tenders aren't in `MockData`.
pub fn mock_store_a_tender() -> TenderRow {
    tender("store_a_tender", mock_store_a().id)
}

/// Store A's own tender, being evaluated, to name store B's quotes and lines from
pub fn mock_store_a_tender_in_evaluation() -> TenderRow {
    TenderRow {
        tender_number: 2,
        status: TenderStatus::Evaluation,
        ..tender("store_a_tender_in_evaluation", mock_store_a().id)
    }
}

/// Store B's tender, at Planning
pub fn mock_store_b_tender() -> TenderRow {
    tender("store_b_tender", mock_store_b().id)
}

/// A line on store B's tender
pub fn mock_store_b_tender_line() -> TenderLineRow {
    TenderLineRow {
        id: "store_b_tender_line".to_string(),
        tender_id: mock_store_b_tender().id,
        line_number: 1,
        item_id: mock_item_a().id,
        ..Default::default()
    }
}

/// A supplier invited to store B's tender
pub fn mock_store_b_tender_supplier() -> TenderSupplierRow {
    TenderSupplierRow {
        id: "store_b_tender_supplier".to_string(),
        tender_id: mock_store_b_tender().id,
        supplier_name_id: mock_name_a().id,
        added_by: TenderSupplierAddedBy::User,
        ..Default::default()
    }
}

/// The invited supplier's quote for the line on store B's tender
pub fn mock_store_b_tender_quote() -> TenderQuoteRow {
    TenderQuoteRow {
        id: "store_b_tender_quote".to_string(),
        tender_supplier_id: mock_store_b_tender_supplier().id,
        tender_line_id: mock_store_b_tender_line().id,
        evaluation_outcome: TenderQuoteEvaluationOutcome::NotEvaluated,
        offered_number_of_packs: 1.0,
        offered_pack_size: 1.0,
        price_per_pack: 1.0,
        currency_id: currency_a().id,
        ..Default::default()
    }
}

/// A document from the invited supplier on store B's tender
pub fn mock_store_b_tender_document() -> TenderDocumentRow {
    TenderDocumentRow {
        id: "store_b_tender_document".to_string(),
        tender_id: mock_store_b_tender().id,
        tender_supplier_id: Some(mock_store_b_tender_supplier().id),
        purpose: TenderDocumentPurpose::FromSupplier,
        ..Default::default()
    }
}

/// The one version of store B's tender document
pub fn mock_store_b_tender_document_version() -> TenderDocumentVersionRow {
    TenderDocumentVersionRow {
        id: "store_b_tender_document_version".to_string(),
        tender_document_id: mock_store_b_tender_document().id,
        file_name: "quote.pdf".to_string(),
        total_bytes: 1,
        created_datetime: NaiveDate::from_ymd_opt(2024, 1, 1)
            .unwrap()
            .and_hms_opt(0, 0, 0)
            .unwrap(),
        created_by: mock_user_account_a().id,
        ..Default::default()
    }
}

/// A document for the invited supplier's quote on store B's tender
pub fn mock_store_b_tender_quote_document() -> TenderDocumentRow {
    TenderDocumentRow {
        id: "store_b_tender_quote_document".to_string(),
        tender_id: mock_store_b_tender().id,
        tender_quote_id: Some(mock_store_b_tender_quote().id),
        purpose: TenderDocumentPurpose::ItemSpecific,
        ..Default::default()
    }
}

/// The one version of store B's quote document
pub fn mock_store_b_tender_quote_document_version() -> TenderDocumentVersionRow {
    TenderDocumentVersionRow {
        id: "store_b_tender_quote_document_version".to_string(),
        tender_document_id: mock_store_b_tender_quote_document().id,
        file_name: "item.pdf".to_string(),
        ..mock_store_b_tender_document_version()
    }
}

/// The store B records `MockData` can hold. The stock relocations aren't among them.
pub fn mock_cross_store_data() -> MockData {
    MockData {
        purchase_order_line: vec![mock_store_b_purchase_order_line()],
        requisitions: vec![mock_store_b_response_requisition()],
        assets: vec![mock_store_b_asset()],
        invoices: vec![mock_store_b_prescription()],
        invoice_lines: vec![mock_store_b_prescription_service_line()],
        ..Default::default()
    }
}
