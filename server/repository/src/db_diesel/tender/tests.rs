//! Row round-trips for the tender tables' columns, and the query repositories' filters and sorts.

use chrono::{NaiveDate, NaiveDateTime};

use crate::{
    EqualFilter, NameRow, NameRowRepository, Pagination, StringFilter, TenderDocumentVersionRow,
    TenderDocumentVersionRowRepository, TenderExchangeRateFilter, TenderExchangeRateRepository,
    TenderExchangeRateRow, TenderExchangeRateRowRepository, TenderLineFilter, TenderLineRepository,
    TenderLineRow, TenderLineRowRepository, TenderLineSort, TenderLineSortField,
    TenderQuoteEvaluationOutcome, TenderQuoteFilter, TenderQuoteRepository, TenderQuoteRow,
    TenderQuoteRowRepository, TenderQuoteSort, TenderQuoteSortField, TenderRow,
    TenderRowRepository, TenderSupplierAddedBy, TenderSupplierFilter, TenderSupplierRepository,
    TenderSupplierRow, TenderSupplierRowRepository, TenderSupplierSort, TenderSupplierSortField,
    mock::{
        MockDataInserts, currency_a, currency_b, mock_item_a, mock_item_b, mock_name_a,
        mock_name_b, mock_store_a, mock_user_account_a,
    },
    test_db::setup_all,
};

fn datetime(day: u32) -> NaiveDateTime {
    NaiveDate::from_ymd_opt(2026, 3, day)
        .unwrap()
        .and_hms_opt(9, 30, 0)
        .unwrap()
}

fn tender(id: &str, number: i64) -> TenderRow {
    TenderRow {
        id: id.to_string(),
        store_id: mock_store_a().id,
        tender_number: number,
        created_datetime: datetime(1),
        created_by: mock_user_account_a().id,
        ..Default::default()
    }
}

fn line(id: &str, tender_id: &str, number: i64, item_id: &str) -> TenderLineRow {
    TenderLineRow {
        id: id.to_string(),
        tender_id: tender_id.to_string(),
        line_number: number,
        item_id: item_id.to_string(),
        ..Default::default()
    }
}

fn supplier(id: &str, tender_id: &str, name_id: &str) -> TenderSupplierRow {
    TenderSupplierRow {
        id: id.to_string(),
        tender_id: tender_id.to_string(),
        supplier_name_id: name_id.to_string(),
        ..Default::default()
    }
}

fn quote(id: &str, supplier_id: &str, line_id: &str) -> TenderQuoteRow {
    TenderQuoteRow {
        id: id.to_string(),
        tender_supplier_id: supplier_id.to_string(),
        tender_line_id: line_id.to_string(),
        offered_number_of_packs: 10.0,
        offered_pack_size: 1.0,
        price_per_pack: 2.5,
        currency_id: currency_a().id,
        shelf_life: "24 months".to_string(),
        manufacturer: "Maker".to_string(),
        delivery_time: "6 weeks".to_string(),
        delivery_method: "SEA".to_string(),
        ..Default::default()
    }
}

fn ids<T>(rows: Vec<T>, id: impl Fn(&T) -> &str) -> Vec<String> {
    rows.iter().map(|row| id(row).to_string()).collect()
}

#[actix_rt::test]
async fn tender_rows_keep_every_column() {
    let (_, connection, _, _) =
        setup_all("tender_rows_keep_every_column", MockDataInserts::all()).await;

    let tender_row = TenderRow {
        exchange_rates_confirmed_datetime: Some(datetime(5)),
        ..tender("tender", 1)
    };
    TenderRowRepository::new(&connection)
        .upsert_one(&tender_row)
        .unwrap();
    assert_eq!(
        TenderRowRepository::new(&connection)
            .find_one_by_id_any_store("tender")
            .unwrap(),
        Some(tender_row)
    );

    let line_row = TenderLineRow {
        item_name: Some("Item A".to_string()),
        unit_name: Some("Tablet".to_string()),
        product_specifications: Some("500mg".to_string()),
        pack_size: Some(100.0),
        number_of_packs: Some(12),
        total_quantity: Some(1200.0),
        supply_conditions: Some("Cold chain".to_string()),
        internal_comment: Some("Last year short".to_string()),
        estimated_price_per_unit: Some(0.15),
        evaluation_note: Some("Compare shelf lives".to_string()),
        is_ranked_by_hand: true,
        ..line("line", "tender", 1, &mock_item_a().id)
    };
    TenderLineRowRepository::new(&connection)
        .upsert_one(&line_row)
        .unwrap();
    assert_eq!(
        TenderLineRowRepository::new(&connection)
            .find_one_by_id_any_store("line")
            .unwrap(),
        Some(line_row)
    );

    let supplier_row = TenderSupplierRow {
        added_by: TenderSupplierAddedBy::Hsh,
        date_sent: NaiveDate::from_ymd_opt(2026, 3, 2),
        date_responded: NaiveDate::from_ymd_opt(2026, 3, 9),
        supplier_reference: Some("SUP-REF-1".to_string()),
        valid_until_date: NaiveDate::from_ymd_opt(2026, 6, 30),
        supplier_comment: Some("Prices hold for 90 days".to_string()),
        notes: Some("Called to confirm".to_string()),
        quotes_file_name: Some("quotes.xlsx".to_string()),
        quotes_loaded_datetime: Some(datetime(10)),
        ..supplier("supplier", "tender", &mock_name_a().id)
    };
    TenderSupplierRowRepository::new(&connection)
        .upsert_one(&supplier_row)
        .unwrap();
    assert_eq!(
        TenderSupplierRowRepository::new(&connection)
            .find_one_by_id_any_store("supplier")
            .unwrap(),
        Some(supplier_row)
    );

    let quote_row = TenderQuoteRow {
        evaluation_outcome: TenderQuoteEvaluationOutcome::Acceptable,
        is_preferred: true,
        rank: Some(1),
        change_reason: Some("Typo".to_string()),
        supplier_reference: Some("Q-7".to_string()),
        offered_number_of_packs: 12.0,
        offered_pack_size: 100.0,
        price_per_pack: 14.75,
        currency_id: currency_b().id,
        shelf_life: "Expiry 2028-01".to_string(),
        manufacturer: "pharma co ".to_string(),
        // The manufacturer link reads back through the name link
        manufacturer_id: Some(mock_name_b().id),
        delivery_time: "9 weeks, by courier".to_string(),
        delivery_method: "Courier".to_string(),
        supplier_comment: Some("Bulk discount".to_string()),
        price_adjustment_percent: 12.5,
        evaluator_comment: Some("Freight included".to_string()),
        ..quote("quote", "supplier", "line")
    };
    TenderQuoteRowRepository::new(&connection)
        .upsert_one(&quote_row)
        .unwrap();
    assert_eq!(
        TenderQuoteRowRepository::new(&connection)
            .find_one_by_id_any_store("quote")
            .unwrap(),
        Some(quote_row)
    );
}

/// Two tenders: "tender" has lines 1 (item A, no quantity) and 2 (item B, a quantity), two
/// suppliers (name A and B) and three quotes; "other" has one line, supplier and quote.
async fn seeded(db_name: &str) -> crate::StorageConnection {
    let (_, connection, _, _) = setup_all(db_name, MockDataInserts::all()).await;
    let tenders = TenderRowRepository::new(&connection);
    tenders.upsert_one(&tender("tender", 1)).unwrap();
    tenders.upsert_one(&tender("other", 2)).unwrap();

    let lines = TenderLineRowRepository::new(&connection);
    lines
        .upsert_one(&line("line_2", "tender", 2, &mock_item_b().id))
        .unwrap();
    lines
        .upsert_one(&TenderLineRow {
            total_quantity: Some(50.0),
            ..line("line_2", "tender", 2, &mock_item_b().id)
        })
        .unwrap();
    lines
        .upsert_one(&line("line_1", "tender", 1, &mock_item_a().id))
        .unwrap();
    lines
        .upsert_one(&line("other_line", "other", 1, &mock_item_a().id))
        .unwrap();

    let suppliers = TenderSupplierRowRepository::new(&connection);
    suppliers
        .upsert_one(&supplier("supplier_b", "tender", &mock_name_b().id))
        .unwrap();
    suppliers
        .upsert_one(&supplier("supplier_a", "tender", &mock_name_a().id))
        .unwrap();
    suppliers
        .upsert_one(&supplier("other_supplier", "other", &mock_name_a().id))
        .unwrap();

    let quotes = TenderQuoteRowRepository::new(&connection);
    quotes
        .upsert_one(&TenderQuoteRow {
            evaluation_outcome: TenderQuoteEvaluationOutcome::Acceptable,
            is_preferred: true,
            currency_id: currency_b().id,
            ..quote("quote_b_1", "supplier_b", "line_1")
        })
        .unwrap();
    quotes
        .upsert_one(&TenderQuoteRow {
            evaluation_outcome: TenderQuoteEvaluationOutcome::Disqualified,
            ..quote("quote_a_2", "supplier_a", "line_2")
        })
        .unwrap();
    quotes
        .upsert_one(&quote("quote_a_1", "supplier_a", "line_1"))
        .unwrap();
    quotes
        .upsert_one(&quote("other_quote", "other_supplier", "other_line"))
        .unwrap();

    connection
}

#[actix_rt::test]
async fn tender_line_filters_and_sorts() {
    let connection = seeded("tender_line_filters_and_sorts").await;
    let repository = TenderLineRepository::new(&connection);
    let line_ids =
        |filter: TenderLineFilter| ids(repository.query_by_filter(filter).unwrap(), |row| &row.id);
    let in_tender =
        || TenderLineFilter::new().tender_id(EqualFilter::equal_to("tender".to_string()));

    assert_eq!(line_ids(in_tender()), vec!["line_1", "line_2"]);
    assert_eq!(
        line_ids(in_tender().item_code_or_name(StringFilter::like("item_b_CODE"))),
        vec!["line_2"]
    );
    assert_eq!(
        line_ids(in_tender().item_code_or_name(StringFilter::like("item a"))),
        vec!["line_1"]
    );
    assert_eq!(
        line_ids(in_tender().total_quantity_is_null(true)),
        vec!["line_1"]
    );
    assert_eq!(
        line_ids(in_tender().total_quantity_is_null(false)),
        vec!["line_2"]
    );
    assert_eq!(
        line_ids(TenderLineFilter::new().item_id(EqualFilter::equal_any(vec![mock_item_a().id]))),
        vec!["other_line", "line_1"]
    );
    assert_eq!(repository.count(Some(in_tender())).unwrap(), 2);
    assert_eq!(
        repository
            .count(Some(
                in_tender().item_code_or_name(StringFilter::like("item_b"))
            ))
            .unwrap(),
        1
    );

    // Once confirmed the list shows the name kept on the line, so a search finds that name
    // as well as the item's current one.
    TenderLineRowRepository::new(&connection)
        .upsert_one(&TenderLineRow {
            item_name: Some("Name at confirmation".to_string()),
            ..line("line_1", "tender", 1, &mock_item_a().id)
        })
        .unwrap();
    assert_eq!(
        line_ids(in_tender().item_code_or_name(StringFilter::like("at confirm"))),
        vec!["line_1"]
    );
    assert_eq!(
        line_ids(in_tender().item_code_or_name(StringFilter::like("item a"))),
        vec!["line_1"]
    );

    let sorted = repository
        .query(
            Pagination::all(),
            Some(in_tender()),
            Some(TenderLineSort {
                key: TenderLineSortField::LineNumber,
                desc: Some(true),
            }),
        )
        .unwrap();
    assert_eq!(ids(sorted, |row| &row.id), vec!["line_2", "line_1"]);
}

#[actix_rt::test]
async fn tender_supplier_filters_and_sorts() {
    let connection = seeded("tender_supplier_filters_and_sorts").await;
    let repository = TenderSupplierRepository::new(&connection);
    let supplier_ids = |filter: TenderSupplierFilter| {
        ids(repository.query_by_filter(filter).unwrap(), |row| &row.id)
    };

    // Supplier name order: name_a before name_b
    assert_eq!(
        supplier_ids(
            TenderSupplierFilter::new().tender_id(EqualFilter::equal_to("tender".to_string()))
        ),
        vec!["supplier_a", "supplier_b"]
    );
    assert_eq!(
        supplier_ids(
            TenderSupplierFilter::new().id(EqualFilter::equal_to("supplier_b".to_string()))
        ),
        vec!["supplier_b"]
    );
    assert_eq!(
        supplier_ids(
            TenderSupplierFilter::new().name_id(EqualFilter::equal_any(vec![mock_name_a().id]))
        ),
        vec!["other_supplier", "supplier_a"]
    );
    assert_eq!(
        repository
            .count(Some(
                TenderSupplierFilter::new().tender_id(EqualFilter::equal_to("other".to_string()))
            ))
            .unwrap(),
        1
    );

    let sorted = repository
        .query(
            Pagination::all(),
            Some(
                TenderSupplierFilter::new().tender_id(EqualFilter::equal_to("tender".to_string())),
            ),
            Some(TenderSupplierSort {
                key: TenderSupplierSortField::SupplierName,
                desc: Some(true),
            }),
        )
        .unwrap();
    assert_eq!(ids(sorted, |row| &row.id), vec!["supplier_b", "supplier_a"]);
}

#[actix_rt::test]
async fn tender_quote_filters_and_sorts() {
    let connection = seeded("tender_quote_filters_and_sorts").await;
    let repository = TenderQuoteRepository::new(&connection);
    let quote_ids =
        |filter: TenderQuoteFilter| ids(repository.query_by_filter(filter).unwrap(), |row| &row.id);
    let in_tender =
        || TenderQuoteFilter::new().tender_id(EqualFilter::equal_to("tender".to_string()));

    // Line number, then supplier name
    assert_eq!(
        quote_ids(in_tender()),
        vec!["quote_a_1", "quote_b_1", "quote_a_2"]
    );
    assert_eq!(
        quote_ids(TenderQuoteFilter::new().id(EqualFilter::equal_to("quote_a_2".to_string()))),
        vec!["quote_a_2"]
    );
    assert_eq!(
        quote_ids(in_tender().tender_line_id(EqualFilter::equal_to("line_1".to_string()))),
        vec!["quote_a_1", "quote_b_1"]
    );
    assert_eq!(
        quote_ids(in_tender().tender_supplier_id(EqualFilter::equal_to("supplier_a".to_string()))),
        vec!["quote_a_1", "quote_a_2"]
    );
    assert_eq!(
        quote_ids(TenderQuoteFilter::new().name_id(EqualFilter::equal_any(vec![mock_name_b().id]))),
        vec!["quote_b_1"]
    );
    assert_eq!(
        quote_ids(in_tender().currency_id(EqualFilter::equal_any(vec![currency_b().id]))),
        vec!["quote_b_1"]
    );
    assert_eq!(
        quote_ids(in_tender().evaluation_outcome(EqualFilter::equal_any(vec![
            TenderQuoteEvaluationOutcome::Acceptable,
            TenderQuoteEvaluationOutcome::Disqualified,
        ]))),
        vec!["quote_b_1", "quote_a_2"]
    );
    assert_eq!(
        quote_ids(
            in_tender().evaluation_outcome(TenderQuoteEvaluationOutcome::NotEvaluated.equal_to())
        ),
        vec!["quote_a_1"]
    );
    assert_eq!(
        quote_ids(in_tender().is_preferred(EqualFilter::equal_any(vec![true]))),
        vec!["quote_b_1"]
    );
    assert_eq!(repository.count(Some(in_tender())).unwrap(), 3);

    let by_supplier = repository
        .query(
            Pagination::all(),
            Some(in_tender()),
            Some(TenderQuoteSort {
                key: TenderQuoteSortField::SupplierName,
                desc: None,
            }),
        )
        .unwrap();
    assert_eq!(
        ids(by_supplier, |row| &row.id),
        vec!["quote_a_1", "quote_a_2", "quote_b_1"]
    );
}

#[actix_rt::test]
async fn tender_quote_supplier_ties_ignore_case() {
    let connection = seeded("tender_quote_supplier_ties_ignore_case").await;
    // Upper case sorts before lower case in a case-sensitive order, so "Name_B" would come
    // before "name_a" there.
    NameRowRepository::new(&connection)
        .upsert_one(&NameRow {
            name: "Name_B".to_string(),
            ..mock_name_b()
        })
        .unwrap();
    let quotes = TenderQuoteRepository::new(&connection)
        .query_by_filter(
            TenderQuoteFilter::new().tender_line_id(EqualFilter::equal_to("line_1".to_string())),
        )
        .unwrap();
    assert_eq!(ids(quotes, |row| &row.id), vec!["quote_a_1", "quote_b_1"]);
}

#[actix_rt::test]
async fn tender_exchange_rate_filters() {
    let (_, connection, _, _) =
        setup_all("tender_exchange_rate_filters", MockDataInserts::all()).await;
    let tenders = TenderRowRepository::new(&connection);
    tenders.upsert_one(&tender("tender", 1)).unwrap();
    tenders.upsert_one(&tender("other", 2)).unwrap();
    let rates = TenderExchangeRateRowRepository::new(&connection);
    for (id, tender_id, currency_id) in [
        ("rate_b", "tender", currency_b().id),
        ("rate_a", "tender", currency_a().id),
        ("other_rate", "other", currency_b().id),
    ] {
        rates
            .upsert_one(&TenderExchangeRateRow {
                id: id.to_string(),
                tender_id: tender_id.to_string(),
                currency_id,
                rate: 1.5,
                rate_date: NaiveDate::from_ymd_opt(2026, 3, 1).unwrap(),
            })
            .unwrap();
    }

    let repository = TenderExchangeRateRepository::new(&connection);
    let rate_ids = |filter: TenderExchangeRateFilter| {
        ids(repository.query_by_filter(filter).unwrap(), |row| &row.id)
    };
    let mut in_tender = rate_ids(
        TenderExchangeRateFilter::new().tender_id(EqualFilter::equal_to("tender".to_string())),
    );
    in_tender.sort();
    assert_eq!(in_tender, vec!["rate_a", "rate_b"]);
    assert_eq!(
        rate_ids(
            TenderExchangeRateFilter::new()
                .tender_id(EqualFilter::equal_to("tender".to_string()))
                .currency_id(EqualFilter::equal_to(currency_b().id))
        ),
        vec!["rate_b"]
    );
    let mut in_currency_b = rate_ids(
        TenderExchangeRateFilter::new().currency_id(EqualFilter::equal_any(vec![currency_b().id])),
    );
    in_currency_b.sort();
    assert_eq!(in_currency_b, vec!["other_rate", "rate_b"]);
    assert_eq!(
        repository
            .count(Some(
                TenderExchangeRateFilter::new()
                    .tender_id(EqualFilter::equal_to("other".to_string()))
            ))
            .unwrap(),
        1
    );
}

#[actix_rt::test]
async fn tender_document_versions_by_document() {
    let (_, connection, _, _) = setup_all(
        "tender_document_versions_by_document",
        MockDataInserts::all(),
    )
    .await;
    let versions = TenderDocumentVersionRowRepository::new(&connection);
    let version = |id: &str, document_id: &str, day: u32| TenderDocumentVersionRow {
        id: id.to_string(),
        tender_document_id: document_id.to_string(),
        file_name: format!("{id}.pdf"),
        mime_type: Some("application/pdf".to_string()),
        total_bytes: 1024,
        created_datetime: datetime(day),
        created_by: mock_user_account_a().id,
        removed_datetime: None,
    };
    let first = version("first", "document", 2);
    for row in [
        version("second", "document", 3),
        first.clone(),
        version("removed", "document", 4),
        version("other", "other_document", 1),
    ] {
        versions.upsert_one(&row).unwrap();
    }
    assert_eq!(
        versions.find_one_by_id_any_store("first").unwrap(),
        Some(first)
    );

    // A removed version keeps the time it was first removed
    versions.mark_removed("removed", datetime(5)).unwrap();
    versions.mark_removed("removed", datetime(6)).unwrap();
    let removed = versions
        .find_one_by_id_any_store("removed")
        .unwrap()
        .unwrap();
    assert_eq!(removed.removed_datetime, Some(datetime(5)));

    // Oldest first, without removed versions
    let listed = |document_ids: &[&str]| {
        let document_ids: Vec<String> = document_ids.iter().map(|id| id.to_string()).collect();
        ids(
            versions.find_many_by_document_ids(&document_ids).unwrap(),
            |row| &row.id,
        )
    };
    assert_eq!(listed(&["document"]), vec!["first", "second"]);
    assert_eq!(
        listed(&["document", "other_document"]),
        vec!["other", "first", "second"]
    );

    versions
        .mark_removed_by_document_ids(&["document".to_string()], datetime(7))
        .unwrap();
    assert_eq!(listed(&["document", "other_document"]), vec!["other"]);
    let removed = versions
        .find_one_by_id_any_store("removed")
        .unwrap()
        .unwrap();
    assert_eq!(removed.removed_datetime, Some(datetime(5)));
    let first = versions.find_one_by_id_any_store("first").unwrap().unwrap();
    assert_eq!(first.removed_datetime, Some(datetime(7)));
}
