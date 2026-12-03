use chrono::NaiveDate;
use repository::{
    ActivityLogType, TenderRow, TenderRowRepository, TenderSourcingType, TenderStatus,
    TenderSupplierAddedBy, TenderSupplierRowRepository,
    mock::{MockDataInserts, mock_store_a, mock_user_account_a},
    test_db::setup_all,
};
use serde_json::{Value, json};

use crate::{
    service_provider::ServiceProvider,
    tender::test_util::{tender_at_status, tender_logs, tender_row},
    tender_supplier::{
        InsertTenderSupplier, InsertTenderSuppliersError as Error, InsertTenderSuppliersInput,
        test_util::{
            CUSTOMER_ONLY, NOT_VISIBLE, SUPPLIER_A, SUPPLIER_B, SUPPLIER_C, SUPPLIER_ON_HOLD,
            SUPPLIER_STORE, seed_supplier_names,
        },
    },
};

fn today() -> NaiveDate {
    NaiveDate::from_ymd_opt(2026, 11, 11).unwrap()
}

fn invite(tender_id: &str, suppliers: &[(&str, &str)]) -> InsertTenderSuppliersInput {
    InsertTenderSuppliersInput {
        tender_id: tender_id.to_string(),
        suppliers: suppliers
            .iter()
            .map(|(id, name_id)| InsertTenderSupplier {
                id: id.to_string(),
                name_id: name_id.to_string(),
            })
            .collect(),
    }
}

fn direct(id: &str, number: i64) -> TenderRow {
    TenderRow {
        sourcing_type: TenderSourcingType::DirectContracting,
        ..tender_row(id, number, TenderStatus::Planning)
    }
}

#[actix_rt::test]
async fn invite_tender_suppliers() {
    let (_, connection, connection_manager, _) =
        setup_all("invite_tender_suppliers", MockDataInserts::all()).await;
    seed_supplier_names(&connection);
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let service = &service_provider.tender_supplier_service;
    let store_id = mock_store_a().id;
    let tenders = TenderRowRepository::new(&connection);
    let suppliers = TenderSupplierRowRepository::new(&connection);
    tenders
        .upsert_one(&tender_row("planning", 1, TenderStatus::Planning))
        .unwrap();
    tenders
        .upsert_one(&tender_row("other_tender", 2, TenderStatus::Planning))
        .unwrap();

    // covers: OMS-REG-PRCM-SRC-02.1
    // covers: OMS-REG-PRCM-01.10
    let invited = service
        .insert_tender_suppliers(
            &context,
            &store_id,
            invite("planning", &[("ts_a", SUPPLIER_A), ("ts_b", SUPPLIER_B)]),
            today(),
        )
        .unwrap();
    assert_eq!(invited.len(), 2);
    for (id, name_id) in [("ts_a", SUPPLIER_A), ("ts_b", SUPPLIER_B)] {
        let row = suppliers.find_one_by_id_any_store(id).unwrap().unwrap();
        assert_eq!(row.tender_id, "planning");
        assert_eq!(row.supplier_name_id, name_id);
        assert_eq!(row.added_by, TenderSupplierAddedBy::User);
        // Not yet sent: no date sent before the tender is Advertised.
        assert_eq!(row.date_sent, None);
    }

    // covers: OMS-REG-PRCM-SRC-02.16
    let logs = tender_logs(
        &connection,
        "planning",
        ActivityLogType::TenderSupplierAdded,
    );
    let mut logged: Vec<Value> = logs
        .iter()
        .map(|log| serde_json::from_str(log.changed_to.as_ref().unwrap()).unwrap())
        .collect();
    logged.sort_by_key(|value| value.to_string());
    assert_eq!(
        logged,
        vec![
            json!({ "supplier": "Name SUPA" }),
            json!({ "supplier": "Name SUPB" })
        ]
    );

    // covers: OMS-REG-PRCM-01.8
    assert_eq!(
        service.insert_tender_suppliers(
            &context,
            &store_id,
            invite("planning", &[("ts_a_again", SUPPLIER_A)]),
            today(),
        ),
        Err(Error::SupplierAlreadyInvited(SUPPLIER_A.to_string()))
    );
    // Named twice in one request is the same.
    assert_eq!(
        service.insert_tender_suppliers(
            &context,
            &store_id,
            invite("planning", &[("ts_c1", SUPPLIER_C), ("ts_c2", SUPPLIER_C)]),
            today(),
        ),
        Err(Error::SupplierAlreadyInvited(SUPPLIER_C.to_string()))
    );
    // All or nothing: nothing of a rejected request is kept.
    assert!(
        suppliers
            .find_one_by_id_any_store("ts_c1")
            .unwrap()
            .is_none()
    );

    // covers: OMS-REG-PRCM-01.9
    service
        .insert_tender_suppliers(
            &context,
            &store_id,
            invite("other_tender", &[("other_a", SUPPLIER_A)]),
            today(),
        )
        .unwrap();
    assert_eq!(
        suppliers
            .find_one_by_id_any_store("other_a")
            .unwrap()
            .unwrap()
            .supplier_name_id,
        SUPPLIER_A
    );

    // covers: OMS-REG-PRCM-SRC-02.3
    for name_id in [CUSTOMER_ONLY, NOT_VISIBLE, "no_such_name"] {
        assert_eq!(
            service.insert_tender_suppliers(
                &context,
                &store_id,
                invite("planning", &[("ts_x", name_id)]),
                today(),
            ),
            Err(Error::NotASupplierOfStore(name_id.to_string()))
        );
    }

    // covers: OMS-REG-PRCM-SRC-02.4
    assert_eq!(
        service.insert_tender_suppliers(
            &context,
            &store_id,
            invite("planning", &[("ts_x", SUPPLIER_STORE)]),
            today(),
        ),
        Err(Error::SupplierIsAStore(SUPPLIER_STORE.to_string()))
    );

    // covers: OMS-REG-PRCM-SRC-02.5
    assert_eq!(
        service.insert_tender_suppliers(
            &context,
            &store_id,
            invite("planning", &[("ts_x", SUPPLIER_ON_HOLD)]),
            today(),
        ),
        Err(Error::SupplierIsOnHold(SUPPLIER_ON_HOLD.to_string()))
    );
    assert!(
        suppliers
            .find_one_by_id_any_store("ts_x")
            .unwrap()
            .is_none()
    );

    // An id already used is rejected.
    assert_eq!(
        service.insert_tender_suppliers(
            &context,
            &store_id,
            invite("planning", &[("ts_a", SUPPLIER_C)]),
            today(),
        ),
        Err(Error::TenderSupplierAlreadyExists("ts_a".to_string()))
    );
    // The same id twice in one request is rejected too, and nothing is kept or logged.
    let logged_before = tender_logs(
        &connection,
        "planning",
        ActivityLogType::TenderSupplierAdded,
    )
    .len();
    assert_eq!(
        service.insert_tender_suppliers(
            &context,
            &store_id,
            invite(
                "planning",
                &[("ts_dup", SUPPLIER_C), ("ts_dup", SUPPLIER_B)]
            ),
            today(),
        ),
        Err(Error::TenderSupplierAlreadyExists("ts_dup".to_string()))
    );
    assert!(
        suppliers
            .find_one_by_id_any_store("ts_dup")
            .unwrap()
            .is_none()
    );
    assert_eq!(
        tender_logs(
            &connection,
            "planning",
            ActivityLogType::TenderSupplierAdded
        )
        .len(),
        logged_before
    );
    assert_eq!(
        service.insert_tender_suppliers(
            &context,
            &store_id,
            invite("missing", &[("ts_x", SUPPLIER_C)]),
            today(),
        ),
        Err(Error::TenderDoesNotExist)
    );
    assert_eq!(
        service.insert_tender_suppliers(
            &context,
            "store_b",
            invite("planning", &[("ts_x", SUPPLIER_C)]),
            today(),
        ),
        Err(Error::TenderDoesNotExist)
    );
}

#[actix_rt::test]
async fn invite_tender_suppliers_by_status() {
    let (_, connection, connection_manager, _) =
        setup_all("invite_tender_suppliers_by_status", MockDataInserts::all()).await;
    seed_supplier_names(&connection);
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let service = &service_provider.tender_supplier_service;
    let store_id = mock_store_a().id;
    let tenders = TenderRowRepository::new(&connection);
    let suppliers = TenderSupplierRowRepository::new(&connection);
    for (number, status) in [
        TenderStatus::Confirmed,
        TenderStatus::Advertised,
        TenderStatus::ResponsesReceived,
        TenderStatus::NegotiationAndAward,
        TenderStatus::Finalised,
    ]
    .into_iter()
    .enumerate()
    {
        tenders
            .upsert_one(&tender_at_status(
                &format!("{status:?}"),
                number as i64 + 1,
                status,
            ))
            .unwrap();
    }

    // Before Advertised the tender hasn't been sent, so neither has the supplier.
    service
        .insert_tender_suppliers(
            &context,
            &store_id,
            invite("Confirmed", &[("confirmed_a", SUPPLIER_A)]),
            today(),
        )
        .unwrap();
    assert_eq!(
        suppliers
            .find_one_by_id_any_store("confirmed_a")
            .unwrap()
            .unwrap()
            .date_sent,
        None
    );

    // covers: OMS-REG-PRCM-SRC-02.10
    for status in ["Advertised", "ResponsesReceived"] {
        let id = format!("{status}_a");
        service
            .insert_tender_suppliers(
                &context,
                &store_id,
                invite(status, &[(&id, SUPPLIER_A)]),
                today(),
            )
            .unwrap();
        assert_eq!(
            suppliers
                .find_one_by_id_any_store(&id)
                .unwrap()
                .unwrap()
                .date_sent,
            Some(today()),
            "{status}"
        );
    }

    // covers: OMS-REG-PRCM-SRC-02.32
    let invited = service
        .insert_tender_suppliers(
            &context,
            &store_id,
            invite("NegotiationAndAward", &[("award_a", SUPPLIER_A)]),
            today(),
        )
        .unwrap();
    assert_eq!(invited[0].id, "award_a");
    assert_eq!(invited[0].date_sent, Some(today()));

    // covers: OMS-REG-PRCM-SRC-02.18
    assert_eq!(
        service.insert_tender_suppliers(
            &context,
            &store_id,
            invite("Finalised", &[("finalised_a", SUPPLIER_A)]),
            today(),
        ),
        Err(Error::TenderIsFinalised)
    );
    assert!(
        suppliers
            .find_one_by_id_any_store("finalised_a")
            .unwrap()
            .is_none()
    );
}

#[actix_rt::test]
async fn invite_to_direct_contracting() {
    let (_, connection, connection_manager, _) =
        setup_all("invite_to_direct_contracting", MockDataInserts::all()).await;
    seed_supplier_names(&connection);
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let service = &service_provider.tender_supplier_service;
    let store_id = mock_store_a().id;
    let tenders = TenderRowRepository::new(&connection);
    tenders.upsert_one(&direct("direct", 1)).unwrap();
    tenders
        .upsert_one(&direct("direct_two_at_once", 2))
        .unwrap();

    // Two at once is rejected before any is invited.
    assert_eq!(
        service.insert_tender_suppliers(
            &context,
            &store_id,
            invite(
                "direct_two_at_once",
                &[("two_a", SUPPLIER_A), ("two_b", SUPPLIER_B)]
            ),
            today(),
        ),
        Err(Error::TooManySuppliersForDirectContracting)
    );

    service
        .insert_tender_suppliers(
            &context,
            &store_id,
            invite("direct", &[("direct_a", SUPPLIER_A)]),
            today(),
        )
        .unwrap();

    // covers: OMS-REG-PRCM-04.3
    assert_eq!(
        service.insert_tender_suppliers(
            &context,
            &store_id,
            invite("direct", &[("direct_b", SUPPLIER_B)]),
            today(),
        ),
        Err(Error::TooManySuppliersForDirectContracting)
    );

    // covers: OMS-REG-PRCM-04.4
    service
        .delete_tender_suppliers(&context, &store_id, vec!["direct_a".to_string()])
        .into_iter()
        .for_each(|result| assert_eq!(result.result, Ok("direct_a".to_string())));
    let invited = service
        .insert_tender_suppliers(
            &context,
            &store_id,
            invite("direct", &[("direct_b", SUPPLIER_B)]),
            today(),
        )
        .unwrap();
    assert_eq!(invited[0].supplier_name_id, SUPPLIER_B);
}
