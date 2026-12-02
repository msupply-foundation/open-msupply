use chrono::{Duration, NaiveDate, Utc};
use repository::{
    ActivityLogType, StorageConnection, TenderAdvertisingRoute, TenderRow, TenderRowRepository,
    TenderStatus, TenderSupplierAddedBy, TenderSupplierRow, TenderSupplierRowRepository,
    mock::{MockDataInserts, mock_name_b, mock_store_a, mock_user_account_a},
    test_db::setup_all_with_data,
};
use serde_json::{Value, json};
use strum::IntoEnumIterator;

use crate::{
    service_provider::{ServiceContext, ServiceProvider},
    tender::{
        MarkTenderAsSentError, MarkTenderAsSentInput,
        confirm::test::{
            complete_plan, confirm, extra_supplier, item_with_unit_data, seed_ready_tender,
        },
        test_util::{tender_at_status, tender_logs, tender_supplier_row},
    },
};

async fn setup(db_name: &str) -> (StorageConnection, ServiceProvider, ServiceContext) {
    let (_, connection, connection_manager, _) =
        setup_all_with_data(db_name, MockDataInserts::all(), item_with_unit_data()).await;
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    (connection, service_provider, context)
}

fn mark_as_sent(id: &str) -> MarkTenderAsSentInput {
    MarkTenderAsSentInput { id: id.to_string() }
}

fn supplier(connection: &StorageConnection, id: &str) -> TenderSupplierRow {
    TenderSupplierRowRepository::new(connection)
        .find_one_by_id_any_store(id)
        .unwrap()
        .unwrap()
}

#[actix_rt::test]
async fn mark_tender_as_sent_moves_confirmed_to_advertised() {
    let (connection, service_provider, context) =
        setup("mark_tender_as_sent_moves_confirmed_to_advertised").await;
    let service = &service_provider.tender_service;
    let store_id = mock_store_a().id;
    let today = NaiveDate::from_ymd_opt(2026, 7, 10).unwrap();
    let earlier = NaiveDate::from_ymd_opt(2026, 7, 2).unwrap();
    seed_ready_tender(&connection, "tender", 1);
    let suppliers = TenderSupplierRowRepository::new(&connection);
    suppliers
        .upsert_one(&tender_supplier_row(
            "already_sent",
            "tender",
            &mock_name_b().id,
            TenderSupplierAddedBy::User,
            Some(earlier),
        ))
        .unwrap();
    service
        .confirm_tender(&context, &store_id, confirm("tender"))
        .unwrap();

    let before = Utc::now().naive_utc();
    // covers: OMS-REG-PRCM-02.4
    let advertised = service
        .mark_tender_as_sent(&context, &store_id, mark_as_sent("tender"), today)
        .unwrap();
    assert_eq!(advertised.status, TenderStatus::Advertised);
    // covers: OMS-REG-PRCM-02.10
    assert!(advertised.advertised_datetime.unwrap() >= before);
    // The confirmation stays.
    assert_eq!(advertised.confirmed_by, Some(mock_user_account_a().id));

    // covers: OMS-REG-PRCM-02.5
    assert_eq!(
        supplier(&connection, "tender_supplier").date_sent,
        Some(today)
    );
    // covers: OMS-REG-PRCM-02.6
    assert_eq!(
        supplier(&connection, "already_sent").date_sent,
        Some(earlier)
    );

    // covers: OMS-REG-PRCM-06.2
    let logs = tender_logs(&connection, "tender", ActivityLogType::TenderAdvertised);
    assert_eq!(logs.len(), 1);
    assert_eq!(logs[0].user_id, Some(mock_user_account_a().id));
    let to: Value = serde_json::from_str(logs[0].changed_to.as_deref().unwrap()).unwrap();
    assert_eq!(to["status"], json!("ADVERTISED"));

    // It can't be undone or repeated.
    assert_eq!(
        service.mark_tender_as_sent(&context, &store_id, mark_as_sent("tender"), today),
        Err(MarkTenderAsSentError::TenderNotConfirmed)
    );
}

#[actix_rt::test]
async fn mark_tender_as_sent_fills_a_date_sent_only_where_it_keeps_the_date_rules() {
    let (connection, service_provider, context) =
        setup("mark_tender_as_sent_fills_a_date_sent_only_where_it_keeps_the_date_rules").await;
    let service = &service_provider.tender_service;
    let store_id = mock_store_a().id;
    let today = NaiveDate::from_ymd_opt(2026, 7, 10).unwrap();
    let day = |offset: i64| today + Duration::days(offset);
    seed_ready_tender(&connection, "tender", 1);
    let suppliers = TenderSupplierRowRepository::new(&connection);
    // Each supplier's response details, and whether today keeps them valid as its date sent.
    let cases = [
        ("responded_today", Some(day(0)), None, true),
        ("responded_earlier", Some(day(-1)), None, false),
        ("valid_until_tomorrow", None, Some(day(1)), true),
        ("valid_until_today", None, Some(day(0)), false),
        // The valid-until date is checked against the date responded when there is one.
        (
            "responded_and_valid_until_tomorrow",
            Some(day(0)),
            Some(day(1)),
            true,
        ),
    ];
    for (number, (id, date_responded, valid_until_date, _)) in cases.into_iter().enumerate() {
        suppliers
            .upsert_one(&TenderSupplierRow {
                date_responded,
                valid_until_date,
                ..tender_supplier_row(
                    id,
                    "tender",
                    &extra_supplier(number + 1),
                    TenderSupplierAddedBy::User,
                    None,
                )
            })
            .unwrap();
    }
    service
        .confirm_tender(&context, &store_id, confirm("tender"))
        .unwrap();
    service
        .mark_tender_as_sent(&context, &store_id, mark_as_sent("tender"), today)
        .unwrap();

    for (id, _, _, filled) in cases {
        assert_eq!(
            supplier(&connection, id).date_sent,
            filled.then_some(today),
            "{id}"
        );
    }
}

#[actix_rt::test]
async fn mark_tender_as_sent_needs_an_invited_supplier() {
    let (connection, service_provider, context) =
        setup("mark_tender_as_sent_needs_an_invited_supplier").await;
    let service = &service_provider.tender_service;
    let store_id = mock_store_a().id;
    let today = Utc::now().date_naive();
    seed_ready_tender(&connection, "tender", 1);
    service
        .confirm_tender(&context, &store_id, confirm("tender"))
        .unwrap();
    let suppliers = TenderSupplierRowRepository::new(&connection);
    let invited = supplier(&connection, "tender_supplier");
    suppliers.delete(&invited.id).unwrap();

    // covers: OMS-REG-PRCM-SRC-05.1
    assert_eq!(
        service.mark_tender_as_sent(&context, &store_id, mark_as_sent("tender"), today),
        Err(MarkTenderAsSentError::NoInvitedSupplier)
    );
    assert_eq!(
        TenderRowRepository::new(&connection)
            .find_one_by_id_any_store("tender")
            .unwrap()
            .unwrap()
            .status,
        TenderStatus::Confirmed
    );

    // covers: OMS-REG-PRCM-SRC-05.6
    suppliers.upsert_one(&invited).unwrap();
    assert_eq!(
        service
            .mark_tender_as_sent(&context, &store_id, mark_as_sent("tender"), today)
            .map(|tender| tender.status),
        Ok(TenderStatus::Advertised)
    );
}

#[actix_rt::test]
async fn mark_tender_as_sent_is_rejected_for_an_hsh_tender() {
    let (connection, service_provider, context) =
        setup("mark_tender_as_sent_is_rejected_for_an_hsh_tender").await;
    let service = &service_provider.tender_service;
    let store_id = mock_store_a().id;
    seed_ready_tender(&connection, "hsh", 1);
    TenderRowRepository::new(&connection)
        .upsert_one(&TenderRow {
            advertising_route: Some(TenderAdvertisingRoute::Hsh),
            ..complete_plan("hsh", 1)
        })
        .unwrap();
    service
        .confirm_tender(&context, &store_id, confirm("hsh"))
        .unwrap();

    // covers: OMS-REG-PRCM-SRC-05.2
    assert_eq!(
        service.mark_tender_as_sent(
            &context,
            &store_id,
            mark_as_sent("hsh"),
            Utc::now().date_naive()
        ),
        Err(MarkTenderAsSentError::TenderAdvertisedThroughHsh)
    );
    assert_eq!(supplier(&connection, "hsh_supplier").date_sent, None);
}

#[actix_rt::test]
async fn mark_tender_as_sent_is_rejected_except_from_confirmed() {
    let (connection, service_provider, context) =
        setup("mark_tender_as_sent_is_rejected_except_from_confirmed").await;
    let service = &service_provider.tender_service;
    let repo = TenderRowRepository::new(&connection);

    for (number, status) in TenderStatus::iter().enumerate() {
        if status == TenderStatus::Confirmed {
            continue;
        }
        let id = format!("tender_{number}");
        seed_ready_tender(&connection, &id, number as i64 + 1);
        let tender = tender_at_status(&id, number as i64 + 1, status);
        repo.upsert_one(&tender).unwrap();
        assert_eq!(
            service.mark_tender_as_sent(
                &context,
                &mock_store_a().id,
                mark_as_sent(&id),
                Utc::now().date_naive()
            ),
            Err(MarkTenderAsSentError::TenderNotConfirmed),
            "{status:?}"
        );
        assert_eq!(repo.find_one_by_id_any_store(&id).unwrap().unwrap(), tender);
        assert_eq!(
            supplier(&connection, &format!("{id}_supplier")).date_sent,
            None
        );
    }
}
