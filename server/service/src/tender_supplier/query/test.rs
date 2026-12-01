use repository::{
    NameRowRepository, PaginationOption, StringFilter, TenderLineRowRepository,
    TenderQuoteEvaluationOutcome, TenderQuoteRow, TenderQuoteRowRepository, TenderRowRepository,
    TenderStatus, TenderSupplierAddedBy, TenderSupplierRowRepository,
    mock::{MockDataInserts, mock_item_a, mock_item_b, mock_store_a, mock_user_account_a},
    test_db::setup_all,
};

use crate::{
    service_provider::ServiceProvider,
    tender::test_util::{
        LineQuantity, tender_at_status, tender_line_row, tender_quote_row, tender_supplier_row,
    },
    tender_supplier::{
        GetInvitableSuppliersError, GetTenderSuppliersError, InvitableSupplierFilter,
        TenderSupplierCounts,
        test_util::{
            SUPPLIER_A, SUPPLIER_B, SUPPLIER_C, SUPPLIER_ON_HOLD, SUPPLIER_STORE,
            seed_supplier_names,
        },
    },
};

fn quote(
    id: &str,
    supplier: &str,
    line: &str,
    outcome: TenderQuoteEvaluationOutcome,
    is_preferred: bool,
) -> TenderQuoteRow {
    TenderQuoteRow {
        evaluation_outcome: outcome,
        is_preferred,
        ..tender_quote_row(id, supplier, line)
    }
}

#[actix_rt::test]
async fn tender_suppliers_with_counts() {
    use TenderQuoteEvaluationOutcome::*;

    let (_, connection, connection_manager, _) =
        setup_all("tender_suppliers_with_counts", MockDataInserts::all()).await;
    seed_supplier_names(&connection);
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let service = &service_provider.tender_supplier_service;
    let store_id = mock_store_a().id;

    TenderRowRepository::new(&connection)
        .upsert_one(&tender_at_status("tender", 1, TenderStatus::Evaluation))
        .unwrap();
    for (number, (id, item_id)) in [
        ("line_1", mock_item_a().id),
        ("line_2", mock_item_b().id),
        ("line_3", mock_item_a().id),
    ]
    .into_iter()
    .enumerate()
    {
        TenderLineRowRepository::new(&connection)
            .upsert_one(&tender_line_row(
                id,
                "tender",
                number as i64 + 1,
                &item_id,
                LineQuantity::None,
            ))
            .unwrap();
    }
    for (id, name_id, added_by) in [
        ("ts_3", SUPPLIER_A, TenderSupplierAddedBy::User),
        ("ts_2", SUPPLIER_B, TenderSupplierAddedBy::User),
        ("ts_1", SUPPLIER_C, TenderSupplierAddedBy::Hsh),
    ] {
        TenderSupplierRowRepository::new(&connection)
            .upsert_one(&tender_supplier_row(id, "tender", name_id, added_by, None))
            .unwrap();
    }
    // Supplier A: two products for line 1 (one preferred, one disqualified), one acceptable
    // quote for line 2, and an unevaluated one for line 3. Supplier B: one for line 2,
    // preferred. Supplier C: none.
    for row in [
        quote("a1", "ts_3", "line_1", Acceptable, true),
        quote("a2", "ts_3", "line_1", Disqualified, false),
        quote("a3", "ts_3", "line_2", Acceptable, false),
        quote("a4", "ts_3", "line_3", NotEvaluated, false),
        quote("b1", "ts_2", "line_2", Acceptable, true),
    ] {
        TenderQuoteRowRepository::new(&connection)
            .upsert_one(&row)
            .unwrap();
    }

    let suppliers = service
        .get_tender_suppliers(&context, &store_id, "tender")
        .unwrap();
    // In supplier name order, which is the reverse of the ids' order.
    let ids: Vec<&str> = suppliers
        .iter()
        .map(|supplier| supplier.tender_supplier.id.as_str())
        .collect();
    assert_eq!(ids, vec!["ts_3", "ts_2", "ts_1"]);
    let counts = |id: &str| {
        suppliers
            .iter()
            .find(|supplier| supplier.tender_supplier.id == id)
            .unwrap()
            .counts
    };

    // covers: OMS-REG-PRCM-SRC-02.22
    assert_eq!(counts("ts_3").lines_bid, 3);
    assert_eq!(counts("ts_2").lines_bid, 1);
    // covers: OMS-REG-PRCM-SRC-02.23
    assert_eq!(counts("ts_3").quotes, 4);
    assert_eq!(counts("ts_2").quotes, 1);
    // covers: OMS-REG-PRCM-SRC-02.24
    assert_eq!(counts("ts_3").preferred, 1);
    assert_eq!(counts("ts_2").preferred, 1);
    // covers: OMS-REG-PRCM-SRC-02.25
    // a1 is preferred and acceptable, a3 acceptable.
    assert_eq!(counts("ts_3").acceptable, 2);
    assert_eq!(counts("ts_2").acceptable, 1);
    // covers: OMS-REG-PRCM-SRC-02.26
    assert_eq!(counts("ts_3").disqualified, 1);
    assert_eq!(counts("ts_2").disqualified, 0);
    assert_eq!(counts("ts_1"), TenderSupplierCounts::default());

    // Only a supplier a user added, with no quotes, can be removed.
    let removable: Vec<bool> = suppliers.iter().map(|s| s.can_be_removed).collect();
    assert_eq!(removable, vec![false, false, false]);
    TenderSupplierRowRepository::new(&connection)
        .upsert_one(&tender_supplier_row(
            "ts_c_user",
            "tender",
            SUPPLIER_ON_HOLD,
            TenderSupplierAddedBy::User,
            None,
        ))
        .unwrap();
    let supplier = service
        .get_tender_suppliers(&context, &store_id, "tender")
        .unwrap()
        .into_iter()
        .find(|supplier| supplier.tender_supplier.id == "ts_c_user")
        .unwrap();
    assert!(supplier.can_be_removed);
    // The supplier's own record comes with it.
    assert_eq!(supplier.name.name_row.code, "HOLD");
    assert_eq!(
        supplier.name.name_row.email.as_deref(),
        Some("HOLD@example.com")
    );

    assert_eq!(
        service.get_tender_suppliers(&context, &store_id, "missing"),
        Err(GetTenderSuppliersError::TenderDoesNotExist)
    );
    assert_eq!(
        service.get_tender_suppliers(&context, "store_b", "tender"),
        Err(GetTenderSuppliersError::NotThisStoreTender)
    );

    // An invited supplier whose name was deleted is an error, not a quietly shorter list.
    let names = NameRowRepository::new(&connection);
    let mut deleted = names.find_one_by_id(SUPPLIER_C).unwrap().unwrap();
    deleted.deleted_datetime = Some(chrono::Utc::now().naive_utc());
    names.upsert_one(&deleted).unwrap();
    assert_eq!(
        service.get_tender_suppliers(&context, &store_id, "tender"),
        Err(GetTenderSuppliersError::SupplierNameNotFound(
            SUPPLIER_C.to_string()
        ))
    );
}

#[actix_rt::test]
async fn invitable_suppliers() {
    let (_, connection, connection_manager, _) =
        setup_all("tender_invitable_suppliers", MockDataInserts::all()).await;
    seed_supplier_names(&connection);
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let service = &service_provider.tender_supplier_service;
    let store_id = mock_store_a().id;
    TenderRowRepository::new(&connection)
        .upsert_one(&tender_at_status("tender", 1, TenderStatus::Planning))
        .unwrap();
    TenderSupplierRowRepository::new(&connection)
        .upsert_one(&tender_supplier_row(
            "ts_a",
            "tender",
            SUPPLIER_A,
            TenderSupplierAddedBy::User,
            None,
        ))
        .unwrap();

    let ids = |filter: InvitableSupplierFilter, page: Option<PaginationOption>| {
        let result = service
            .get_invitable_suppliers(&context, &store_id, "tender", page, filter)
            .unwrap();
        (
            result.count,
            result
                .rows
                .into_iter()
                .map(|name| name.name_row.id)
                .collect::<Vec<String>>(),
        )
    };

    // Store A's other suppliers in the mock data are `name_a` (an external supplier) and
    // `name_store_c` (a store); patients aren't names a store buys from.
    let (count, all) = ids(InvitableSupplierFilter::default(), None);
    assert!(all.contains(&SUPPLIER_B.to_string()));
    assert!(all.contains(&SUPPLIER_C.to_string()));
    assert!(!all.contains(&SUPPLIER_A.to_string()), "already invited");
    assert!(!all.contains(&SUPPLIER_ON_HOLD.to_string()), "on hold");
    assert!(!all.contains(&SUPPLIER_STORE.to_string()), "a store");
    assert!(!all.contains(&"tender_customer_only".to_string()));
    assert!(!all.contains(&"tender_not_visible".to_string()));
    assert_eq!(count as usize, all.len());

    // The count is of every supplier that can be invited, the rows only the page's.
    let (paged_count, page) = ids(
        InvitableSupplierFilter::default(),
        Some(PaginationOption {
            limit: Some(1),
            offset: Some(1),
        }),
    );
    assert_eq!(paged_count, count);
    assert_eq!(page, vec![all[1].clone()]);

    let (_, searched) = ids(
        InvitableSupplierFilter {
            code_or_name: Some(StringFilter::like("supc")),
            ..Default::default()
        },
        None,
    );
    assert_eq!(searched, vec![SUPPLIER_C.to_string()]);

    assert_eq!(
        service
            .get_invitable_suppliers(
                &context,
                &store_id,
                "missing",
                None,
                InvitableSupplierFilter::default()
            )
            .map(|result| result.count),
        Err(GetInvitableSuppliersError::TenderDoesNotExist)
    );
}
