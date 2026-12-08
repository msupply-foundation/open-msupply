use chrono::Utc;
use repository::{
    ActivityLogType, TenderDocumentPurpose, TenderDocumentRow, TenderDocumentRowRepository,
    TenderDocumentVersionRow, TenderDocumentVersionRowRepository, TenderLineRowRepository,
    TenderQuoteRowRepository, TenderRowRepository, TenderStatus, TenderSupplierAddedBy,
    TenderSupplierRowRepository,
    mock::{MockDataInserts, mock_item_a, mock_store_a, mock_user_account_a},
    test_db::setup_all,
};
use serde_json::{Value, json};

use crate::{
    service_provider::ServiceProvider,
    tender::test_util::{
        LineQuantity, tender_at_status, tender_line_row, tender_logs, tender_quote_row,
        tender_supplier_row,
    },
    tender_supplier::{
        DeleteTenderSupplierError as Error,
        test_util::{SUPPLIER_A, SUPPLIER_B, SUPPLIER_C, seed_supplier_names},
    },
};

#[actix_rt::test]
async fn remove_tender_suppliers() {
    let (_, connection, connection_manager, _) =
        setup_all("remove_tender_suppliers", MockDataInserts::all()).await;
    seed_supplier_names(&connection);
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let service = &service_provider.tender_supplier_service;
    let store_id = mock_store_a().id;
    let suppliers = TenderSupplierRowRepository::new(&connection);
    let versions = TenderDocumentVersionRowRepository::new(&connection);
    let documents = TenderDocumentRowRepository::new(&connection);
    let quotes = TenderQuoteRowRepository::new(&connection);

    TenderRowRepository::new(&connection)
        .upsert_one(&tender_at_status(
            "award",
            1,
            TenderStatus::NegotiationAndAward,
        ))
        .unwrap();
    TenderRowRepository::new(&connection)
        .upsert_one(&tender_at_status("finalised", 2, TenderStatus::Finalised))
        .unwrap();
    TenderLineRowRepository::new(&connection)
        .upsert_one(&tender_line_row(
            "award_line",
            "award",
            1,
            &mock_item_a().id,
            LineQuantity::None,
        ))
        .unwrap();
    for (id, tender_id, name_id, added_by) in [
        ("plain", "award", SUPPLIER_A, TenderSupplierAddedBy::User),
        ("quoted", "award", SUPPLIER_B, TenderSupplierAddedBy::User),
        ("from_hsh", "award", SUPPLIER_C, TenderSupplierAddedBy::Hsh),
        (
            "finalised_a",
            "finalised",
            SUPPLIER_A,
            TenderSupplierAddedBy::User,
        ),
    ] {
        suppliers
            .upsert_one(&tender_supplier_row(id, tender_id, name_id, added_by, None))
            .unwrap();
    }
    quotes
        .upsert_one(&tender_quote_row("quote", "quoted", "award_line"))
        .unwrap();
    // The plain supplier's document, with two versions.
    documents
        .upsert_one(&TenderDocumentRow {
            id: "plain_document".to_string(),
            tender_id: "award".to_string(),
            tender_supplier_id: Some("plain".to_string()),
            purpose: TenderDocumentPurpose::FromSupplier,
            ..Default::default()
        })
        .unwrap();
    for file_id in ["plain_file_1", "plain_file_2"] {
        versions
            .upsert_one(&TenderDocumentVersionRow {
                id: file_id.to_string(),
                tender_document_id: "plain_document".to_string(),
                file_name: "quote letter.pdf".to_string(),
                created_datetime: Utc::now().naive_utc(),
                created_by: mock_user_account_a().id,
                ..Default::default()
            })
            .unwrap();
    }

    let results = service.delete_tender_suppliers(
        &context,
        &store_id,
        vec![
            "plain".to_string(),
            "quoted".to_string(),
            "from_hsh".to_string(),
            "finalised_a".to_string(),
            "missing".to_string(),
        ],
    );
    let result = |id: &str| {
        results
            .iter()
            .find(|result| result.input == id)
            .unwrap()
            .result
            .as_ref()
            .map(String::as_str)
    };

    // covers: OMS-REG-PRCM-SRC-02.11
    // covers: OMS-REG-PRCM-SRC-02.33
    assert_eq!(result("plain"), Ok("plain"));
    assert!(
        suppliers
            .find_one_by_id_any_store("plain")
            .unwrap()
            .is_none()
    );

    // covers: OMS-REG-PRCM-SRC-02.15
    // Each version is marked removed, and the document goes with its supplier.
    for file_id in ["plain_file_1", "plain_file_2"] {
        assert!(
            versions
                .find_one_by_id_any_store(file_id)
                .unwrap()
                .unwrap()
                .removed_datetime
                .is_some(),
            "{file_id}"
        );
    }
    assert!(
        documents
            .find_one_by_id_any_store("plain_document")
            .unwrap()
            .is_none()
    );
    assert_eq!(
        tender_logs(
            &connection,
            "award",
            ActivityLogType::TenderDocumentVersionRemoved
        )
        .len(),
        2
    );

    // covers: OMS-REG-PRCM-SRC-02.17
    let logs = tender_logs(&connection, "award", ActivityLogType::TenderSupplierRemoved);
    assert_eq!(logs.len(), 1);
    assert_eq!(
        serde_json::from_str::<Value>(logs[0].changed_to.as_ref().unwrap()).unwrap(),
        json!({ "supplier": "Name SUPA" })
    );

    // covers: OMS-REG-PRCM-SRC-02.12
    assert_eq!(result("quoted"), Err(&Error::SupplierHasQuotes));
    assert!(
        suppliers
            .find_one_by_id_any_store("quoted")
            .unwrap()
            .is_some()
    );

    // covers: OMS-REG-PRCM-SRC-02.13
    assert_eq!(result("from_hsh"), Err(&Error::SupplierAddedByHsh));
    assert!(
        suppliers
            .find_one_by_id_any_store("from_hsh")
            .unwrap()
            .is_some()
    );

    assert_eq!(result("finalised_a"), Err(&Error::TenderIsFinalised));
    assert_eq!(result("missing"), Err(&Error::TenderSupplierDoesNotExist));
    // Only the removed supplier is logged.
    assert_eq!(
        tender_logs(&connection, "award", ActivityLogType::TenderSupplierRemoved).len(),
        1
    );
    assert_eq!(
        service.delete_tender_suppliers(&context, "store_b", vec!["quoted".to_string()])[0].result,
        Err(Error::TenderSupplierDoesNotExist)
    );

    // covers: OMS-REG-PRCM-SRC-02.30
    // Once its quotes are deleted (wp13's operation; here straight through the repository), the
    // supplier can be removed.
    quotes.delete("quote").unwrap();
    assert_eq!(
        service.delete_tender_suppliers(&context, &store_id, vec!["quoted".to_string()])[0].result,
        Ok("quoted".to_string())
    );
    assert!(
        suppliers
            .find_one_by_id_any_store("quoted")
            .unwrap()
            .is_none()
    );
}
