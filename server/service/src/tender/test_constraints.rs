//! Rules the database enforces before the stage that owns each operation exists: these prove
//! the constraint rejects the row. The typed errors come with the operations.

use chrono::NaiveDate;
use repository::{
    TenderContractRow, TenderContractRowRepository, TenderDocumentPurpose, TenderDocumentRow,
    TenderDocumentRowRepository, TenderExchangeRateRow, TenderExchangeRateRowRepository,
    TenderQuoteRow, TenderQuoteRowRepository, TenderRowRepository, TenderStatus,
    TenderSupplierAddedBy, TenderSupplierRow, TenderSupplierRowRepository,
    mock::{MockDataInserts, currency_b, mock_name_a},
    test_db::setup_all,
};

use crate::tender::test_util::{seed_tender_parts, tender_row};

#[actix_rt::test]
async fn tender_part_constraints() {
    let (_, connection, _, _) = setup_all("tender_part_constraints", MockDataInserts::all()).await;
    let tenders = TenderRowRepository::new(&connection);
    tenders
        .upsert_one(&tender_row("tender", 1, TenderStatus::Planning))
        .unwrap();
    tenders
        .upsert_one(&tender_row("other", 2, TenderStatus::Planning))
        .unwrap();
    let parts = seed_tender_parts(&connection, "tender");

    // covers: OMS-REG-PRCM-01.8
    let suppliers = TenderSupplierRowRepository::new(&connection);
    let again = TenderSupplierRow {
        id: "invited_again".to_string(),
        tender_id: "tender".to_string(),
        added_by: TenderSupplierAddedBy::User,
        date_sent: None,
        supplier_name_id: mock_name_a().id,
    };
    assert!(suppliers.upsert_one(&again).is_err());

    // covers: OMS-REG-PRCM-01.9
    suppliers
        .upsert_one(&TenderSupplierRow {
            tender_id: "other".to_string(),
            ..again
        })
        .unwrap();

    // covers: OMS-REG-PRCM-01.12
    TenderQuoteRowRepository::new(&connection)
        .upsert_one(&TenderQuoteRow {
            id: "second_quote".to_string(),
            tender_supplier_id: parts.supplier_id.clone(),
            tender_line_id: parts.line_ids[0].clone(),
            ..Default::default()
        })
        .unwrap();

    // covers: OMS-REG-PRCM-01.17
    assert!(
        TenderExchangeRateRowRepository::new(&connection)
            .upsert_one(&TenderExchangeRateRow {
                id: "second_rate".to_string(),
                tender_id: "tender".to_string(),
                currency_id: currency_b().id,
                rate: 0.8,
                rate_date: NaiveDate::from_ymd_opt(2026, 2, 1).unwrap(),
            })
            .is_err()
    );

    // covers: OMS-REG-PRCM-01.18
    assert!(
        TenderContractRowRepository::new(&connection)
            .upsert_one(&TenderContractRow {
                id: "second_contract".to_string(),
                tender_supplier_id: parts.supplier_id.clone(),
            })
            .is_err()
    );

    // covers: OMS-REG-PRCM-01.19
    assert!(
        TenderDocumentRowRepository::new(&connection)
            .upsert_one(&TenderDocumentRow {
                id: "two_owners".to_string(),
                tender_id: "tender".to_string(),
                tender_supplier_id: Some(parts.supplier_id.clone()),
                tender_contract_id: Some(parts.contract_id.clone()),
                tender_quote_id: None,
                purpose: TenderDocumentPurpose::FromSupplier,
            })
            .is_err()
    );
}
