use chrono::Utc;
use repository::{
    PermissionType, StorageConnection, SyncFileReferenceRow, SyncFileReferenceRowRepository,
    TenderDeliveryMethod, TenderDocumentPurpose, TenderDocumentRow, TenderDocumentRowRepository,
    TenderLineRowRepository, TenderQuoteEvaluationOutcome, TenderQuoteRow,
    TenderQuoteRowRepository, UserPermissionRow, UserPermissionRowRepository,
    mock::{MockDataInserts, currency_a, currency_b, mock_store_a, mock_user_account_a},
    test_db::setup_all,
};

use crate::{
    service_provider::ServiceProvider,
    tender_evaluation::{
        TenderEvaluationLineDetail, TenderEvaluationLineInput, TenderEvaluationQuoteSort,
        TenderEvaluationQuoteSortField as Field, TenderEvaluationReadError,
        test_data::{EUR_RATE, TENDER, line, seed_evaluation_tender},
    },
};

fn change_quote(
    connection: &StorageConnection,
    id: &str,
    change: impl FnOnce(&mut TenderQuoteRow),
) {
    let repository = TenderQuoteRowRepository::new(connection);
    let mut quote = repository.find_one_by_id(id).unwrap().unwrap();
    change(&mut quote);
    repository.upsert_one(&quote).unwrap();
}

/// A document of the tender's, attached to a quote or a supplier, with one version, removed
/// when `removed`.
fn document(
    connection: &StorageConnection,
    id: &str,
    tender_supplier_id: Option<&str>,
    tender_quote_id: Option<&str>,
    removed: bool,
) {
    TenderDocumentRowRepository::new(connection)
        .upsert_one(&TenderDocumentRow {
            id: id.to_string(),
            tender_id: TENDER.to_string(),
            tender_supplier_id: tender_supplier_id.map(str::to_string),
            tender_quote_id: tender_quote_id.map(str::to_string),
            purpose: TenderDocumentPurpose::FromSupplier,
            ..Default::default()
        })
        .unwrap();
    SyncFileReferenceRowRepository::new(connection)
        .upsert_one(&SyncFileReferenceRow {
            id: format!("{id}_file"),
            table_name: "tender_document".to_string(),
            record_id: id.to_string(),
            file_name: "photo.jpg".to_string(),
            created_datetime: Utc::now().naive_utc(),
            deleted_datetime: removed.then(|| Utc::now().naive_utc()),
            ..Default::default()
        })
        .unwrap();
}

fn quote_ids(detail: &TenderEvaluationLineDetail) -> Vec<&str> {
    detail
        .line
        .quotes
        .iter()
        .map(|quote| quote.quote.id.as_str())
        .collect()
}

#[actix_rt::test]
async fn tender_evaluation_line_quotes_and_figures() {
    let (_, connection, connection_manager, _) = setup_all(
        "tender_evaluation_line_quotes_and_figures",
        MockDataInserts::all(),
    )
    .await;
    seed_evaluation_tender(&connection);
    document(&connection, "q5b_photo", None, Some("q5b"), false);
    document(&connection, "q5b_removed", None, Some("q5b"), true);
    document(
        &connection,
        "supplier_b_doc_1",
        Some("supplier_b"),
        None,
        false,
    );
    document(
        &connection,
        "supplier_b_doc_2",
        Some("supplier_b"),
        None,
        false,
    );
    change_quote(&connection, "q5b", |quote| {
        quote.evaluator_comment = Some("Check the shelf life".to_string());
    });
    // Supplier and quote documents are counted only for a user who can view suppliers' quotes,
    // which the evaluation API requires anyway.
    UserPermissionRowRepository::new(&connection)
        .upsert_one(&UserPermissionRow {
            id: "view_quotes".to_string(),
            user_id: mock_user_account_a().id,
            store_id: Some(mock_store_a().id),
            permission: PermissionType::TenderQuoteQuery,
            context_id: None,
        })
        .unwrap();

    let service_provider = ServiceProvider::new(connection_manager);
    let ctx = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let service = &service_provider.tender_evaluation_service;
    let read = |line_number: i64| {
        service
            .get_tender_evaluation_line(
                &ctx,
                &mock_store_a().id,
                TenderEvaluationLineInput {
                    tender_id: TENDER.to_string(),
                    tender_line_id: line(line_number),
                    sort: None,
                },
                util::date_now(),
            )
            .unwrap()
    };

    let detail = read(5);
    assert_eq!(detail.line.line.id, line(5));
    assert_eq!(detail.line.line.line_number, 5);
    // In the supplier-name order when no sort is given.
    assert_eq!(quote_ids(&detail), vec!["q5a", "q5b", "q5c"]);

    let [q5a, q5b, q5c] = &detail.line.quotes[..] else {
        panic!("three quotes");
    };
    // 1 EUR per pack of 20, 10 packs, at the tender's rate of 2.0 (not open mSupply's 0.9).
    assert_eq!(q5b.currency_code, currency_b().code);
    assert_eq!(q5b.figures.rate, Some(EUR_RATE));
    // covers: OMS-REG-PRCM-EVL-02.1
    assert_eq!(q5b.figures.price_per_pack_in_store_currency, Some(2.0));
    // covers: OMS-REG-PRCM-EVL-02.2
    assert_eq!(q5b.figures.unit_cost, Some(0.1));
    assert_eq!(q5b.figures.adjusted_unit_cost, Some(0.1));
    // covers: OMS-REG-PRCM-EVL-02.12
    assert_eq!(q5b.figures.total_in_quote_currency, 10.0);
    // covers: OMS-REG-PRCM-EVL-02.3
    assert_eq!(q5b.figures.total_in_store_currency, Some(20.0));
    // covers: OMS-REG-PRCM-EVL-02.5
    assert_eq!(q5b.figures.offered_quantity, 200.0);

    // covers: OMS-REG-PRCM-EVL-02.4
    // The home currency has no rate on the tender, and converts at 1.
    assert_eq!(q5a.currency_code, currency_a().code);
    assert_eq!(q5a.figures.rate, Some(1.0));
    assert_eq!(q5a.figures.price_per_pack_in_store_currency, Some(4.5));
    assert_eq!(q5a.figures.total_in_store_currency, Some(45.0));

    // covers: OMS-REG-PRCM-EVL-02.7, OMS-REG-PRCM-EVL-02.8
    // q5c costs least but is disqualified: q5b is lowest.
    assert_eq!(
        detail
            .line
            .quotes
            .iter()
            .map(|quote| quote.is_lowest)
            .collect::<Vec<_>>(),
        vec![false, true, false]
    );

    // The rest of what the line page shows of a quote.
    assert_eq!(q5b.supplier_name, "name_b");
    assert_eq!(
        q5b.quote.evaluator_comment.as_deref(),
        Some("Check the shelf life")
    );
    assert_eq!(
        q5b.quote.evaluation_outcome,
        TenderQuoteEvaluationOutcome::NotEvaluated
    );
    assert_eq!(q5a.quote.price_adjustment_percent, 0.0);
    assert_eq!(q5a.quote.rank, None);
    // A removed document isn't counted.
    assert_eq!((q5b.documents_count, q5b.supplier_documents_count), (1, 2));
    assert_eq!((q5c.documents_count, q5c.supplier_documents_count), (0, 2));
    assert_eq!((q5a.documents_count, q5a.supplier_documents_count), (0, 0));

    // The pager: lines 2 to 5 have quotes; line 1 has none and is passed over.
    let pager = |detail: &TenderEvaluationLineDetail| {
        (
            detail.position,
            detail.lines_with_quotes,
            detail.previous_line_id.clone(),
            detail.next_line_id.clone(),
        )
    };
    assert_eq!(pager(&detail), (Some(4), 4, Some(line(4)), None));
    assert_eq!(pager(&read(3)), (Some(2), 4, Some(line(2)), Some(line(4))));
    assert_eq!(pager(&read(2)), (Some(1), 4, None, Some(line(3))));
    assert_eq!(pager(&read(1)), (None, 4, None, None));
}

#[actix_rt::test]
async fn tender_evaluation_line_lowest_after_disqualifying() {
    let (_, connection, connection_manager, _) = setup_all(
        "tender_evaluation_line_lowest_after_disqualifying",
        MockDataInserts::all(),
    )
    .await;
    seed_evaluation_tender(&connection);
    let service_provider = ServiceProvider::new(connection_manager);
    let ctx = service_provider.basic_context().unwrap();
    let service = &service_provider.tender_evaluation_service;
    let lowest = || {
        let detail = service
            .get_tender_evaluation_line(
                &ctx,
                &mock_store_a().id,
                TenderEvaluationLineInput {
                    tender_id: TENDER.to_string(),
                    tender_line_id: line(5),
                    sort: None,
                },
                util::date_now(),
            )
            .unwrap();
        detail
            .line
            .quotes
            .into_iter()
            .filter(|quote| quote.is_lowest)
            .map(|quote| quote.quote.id)
            .collect::<Vec<_>>()
    };

    assert_eq!(lowest(), vec!["q5b"]);

    // covers: OMS-REG-PRCM-EVL-02.8
    // Disqualify the lowest: the next is lowest.
    change_quote(&connection, "q5b", |quote| {
        quote.evaluation_outcome = TenderQuoteEvaluationOutcome::Disqualified;
    });
    change_quote(&connection, "q5c", |quote| {
        quote.evaluation_outcome = TenderQuoteEvaluationOutcome::NotEvaluated;
    });
    assert_eq!(lowest(), vec!["q5c"]);

    // covers: OMS-REG-PRCM-EVL-02.9
    // Disqualify all but one: none is.
    change_quote(&connection, "q5c", |quote| {
        quote.evaluation_outcome = TenderQuoteEvaluationOutcome::Disqualified;
    });
    assert_eq!(lowest(), Vec::<String>::new());
}

#[actix_rt::test]
async fn tender_evaluation_line_sorted_by_a_column() {
    let (_, connection, connection_manager, _) = setup_all(
        "tender_evaluation_line_sorted_by_a_column",
        MockDataInserts::all(),
    )
    .await;
    seed_evaluation_tender(&connection);
    // Line 5's quotes: q5a (name_a), q5b and q5c (both name_b).
    change_quote(&connection, "q5a", |quote| {
        quote.manufacturer = "Zed".to_string();
        quote.supplier_comment = Some("Zinc".to_string());
        quote.evaluator_comment = Some("Zinc".to_string());
        quote.price_adjustment_percent = -60.0;
        quote.rank = Some(2);
    });
    change_quote(&connection, "q5b", |quote| {
        quote.manufacturer = "Acme".to_string();
        quote.brand_name = Some("B".to_string());
        quote.supplier_comment = None;
        quote.evaluator_comment = None;
        quote.evaluation_outcome = TenderQuoteEvaluationOutcome::Acceptable;
        quote.rank = Some(1);
    });
    change_quote(&connection, "q5c", |quote| {
        quote.manufacturer = "acme".to_string();
        quote.brand_name = Some("A".to_string());
        quote.supplier_comment = Some("apple".to_string());
        quote.evaluator_comment = Some("apple".to_string());
        quote.offered_number_of_packs = 5.0;
    });

    let service_provider = ServiceProvider::new(connection_manager);
    let ctx = service_provider.basic_context().unwrap();
    let service = &service_provider.tender_evaluation_service;
    let sorted = |line_number: i64, key: Field, desc: bool| {
        let detail = service
            .get_tender_evaluation_line(
                &ctx,
                &mock_store_a().id,
                TenderEvaluationLineInput {
                    tender_id: TENDER.to_string(),
                    tender_line_id: line(line_number),
                    sort: Some(TenderEvaluationQuoteSort {
                        key,
                        desc: Some(desc),
                    }),
                },
                util::date_now(),
            )
            .unwrap();
        quote_ids(&detail)
            .into_iter()
            .map(str::to_string)
            .collect::<Vec<_>>()
    };

    // covers: OMS-REG-PRCM-EVL-08.11
    // Unit costs: q5a 0.225, q5b 0.1, q5c 0.025. Adjusted: q5a 0.09 (−60%).
    // Totals in the store's currency: q5a 45, q5b 20, q5c 2.5.
    // Quantities: q5a and q5b 200, q5c 100.
    let cases = [
        // name_b's quotes by manufacturer ("Acme" and "acme" alike), then brand.
        (Field::SupplierName, false, ["q5a", "q5c", "q5b"]),
        (Field::SupplierName, true, ["q5b", "q5c", "q5a"]),
        (Field::Product, false, ["q5c", "q5b", "q5a"]),
        (Field::Product, true, ["q5a", "q5b", "q5c"]),
        // Equal quantities follow the supplier-name order either way.
        (Field::Quantity, false, ["q5c", "q5a", "q5b"]),
        (Field::Quantity, true, ["q5a", "q5b", "q5c"]),
        // No comment is last either way.
        (Field::SupplierComment, false, ["q5c", "q5a", "q5b"]),
        (Field::SupplierComment, true, ["q5a", "q5c", "q5b"]),
        (Field::UnitCost, false, ["q5c", "q5b", "q5a"]),
        (Field::UnitCost, true, ["q5a", "q5b", "q5c"]),
        (Field::Total, false, ["q5c", "q5b", "q5a"]),
        (Field::Total, true, ["q5a", "q5b", "q5c"]),
        (Field::PriceAdjustment, false, ["q5a", "q5c", "q5b"]),
        (Field::PriceAdjustment, true, ["q5c", "q5b", "q5a"]),
        (Field::AdjustedUnitCost, false, ["q5c", "q5a", "q5b"]),
        (Field::AdjustedUnitCost, true, ["q5b", "q5a", "q5c"]),
        // No rank is last either way.
        (Field::Rank, false, ["q5b", "q5a", "q5c"]),
        (Field::Rank, true, ["q5a", "q5b", "q5c"]),
        (Field::EvaluatorComment, false, ["q5c", "q5a", "q5b"]),
        (Field::EvaluatorComment, true, ["q5a", "q5c", "q5b"]),
    ];
    for (key, desc, expected) in cases {
        assert_eq!(sorted(5, key, desc), expected, "{key:?}, desc {desc}");
    }

    // Line 3 has one quote of each decision once a preferred one is added: preferred,
    // acceptable, not evaluated, disqualified.
    let mut preferred = TenderQuoteRowRepository::new(&connection)
        .find_one_by_id("q3c")
        .unwrap()
        .unwrap();
    preferred.id = "q3d".to_string();
    preferred.evaluation_outcome = TenderQuoteEvaluationOutcome::Acceptable;
    preferred.is_preferred = true;
    TenderQuoteRowRepository::new(&connection)
        .upsert_one(&preferred)
        .unwrap();
    assert_eq!(
        sorted(3, Field::Decision, false),
        ["q3d", "q3a", "q3c", "q3b"]
    );
    assert_eq!(
        sorted(3, Field::Decision, true),
        ["q3b", "q3c", "q3a", "q3d"]
    );
}

#[actix_rt::test]
async fn tender_evaluation_line_sorted_by_what_was_offered() {
    let (_, connection, connection_manager, _) = setup_all(
        "tender_evaluation_line_sorted_by_what_was_offered",
        MockDataInserts::all(),
    )
    .await;
    seed_evaluation_tender(&connection);
    // Line 5's quotes, in the supplier-name order: q5a (name_a), q5b and q5c (both name_b).
    change_quote(&connection, "q5a", |quote| {
        quote.offered_pack_size = 50.0;
        quote.shelf_life = "18 months".to_string();
        quote.manufacturer_lead_time_weeks = 4;
        quote.delivery_time_weeks = 4;
        quote.delivery_method = Some(TenderDeliveryMethod::Sea);
        quote.supplier_reference = Some("zeta".to_string());
    });
    change_quote(&connection, "q5b", |quote| {
        quote.offered_pack_size = 20.0;
        quote.shelf_life = "Long".to_string();
        quote.manufacturer_lead_time_weeks = 2;
        quote.delivery_time_weeks = 1;
        quote.delivery_method = Some(TenderDeliveryMethod::Air);
        quote.supplier_reference = None;
    });
    change_quote(&connection, "q5c", |quote| {
        quote.offered_pack_size = 10.0;
        quote.shelf_life = "3 years".to_string();
        quote.manufacturer_lead_time_weeks = 0;
        quote.delivery_time_weeks = 8;
        quote.delivery_method = Some(TenderDeliveryMethod::Road);
        quote.supplier_reference = Some("Alpha".to_string());
    });
    let lines = TenderLineRowRepository::new(&connection);
    let mut line_5 = lines.find_one_by_id(&line(5)).unwrap().unwrap();
    line_5.supply_conditions =
        Some("Delivery within 3 months. Minimum 24 months shelf life.".to_string());
    lines.upsert_one(&line_5).unwrap();

    let service_provider = ServiceProvider::new(connection_manager);
    let ctx = service_provider.basic_context().unwrap();
    let service = &service_provider.tender_evaluation_service;
    let read = |sort: Option<TenderEvaluationQuoteSort>| {
        service
            .get_tender_evaluation_line(
                &ctx,
                &mock_store_a().id,
                TenderEvaluationLineInput {
                    tender_id: TENDER.to_string(),
                    tender_line_id: line(5),
                    sort,
                },
                util::date_now(),
            )
            .unwrap()
    };

    // The shelf lives as months, and the line's as its supply conditions give it.
    // covers: OMS-REG-PRCM-EVL-02.13
    // covers: OMS-REG-PRCM-EVL-02.14
    let detail = read(None);
    let months: Vec<(&str, Option<i32>)> = detail
        .line
        .quotes
        .iter()
        .map(|quote| (quote.quote.id.as_str(), quote.shelf_life_months))
        .collect();
    assert_eq!(
        months,
        [("q5a", Some(18)), ("q5b", None), ("q5c", Some(36))]
    );
    assert_eq!(detail.line.required_shelf_life_months, Some(24));

    // covers: OMS-REG-PRCM-EVL-08.11
    let cases = [
        (Field::PackSize, false, ["q5c", "q5b", "q5a"]),
        (Field::PackSize, true, ["q5a", "q5b", "q5c"]),
        // A shelf life that can't be read is last either way.
        (Field::ShelfLife, false, ["q5a", "q5c", "q5b"]),
        (Field::ShelfLife, true, ["q5c", "q5a", "q5b"]),
        // Lead time and delivery together: 8, 3 and 8 weeks.
        (Field::DeliveryTime, false, ["q5b", "q5a", "q5c"]),
        (Field::DeliveryTime, true, ["q5a", "q5c", "q5b"]),
        (Field::DeliveryMethod, false, ["q5b", "q5c", "q5a"]),
        (Field::DeliveryMethod, true, ["q5a", "q5c", "q5b"]),
        // No reference is last either way.
        (Field::SupplierReference, false, ["q5c", "q5a", "q5b"]),
        (Field::SupplierReference, true, ["q5a", "q5c", "q5b"]),
    ];
    for (key, desc, expected) in cases {
        let detail = read(Some(TenderEvaluationQuoteSort {
            key,
            desc: Some(desc),
        }));
        assert_eq!(quote_ids(&detail), expected, "{key:?}, desc {desc}");
    }

    // Supply conditions that name no shelf life ask for none.
    let mut line_5 = lines.find_one_by_id(&line(5)).unwrap().unwrap();
    line_5.supply_conditions = Some("Delivery within 3 months".to_string());
    lines.upsert_one(&line_5).unwrap();
    assert_eq!(read(None).line.required_shelf_life_months, None);
}

#[actix_rt::test]
async fn tender_evaluation_line_only_on_its_tender() {
    let (_, connection, connection_manager, _) = setup_all(
        "tender_evaluation_line_only_on_its_tender",
        MockDataInserts::all(),
    )
    .await;
    seed_evaluation_tender(&connection);
    let service_provider = ServiceProvider::new(connection_manager);
    let ctx = service_provider.basic_context().unwrap();
    let service = &service_provider.tender_evaluation_service;
    let read = |store_id: &str, tender_id: &str, tender_line_id: &str| {
        service.get_tender_evaluation_line(
            &ctx,
            store_id,
            TenderEvaluationLineInput {
                tender_id: tender_id.to_string(),
                tender_line_id: tender_line_id.to_string(),
                sort: None,
            },
            util::date_now(),
        )
    };

    assert_eq!(
        read(&mock_store_a().id, TENDER, "no_such_line").map(|_| ()),
        Err(TenderEvaluationReadError::TenderLineDoesNotExist)
    );
    assert_eq!(
        read(&mock_store_a().id, "no_such_tender", &line(5)).map(|_| ()),
        Err(TenderEvaluationReadError::TenderDoesNotExist)
    );
    assert_eq!(
        read(&repository::mock::mock_store_b().id, TENDER, &line(5)).map(|_| ()),
        Err(TenderEvaluationReadError::NotThisStoreTender)
    );
}
