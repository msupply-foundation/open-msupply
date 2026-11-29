use chrono::Utc;
use repository::{
    SyncFileReferenceRow, SyncFileReferenceRowRepository, TenderDocumentPurpose, TenderDocumentRow,
    TenderDocumentRowRepository, TenderLineRowRepository, TenderQuoteRow, TenderQuoteRowRepository,
    TenderRow, TenderRowRepository, TenderStatus, TenderSupplierAddedBy,
    TenderSupplierRowRepository,
    mock::{
        MockDataInserts, currency_b, mock_item_a, mock_item_b, mock_name_a, mock_name_b,
        mock_store_a, mock_store_b, mock_user_account_a,
    },
    test_db::setup_all,
};

use crate::{
    service_provider::ServiceProvider,
    tender::test_util::{
        LineQuantity, tender_at_status, tender_line_row, tender_quote_row, tender_supplier_row,
    },
    tender_document::TENDER_DOCUMENT_TABLE_NAME,
    tender_quote::{GetTenderQuotesError, TenderQuoteDetail, TenderQuotesFilter},
};

const TENDER: &str = "quotes_tender";

#[actix_rt::test]
async fn reading_a_tenders_quotes() {
    let (_, connection, connection_manager, _) =
        setup_all("tender_quotes_read", MockDataInserts::all()).await;
    TenderRowRepository::new(&connection)
        .upsert_one(&TenderRow {
            ..tender_at_status(TENDER, 1, TenderStatus::ResponsesReceived)
        })
        .unwrap();
    let lines = TenderLineRowRepository::new(&connection);
    lines
        .upsert_one(&repository::TenderLineRow {
            item_name: Some("Amoxicillin as confirmed".to_string()),
            ..tender_line_row(
                "quotes_line_1",
                TENDER,
                1,
                &mock_item_a().id,
                LineQuantity::None,
            )
        })
        .unwrap();
    lines
        .upsert_one(&tender_line_row(
            "quotes_line_2",
            TENDER,
            2,
            &mock_item_b().id,
            LineQuantity::None,
        ))
        .unwrap();
    let suppliers = TenderSupplierRowRepository::new(&connection);
    for (id, name) in [
        ("quotes_supplier_b", mock_name_b().id),
        ("quotes_supplier_a", mock_name_a().id),
    ] {
        suppliers
            .upsert_one(&tender_supplier_row(
                id,
                TENDER,
                &name,
                TenderSupplierAddedBy::User,
                None,
            ))
            .unwrap();
    }
    let quotes = TenderQuoteRowRepository::new(&connection);
    for (id, supplier, line) in [
        ("quote_b2", "quotes_supplier_b", "quotes_line_2"),
        ("quote_a2", "quotes_supplier_a", "quotes_line_2"),
        ("quote_b1", "quotes_supplier_b", "quotes_line_1"),
        ("quote_a1", "quotes_supplier_a", "quotes_line_1"),
    ] {
        quotes
            .upsert_one(&TenderQuoteRow {
                currency_id: currency_b().id,
                ..tender_quote_row(id, supplier, line)
            })
            .unwrap();
    }
    // Quote a1 has a photo with a version, and an attachment whose only version was removed.
    for (document_id, deleted) in [("photo", None), ("removed", Some(Utc::now().naive_utc()))] {
        TenderDocumentRowRepository::new(&connection)
            .upsert_one(&TenderDocumentRow {
                id: document_id.to_string(),
                tender_id: TENDER.to_string(),
                tender_supplier_id: None,
                tender_quote_id: Some("quote_a1".to_string()),
                tender_contract_id: None,
                purpose: TenderDocumentPurpose::ItemSpecific,
                hsh_file_id: None,
            })
            .unwrap();
        SyncFileReferenceRowRepository::new(&connection)
            .upsert_one(&SyncFileReferenceRow {
                id: format!("{document_id}_v1"),
                table_name: TENDER_DOCUMENT_TABLE_NAME.to_string(),
                record_id: document_id.to_string(),
                file_name: format!("{document_id}.jpg"),
                created_datetime: Utc::now().naive_utc(),
                deleted_datetime: deleted,
                ..Default::default()
            })
            .unwrap();
    }

    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let read = |store_id: &str, filter: TenderQuotesFilter| {
        service_provider
            .tender_quote_service
            .get_tender_quotes(&context, store_id, TENDER, filter)
    };
    let ids = |quotes: Vec<TenderQuoteDetail>| -> Vec<String> {
        quotes.into_iter().map(|quote| quote.quote.id).collect()
    };
    let store_a = mock_store_a().id;

    // Every quote, in line-number then supplier-name order.
    assert_eq!(
        ids(read(&store_a, TenderQuotesFilter::default()).unwrap()),
        vec!["quote_a1", "quote_b1", "quote_a2", "quote_b2"]
    );
    // An invited supplier's quotes, in line-number order.
    assert_eq!(
        ids(read(
            &store_a,
            TenderQuotesFilter {
                tender_supplier_id: Some("quotes_supplier_b".to_string()),
                ..Default::default()
            }
        )
        .unwrap()),
        vec!["quote_b1", "quote_b2"]
    );
    // A line's quotes, in supplier-name order.
    let line_1 = read(
        &store_a,
        TenderQuotesFilter {
            tender_line_id: Some("quotes_line_1".to_string()),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(ids(line_1.clone()), vec!["quote_a1", "quote_b1"]);

    let a1 = &line_1[0];
    assert_eq!(a1.supplier_name, "name_a");
    assert_eq!(a1.supplier_name_id, mock_name_a().id);
    assert_eq!(a1.line_number, 1);
    assert_eq!(a1.item_code, mock_item_a().code);
    assert_eq!(a1.item_name, "Amoxicillin as confirmed");
    assert_eq!(a1.currency_code, "EUR");
    assert_eq!(a1.document_count, 1);
    assert_eq!(line_1[1].document_count, 0);
    let b2 = read(
        &store_a,
        TenderQuotesFilter {
            tender_line_id: Some("quotes_line_2".to_string()),
            tender_supplier_id: Some("quotes_supplier_b".to_string()),
        },
    )
    .unwrap();
    assert_eq!(b2.len(), 1);
    // Before confirmation keeps a name, the line shows the item's own.
    assert_eq!(b2[0].item_name, mock_item_b().name);

    // Another store's tender is as good as missing.
    assert_eq!(
        read(&mock_store_b().id, TenderQuotesFilter::default()),
        Err(GetTenderQuotesError::NotThisStoreTender)
    );
    assert_eq!(
        service_provider.tender_quote_service.get_tender_quotes(
            &context,
            &store_a,
            "missing",
            TenderQuotesFilter::default()
        ),
        Err(GetTenderQuotesError::TenderDoesNotExist)
    );
}
