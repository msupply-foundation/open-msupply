use repository::{
    ActivityLogRow, ActivityLogRowRepository, ActivityLogType, TenderContractRowRepository,
    TenderDocumentRowRepository, TenderDocumentVersionRowRepository,
    TenderExchangeRateRowRepository, TenderLineRowRepository, TenderMethod,
    TenderQuoteRowRepository, TenderRow, TenderRowRepository, TenderSourcingType, TenderStatus,
    TenderSupplierRowRepository,
    mock::{MockDataInserts, mock_item_a, mock_store_a, mock_store_b, mock_user_account_a},
    test_db::setup_all,
};

use crate::{
    service_provider::ServiceProvider,
    sync::test_util_set_is_central_server,
    tender::{
        DeleteTenderError, InsertTenderInput,
        test_util::{
            LineQuantity, log_confirmed, seed_tender_parts, tender_line_row, tender_logs,
            tender_row,
        },
    },
};

#[actix_rt::test]
async fn delete_tender_and_its_parts() {
    let (_, connection, connection_manager, _) =
        setup_all("delete_tender_and_its_parts", MockDataInserts::all()).await;
    test_util_set_is_central_server(true);
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let service = service_provider.tender_service;
    let store_id = mock_store_a().id;

    let insert = |id: &str| {
        service
            .insert_tender(
                &context,
                &store_id,
                InsertTenderInput {
                    id: id.to_string(),
                    description: None,
                    sourcing_type: TenderSourcingType::Competitive,
                    method: Some(TenderMethod::Rft),
                },
            )
            .unwrap()
    };
    insert("first");
    let tender = insert("draft");
    assert_eq!(tender.tender_number, 2);
    let parts = seed_tender_parts(&connection, "draft");
    let created_entries = tender_logs(&connection, "draft", ActivityLogType::TenderCreated);
    assert_eq!(created_entries.len(), 1);

    // covers: OMS-REG-PRCM-OVW-04.1
    let result = service.delete_tenders(&context, &store_id, vec!["draft".to_string()]);
    assert_eq!(result.len(), 1);
    assert_eq!(result[0].result, Ok("draft".to_string()));
    assert_eq!(
        TenderRowRepository::new(&connection)
            .find_one_by_id_any_store("draft")
            .unwrap(),
        None
    );
    let listed = service
        .get_tenders(
            &context,
            &store_id,
            None,
            None,
            None,
            &chrono::FixedOffset::east_opt(0).unwrap(),
        )
        .unwrap();
    assert_eq!(
        listed.rows.into_iter().map(|t| t.id).collect::<Vec<_>>(),
        vec!["first"]
    );

    // covers: OMS-REG-PRCM-OVW-04.5
    for line_id in &parts.line_ids {
        assert_eq!(
            TenderLineRowRepository::new(&connection)
                .find_one_by_id_any_store(line_id)
                .unwrap(),
            None
        );
    }
    // covers: OMS-REG-PRCM-OVW-04.6
    assert_eq!(
        TenderSupplierRowRepository::new(&connection)
            .find_one_by_id_any_store(&parts.supplier_id)
            .unwrap(),
        None
    );
    assert_eq!(
        TenderQuoteRowRepository::new(&connection)
            .find_one_by_id_any_store(&parts.quote_id)
            .unwrap(),
        None
    );
    assert_eq!(
        TenderContractRowRepository::new(&connection)
            .find_one_by_id_any_store(&parts.contract_id)
            .unwrap(),
        None
    );
    assert_eq!(
        TenderExchangeRateRowRepository::new(&connection)
            .find_one_by_id_any_store(&parts.exchange_rate_id)
            .unwrap(),
        None
    );
    // covers: OMS-REG-PRCM-OVW-04.7
    for document_id in &parts.document_ids {
        assert_eq!(
            TenderDocumentRowRepository::new(&connection)
                .find_one_by_id_any_store(document_id)
                .unwrap(),
            None
        );
    }
    for file_id in &parts.file_reference_ids {
        let version = TenderDocumentVersionRowRepository::new(&connection)
            .find_one_by_id_any_store(file_id)
            .unwrap()
            .unwrap();
        assert!(version.removed_datetime.is_some());
    }

    // covers: OMS-REG-PRCM-06.5
    // covers: OMS-REG-PRCM-OVW-04.9
    // covers: OMS-REG-PRCM-OVW-04.10
    let deleted = tender_logs(&connection, "draft", ActivityLogType::TenderDeleted);
    assert_eq!(deleted.len(), 1);
    assert_eq!(deleted[0].user_id, Some(mock_user_account_a().id));
    // The entry written when the tender was created is kept exactly as it was.
    assert_eq!(
        tender_logs(&connection, "draft", ActivityLogType::TenderCreated),
        created_entries
    );
    // Entries are only ever inserted: writing one again under its id, changed, is rejected.
    assert!(
        ActivityLogRowRepository::new(&connection)
            .insert_one(&ActivityLogRow {
                user_id: None,
                changed_to: Some("changed".to_string()),
                ..created_entries[0].clone()
            })
            .is_err()
    );
    assert_eq!(
        tender_logs(&connection, "draft", ActivityLogType::TenderCreated),
        created_entries
    );

    // covers: OMS-REG-PRCM-OVW-04.8
    assert_eq!(insert("next").tender_number, 3);
}

#[actix_rt::test]
async fn delete_tenders_checks_each_on_its_own() {
    let (_, connection, connection_manager, _) = setup_all(
        "delete_tenders_checks_each_on_its_own",
        MockDataInserts::all(),
    )
    .await;
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let service = service_provider.tender_service;
    let repo = TenderRowRepository::new(&connection);

    let draft_one = tender_row("draft_one", 1, TenderStatus::Planning);
    let draft_two = tender_row("draft_two", 2, TenderStatus::Planning);
    let returned = TenderRow {
        confirmed_datetime: None,
        confirmed_by: None,
        ..tender_row("returned", 3, TenderStatus::Planning)
    };
    let other_store = TenderRow {
        store_id: mock_store_b().id,
        ..tender_row("other_store", 4, TenderStatus::Planning)
    };
    for tender in [&draft_one, &draft_two, &returned, &other_store] {
        repo.upsert_one(tender).unwrap();
    }
    log_confirmed(&connection, "returned");

    let mut later_ids = Vec::new();
    for (number, status) in [
        TenderStatus::Confirmed,
        TenderStatus::Advertised,
        TenderStatus::ResponsesReceived,
        TenderStatus::Evaluation,
        TenderStatus::NegotiationAndAward,
        TenderStatus::Finalised,
    ]
    .into_iter()
    .enumerate()
    {
        let id = format!("later_{number}");
        repo.upsert_one(&tender_row(&id, 10 + number as i64, status))
            .unwrap();
        later_ids.push(id);
    }

    // covers: OMS-REG-PRCM-OVW-04.2
    // covers: OMS-REG-PRCM-03.2
    // Deleting is disabled at every status after Planning: it is rejected and the tender stays.
    for result in service.delete_tenders(&context, &mock_store_a().id, later_ids) {
        assert_eq!(
            result.result,
            Err(DeleteTenderError::TenderNotInPlanning),
            "{}",
            result.input
        );
        assert!(
            repo.find_one_by_id_any_store(&result.input)
                .unwrap()
                .is_some()
        );
    }

    // covers: OMS-REG-PRCM-OVW-04.3
    // covers: OMS-REG-PRCM-OVW-04.12
    let results = service.delete_tenders(
        &context,
        &mock_store_a().id,
        vec![
            "draft_one".to_string(),
            "returned".to_string(),
            "missing".to_string(),
            "other_store".to_string(),
            "draft_two".to_string(),
        ],
    );
    let outcomes: Vec<_> = results
        .into_iter()
        .map(|result| (result.input, result.result))
        .collect();
    assert_eq!(
        outcomes,
        vec![
            ("draft_one".to_string(), Ok("draft_one".to_string())),
            (
                "returned".to_string(),
                Err(DeleteTenderError::TenderHasBeenConfirmed)
            ),
            (
                "missing".to_string(),
                Err(DeleteTenderError::TenderDoesNotExist)
            ),
            (
                "other_store".to_string(),
                Err(DeleteTenderError::TenderDoesNotExist)
            ),
            ("draft_two".to_string(), Ok("draft_two".to_string())),
        ]
    );
    assert!(repo.find_one_by_id_any_store("returned").unwrap().is_some());
    assert!(
        repo.find_one_by_id_any_store("draft_one")
            .unwrap()
            .is_none()
    );
    assert!(
        repo.find_one_by_id_any_store("draft_two")
            .unwrap()
            .is_none()
    );
}

#[actix_rt::test]
async fn delete_a_tender_with_more_lines_than_one_statement_names() {
    let (_, connection, connection_manager, _) = setup_all(
        "delete_a_tender_with_more_lines_than_one_statement_names",
        MockDataInserts::all(),
    )
    .await;
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    TenderRowRepository::new(&connection)
        .upsert_one(&tender_row("long", 1, TenderStatus::Planning))
        .unwrap();
    let line_repository = TenderLineRowRepository::new(&connection);
    // Its lines' ids are read and deleted a batch at a time.
    let line_count = repository::TENDER_IDS_PER_STATEMENT as i64 * 2 + 1;
    for number in 1..=line_count {
        line_repository
            .upsert_one(&tender_line_row(
                &format!("long_{number}"),
                "long",
                number,
                &mock_item_a().id,
                LineQuantity::None,
            ))
            .unwrap();
    }

    // covers: OMS-REG-PRCM-OVW-04.1
    // covers: OMS-REG-PRCM-OVW-04.5
    let results = service_provider.tender_service.delete_tenders(
        &context,
        &mock_store_a().id,
        vec!["long".to_string()],
    );
    assert_eq!(results[0].result, Ok("long".to_string()));
    for number in [1, line_count / 2, line_count] {
        assert_eq!(
            line_repository
                .find_one_by_id_any_store(&format!("long_{number}"))
                .unwrap(),
            None
        );
    }
}
