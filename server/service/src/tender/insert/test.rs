use std::collections::HashSet;

use chrono::Utc;
use repository::{
    ActivityLogType, EqualFilter, KeyType, KeyValueStoreRepository, TenderAdvertisingRoute,
    TenderFilter, TenderMethod, TenderRepository, TenderSourcingType, TenderStatus, TenderTerm,
    TenderWorkflow,
    mock::{MockDataInserts, mock_store_a, mock_store_b, mock_user_account_a},
    test_db::setup_all,
};

use crate::{
    service_provider::ServiceProvider,
    sync::test_util_set_is_central_server,
    tender::{InsertTenderError, InsertTenderInput, test_util::tender_logs},
};

fn input(
    id: &str,
    sourcing_type: TenderSourcingType,
    method: Option<TenderMethod>,
) -> InsertTenderInput {
    InsertTenderInput {
        id: id.to_string(),
        description: Some("Antimalarials 2026".to_string()),
        sourcing_type,
        method,
    }
}

#[actix_rt::test]
async fn insert_tender_success() {
    let (_, connection, connection_manager, _) =
        setup_all("insert_tender_success", MockDataInserts::all()).await;
    test_util_set_is_central_server(true);
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let service = service_provider.tender_service;
    let store_id = mock_store_a().id;

    let before = Utc::now().naive_utc();
    let rfq = service
        .insert_tender(
            &context,
            &store_id,
            input(
                "rfq",
                TenderSourcingType::Competitive,
                Some(TenderMethod::Rfq),
            ),
        )
        .unwrap();

    // covers: OMS-REG-PRCM-01.1
    assert_eq!(rfq.store_id, store_id);
    // covers: OMS-REG-PRCM-01.2
    assert_eq!(rfq.tender_number, 1);
    // covers: OMS-REG-PRCM-02.1
    assert_eq!(rfq.status, TenderStatus::Planning);
    // covers: OMS-REG-PRCM-OVW-02.1
    assert_eq!(rfq.sourcing_type, TenderSourcingType::Competitive);
    // covers: OMS-REG-PRCM-OVW-02.3
    assert_eq!(rfq.description.as_deref(), Some("Antimalarials 2026"));
    // covers: OMS-REG-PRCM-OVW-02.4
    assert_eq!(rfq.method, Some(TenderMethod::Rfq));
    // covers: OMS-REG-PRCM-OVW-02.13
    assert_eq!(rfq.term, Some(TenderTerm::OneOff));
    // covers: OMS-REG-PRCM-PLN-01.1
    assert_eq!(rfq.workflow, TenderWorkflow::Standard);
    // covers: OMS-REG-PRCM-PLN-01.2
    assert_eq!(rfq.reference, None);
    assert_eq!(rfq.incoterm, None);
    assert_eq!(rfq.custom_fields, None);
    assert_eq!(rfq.planned_advertisement_datetime, None);
    assert_eq!(rfq.response_deadline_datetime, None);
    assert_eq!(rfq.contract_end_date, None);
    assert_eq!(rfq.notes, None);
    assert_eq!(rfq.advertising_route, TenderAdvertisingRoute::Other);
    assert_eq!(rfq.created_by, mock_user_account_a().id);
    assert!(rfq.created_datetime >= before);

    // covers: OMS-REG-PRCM-06.1
    // covers: OMS-REG-PRCM-06.3
    // covers: OMS-REG-PRCM-06.4
    let logs = tender_logs(&connection, &rfq.id, ActivityLogType::TenderCreated);
    assert_eq!(logs.len(), 1);
    assert_eq!(logs[0].user_id, Some(mock_user_account_a().id));
    assert_eq!(logs[0].store_id, Some(store_id.clone()));
    assert!(logs[0].datetime >= before && logs[0].datetime <= Utc::now().naive_utc());

    // covers: OMS-REG-PRCM-OVW-02.13
    let rft = service
        .insert_tender(
            &context,
            &store_id,
            input(
                "rft",
                TenderSourcingType::Competitive,
                Some(TenderMethod::Rft),
            ),
        )
        .unwrap();
    assert_eq!(rft.term, None);
    // covers: OMS-REG-PRCM-01.3
    assert_eq!(rft.tender_number, 2);

    // covers: OMS-REG-PRCM-04.1
    // covers: OMS-REG-PRCM-OVW-02.2
    // covers: OMS-REG-PRCM-OVW-02.6
    // covers: OMS-REG-PRCM-OVW-02.7
    let direct = service
        .insert_tender(
            &context,
            &store_id,
            input("direct", TenderSourcingType::DirectContracting, None),
        )
        .unwrap();
    assert_eq!(direct.sourcing_type, TenderSourcingType::DirectContracting);
    assert_eq!(direct.method, None);
    assert_eq!(direct.term, Some(TenderTerm::OneOff));
    assert_eq!(direct.tender_number, 3);

    // covers: OMS-REG-PRCM-OVW-02.10
    let no_description = service
        .insert_tender(
            &context,
            &store_id,
            InsertTenderInput {
                description: None,
                ..input(
                    "no_description",
                    TenderSourcingType::Competitive,
                    Some(TenderMethod::Rft),
                )
            },
        )
        .unwrap();
    assert_eq!(no_description.description, None);
}

#[actix_rt::test]
async fn insert_tender_errors() {
    let (_, connection, connection_manager, _) =
        setup_all("insert_tender_errors", MockDataInserts::all()).await;
    test_util_set_is_central_server(true);
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let store_b_context = service_provider
        .context(mock_store_b().id, mock_user_account_a().id)
        .unwrap();
    let service = service_provider.tender_service;
    let store_id = mock_store_a().id;

    // covers: OMS-REG-PRCM-OVW-02.5
    assert_eq!(
        service.insert_tender(
            &context,
            &store_id,
            input("no_method", TenderSourcingType::Competitive, None)
        ),
        Err(InsertTenderError::MethodRequiredForCompetitive)
    );
    // covers: OMS-REG-PRCM-OVW-02.12
    assert_eq!(
        service.insert_tender(
            &context,
            &store_id,
            input(
                "direct_with_method",
                TenderSourcingType::DirectContracting,
                Some(TenderMethod::Rfq)
            )
        ),
        Err(InsertTenderError::MethodNotAllowedForDirectContracting)
    );

    let tender = input(
        "tender",
        TenderSourcingType::Competitive,
        Some(TenderMethod::Rft),
    );
    service
        .insert_tender(&context, &store_id, tender.clone())
        .unwrap();
    assert_eq!(
        service.insert_tender(&context, &store_id, tender),
        Err(InsertTenderError::TenderAlreadyExists)
    );

    // covers: OMS-REG-PRCM-01.20
    // This server hosts store A's site; store B is on another site.
    KeyValueStoreRepository::new(&connection)
        .set_i32(KeyType::SettingsSyncSiteId, Some(mock_store_a().site_id))
        .unwrap();
    assert_eq!(
        service.insert_tender(
            &store_b_context,
            &mock_store_b().id,
            input(
                "remote",
                TenderSourcingType::Competitive,
                Some(TenderMethod::Rft)
            )
        ),
        Err(InsertTenderError::NotACentralServerStore)
    );
    service
        .insert_tender(
            &context,
            &store_id,
            input(
                "local",
                TenderSourcingType::Competitive,
                Some(TenderMethod::Rft),
            ),
        )
        .unwrap();

    // Not a central server at all.
    test_util_set_is_central_server(false);
    assert_eq!(
        service.insert_tender(
            &context,
            &store_id,
            input(
                "not_central",
                TenderSourcingType::Competitive,
                Some(TenderMethod::Rft)
            )
        ),
        Err(InsertTenderError::NotACentralServerStore)
    );
}

#[actix_rt::test]
async fn tender_numbers_follow_each_stores_sequence_and_never_repeat() {
    let (_, connection, connection_manager, _) = setup_all(
        "tender_numbers_follow_each_stores_sequence_and_never_repeat",
        MockDataInserts::all(),
    )
    .await;
    test_util_set_is_central_server(true);
    let service_provider = ServiceProvider::new(connection_manager);
    let store_a = mock_store_a().id;
    let store_b = mock_store_b().id;
    let context_a = service_provider
        .context(store_a.clone(), mock_user_account_a().id)
        .unwrap();
    let context_b = service_provider
        .context(store_b.clone(), mock_user_account_a().id)
        .unwrap();
    let service = service_provider.tender_service;
    let insert = |context, store_id: &str, id: &str| {
        service
            .insert_tender(
                context,
                store_id,
                input(id, TenderSourcingType::Competitive, Some(TenderMethod::Rft)),
            )
            .unwrap()
            .tender_number
    };

    // covers: OMS-REG-PRCM-01.2
    // Each store has its own sequence: store B's first tender is 1, whatever store A has used.
    assert_eq!(insert(&context_a, &store_a, "a_1"), 1);
    assert_eq!(insert(&context_a, &store_a, "a_2"), 2);
    assert_eq!(insert(&context_b, &store_b, "b_1"), 1);
    assert_eq!(insert(&context_a, &store_a, "a_3"), 3);
    assert_eq!(insert(&context_b, &store_b, "b_2"), 2);

    // covers: OMS-REG-PRCM-01.3
    // Every way a tender is numbered (creating, duplicating, creating after a delete) gives a
    // number no other tender in the store has.
    let copy = service
        .duplicate_tenders(&context_a, &store_a, vec!["a_1".to_string()])
        .pop()
        .unwrap()
        .result
        .unwrap();
    assert_eq!(copy.tender_number, 4);
    let deleted = service.delete_tenders(&context_a, &store_a, vec!["a_3".to_string()]);
    assert_eq!(deleted[0].result, Ok("a_3".to_string()));
    assert_eq!(insert(&context_a, &store_a, "a_after_delete"), 5);

    for store_id in [&store_a, &store_b] {
        let numbers: Vec<i64> = TenderRepository::new(&connection)
            .query_by_filter(TenderFilter::new().store_id(EqualFilter::equal_to(store_id.clone())))
            .unwrap()
            .into_iter()
            .map(|tender| tender.tender_number)
            .collect();
        let distinct: HashSet<i64> = numbers.iter().copied().collect();
        assert_eq!(distinct.len(), numbers.len(), "{store_id}: {numbers:?}");
    }
}
