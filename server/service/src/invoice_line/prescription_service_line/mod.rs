//! Service lines (charges that aren't stock, such as a consultation fee) on a
//! prescription. Modelled on the outbound shipment's service lines, but scoped
//! to prescriptions so the prescription permission covers them.

mod delete;
pub use self::delete::*;

mod insert;
pub use self::insert::*;

mod update;
pub use self::update::*;

#[cfg(test)]
pub(crate) mod test_data {
    use repository::{
        InvoiceLineRow, InvoiceLineType, InvoiceRow, InvoiceStatus, InvoiceType,
        mock::{MockData, mock_default_service_item, mock_patient, mock_store_a},
    };

    pub fn prescription_new() -> InvoiceRow {
        InvoiceRow {
            id: "psl_prescription_new".to_string(),
            name_id: mock_patient().id,
            store_id: mock_store_a().id,
            r#type: InvoiceType::Prescription,
            status: InvoiceStatus::New,
            // Prescriptions are made in the home currency (mock currency_a)
            currency_id: Some("currency_a".to_string()),
            currency_rate: 1.0,
            ..Default::default()
        }
    }

    pub fn prescription_picked() -> InvoiceRow {
        InvoiceRow {
            id: "psl_prescription_picked".to_string(),
            status: InvoiceStatus::Picked,
            ..prescription_new()
        }
    }

    pub fn prescription_verified() -> InvoiceRow {
        InvoiceRow {
            id: "psl_prescription_verified".to_string(),
            status: InvoiceStatus::Verified,
            ..prescription_new()
        }
    }

    pub fn service_line(id: &str, invoice_id: &str) -> InvoiceLineRow {
        InvoiceLineRow {
            id: id.to_string(),
            invoice_id: invoice_id.to_string(),
            item_id: mock_default_service_item().id,
            item_code: mock_default_service_item().code,
            item_name: mock_default_service_item().name,
            r#type: InvoiceLineType::Service,
            total_before_tax: 5.0,
            total_after_tax: 5.0,
            ..Default::default()
        }
    }

    pub fn new_service_line() -> InvoiceLineRow {
        service_line("psl_new_service_line", &prescription_new().id)
    }

    pub fn picked_service_line() -> InvoiceLineRow {
        service_line("psl_picked_service_line", &prescription_picked().id)
    }

    pub fn verified_service_line() -> InvoiceLineRow {
        service_line("psl_verified_service_line", &prescription_verified().id)
    }

    pub fn extra_data() -> MockData {
        MockData {
            invoices: vec![
                prescription_new(),
                prescription_picked(),
                prescription_verified(),
            ],
            invoice_lines: vec![
                new_service_line(),
                picked_service_line(),
                verified_service_line(),
            ],
            ..Default::default()
        }
    }
}
