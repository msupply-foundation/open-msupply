use chrono::Utc;
use repository::{
    ActivityLogType, PermissionType, RepositoryError, TenderFinaliseReason, TenderRowRepository,
    TenderStatus, UserPermissionRow, UserPermissionRowRepository,
    mock::{MockDataInserts, mock_store_a, mock_user_account_a},
    test_db::setup_all,
};
use serde_json::{Value, json};
use strum::IntoEnumIterator;

use crate::{
    NullableUpdate,
    service_provider::ServiceProvider,
    tender::{
        FinaliseTenderError, FinaliseTenderInput, UpdateTenderError, UpdateTenderInput,
        finalise_reasons_for_status,
        test_util::{seed_tender_parts, tender_logs, tender_row},
    },
};

fn finalise(
    id: &str,
    reason: Option<TenderFinaliseReason>,
    comment: Option<&str>,
) -> FinaliseTenderInput {
    FinaliseTenderInput {
        id: id.to_string(),
        reason,
        comment: comment.map(str::to_string),
    }
}

const ACTIVE_STATUSES: [TenderStatus; 6] = [
    TenderStatus::Planning,
    TenderStatus::Confirmed,
    TenderStatus::Advertised,
    TenderStatus::ResponsesReceived,
    TenderStatus::Evaluation,
    TenderStatus::NegotiationAndAward,
];

#[actix_rt::test]
async fn finalise_tender_from_each_status() {
    let (_, connection, connection_manager, _) =
        setup_all("finalise_tender_from_each_status", MockDataInserts::all()).await;
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let service = service_provider.tender_service;
    let repo = TenderRowRepository::new(&connection);

    let expected_reasons = |status| {
        use TenderFinaliseReason::*;
        match status {
            TenderStatus::Planning | TenderStatus::Confirmed => vec![DidNotProgress, Other],
            TenderStatus::Advertised => vec![Withdrawn, NoQuotesReceived, Other],
            TenderStatus::ResponsesReceived | TenderStatus::Evaluation => {
                vec![NoAcceptableQuotesReceived, Other]
            }
            TenderStatus::NegotiationAndAward => {
                vec![NoFurtherOrdersToBeMade, SupplyTermEnded, Other]
            }
            TenderStatus::Finalised => vec![],
        }
    };

    for (index, status) in ACTIVE_STATUSES.into_iter().enumerate() {
        assert_eq!(
            finalise_reasons_for_status(status),
            expected_reasons(status)
        );

        // covers: OMS-REG-PRCM-08.11
        for reason in
            TenderFinaliseReason::iter().filter(|reason| !expected_reasons(status).contains(reason))
        {
            let id = format!("not_fitting_{index}_{reason}");
            repo.upsert_one(&tender_row(&id, 100 + index as i64, status))
                .unwrap();
            assert_eq!(
                service.finalise_tender(
                    &context,
                    &mock_store_a().id,
                    finalise(&id, Some(reason), None)
                ),
                Err(FinaliseTenderError::ReasonNotAllowedAtStatus),
                "{reason:?} at {status:?}"
            );
        }

        // covers: OMS-REG-PRCM-02.10
        // covers: OMS-REG-PRCM-02.14
        // covers: OMS-REG-PRCM-08.2
        // covers: OMS-REG-PRCM-08.3
        for reason in expected_reasons(status) {
            let id = format!("tender_{index}_{reason}");
            let tender = tender_row(&id, index as i64 + 1, status);
            repo.upsert_one(&tender).unwrap();
            let before = Utc::now().naive_utc();
            let finalised = service
                .finalise_tender(
                    &context,
                    &mock_store_a().id,
                    finalise(&id, Some(reason), Some("Explained")),
                )
                .unwrap();
            assert_eq!(finalised.status, TenderStatus::Finalised);
            assert_eq!(finalised.finalise_reason, Some(reason));
            assert!(finalised.finalised_datetime.unwrap() >= before);
            // covers: OMS-REG-PRCM-01.4
            assert_eq!(finalised.tender_number, tender.tender_number);

            // covers: OMS-REG-PRCM-06.2
            let logs = tender_logs(&connection, &id, ActivityLogType::TenderFinalised);
            assert_eq!(logs.len(), 1);
            let to: Value = serde_json::from_str(logs[0].changed_to.as_deref().unwrap()).unwrap();
            assert_eq!(to["status"], json!("FINALISED"));
            assert_eq!(to["finalise-reason"], json!(reason.as_ref()));
        }
    }
}

#[actix_rt::test]
async fn finalise_tender_needs_a_reason_and_explanation() {
    let (_, connection, connection_manager, _) = setup_all(
        "finalise_tender_needs_a_reason_and_explanation",
        MockDataInserts::all(),
    )
    .await;
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let service = service_provider.tender_service;
    let store_id = mock_store_a().id;
    TenderRowRepository::new(&connection)
        .upsert_one(&tender_row("tender", 1, TenderStatus::Advertised))
        .unwrap();

    // covers: OMS-REG-PRCM-08.1
    assert_eq!(
        service.finalise_tender(&context, &store_id, finalise("tender", None, Some("Why"))),
        Err(FinaliseTenderError::ReasonRequired)
    );
    // covers: OMS-REG-PRCM-08.12
    assert_eq!(
        service.finalise_tender(
            &context,
            &store_id,
            finalise("tender", Some(TenderFinaliseReason::Other), None)
        ),
        Err(FinaliseTenderError::CommentRequiredForOther)
    );
    assert_eq!(
        service.finalise_tender(
            &context,
            &store_id,
            finalise("tender", Some(TenderFinaliseReason::Other), Some("   "))
        ),
        Err(FinaliseTenderError::CommentRequiredForOther)
    );

    // covers: OMS-REG-PRCM-08.13
    let finalised = service
        .finalise_tender(
            &context,
            &store_id,
            finalise(
                "tender",
                Some(TenderFinaliseReason::Other),
                Some("Programme closed"),
            ),
        )
        .unwrap();
    assert_eq!(
        finalised.finalise_comment.as_deref(),
        Some("Programme closed")
    );

    // covers: OMS-REG-PRCM-08.5
    assert_eq!(
        service.finalise_tender(
            &context,
            &store_id,
            finalise("tender", Some(TenderFinaliseReason::Other), Some("Again"))
        ),
        Err(FinaliseTenderError::TenderAlreadyFinalised)
    );
    assert_eq!(
        service.finalise_tender(
            &context,
            &store_id,
            finalise("missing", Some(TenderFinaliseReason::Other), Some("x"))
        ),
        Err(FinaliseTenderError::TenderDoesNotExist)
    );
}

#[actix_rt::test]
async fn finalised_tender_documents_can_still_be_read() {
    let (_, connection, connection_manager, _) = setup_all(
        "finalised_tender_documents_can_still_be_read",
        MockDataInserts::all(),
    )
    .await;
    // Supplier and quote documents are shown only to a user who can view suppliers' quotes.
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
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let store_id = mock_store_a().id;
    TenderRowRepository::new(&connection)
        .upsert_one(&tender_row("tender", 1, TenderStatus::Advertised))
        .unwrap();
    let parts = seed_tender_parts(&connection, "tender");

    service_provider
        .tender_service
        .finalise_tender(
            &context,
            &store_id,
            finalise("tender", Some(TenderFinaliseReason::Withdrawn), None),
        )
        .unwrap();

    // covers: OMS-REG-PRCM-08.9
    // The documents and each of their files are still returned once the tender is finalised,
    // so they can be downloaded.
    let documents = service_provider
        .tender_document_service
        .get_tender_documents(&context, &store_id, "tender", None)
        .unwrap();
    let mut document_ids: Vec<String> = documents
        .iter()
        .map(|document| document.document.id.clone())
        .collect();
    document_ids.sort();
    let mut expected_document_ids = parts.document_ids.clone();
    expected_document_ids.sort();
    assert_eq!(document_ids, expected_document_ids);

    let mut file_ids: Vec<String> = documents
        .iter()
        .flat_map(|document| document.versions.iter().map(|file| file.id.clone()))
        .collect();
    file_ids.sort();
    let mut expected_file_ids = parts.file_reference_ids.clone();
    expected_file_ids.sort();
    assert_eq!(file_ids, expected_file_ids);
}

#[actix_rt::test]
async fn an_action_disabled_at_the_status_is_rejected() {
    let (_, connection, connection_manager, _) = setup_all(
        "an_action_disabled_at_the_status_is_rejected",
        MockDataInserts::all(),
    )
    .await;
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let service = service_provider.tender_service;
    let store_id = mock_store_a().id;
    let repo = TenderRowRepository::new(&connection);
    repo.upsert_one(&tender_row("finalised", 1, TenderStatus::Finalised))
        .unwrap();
    let before = repo.find_one_by_id_any_store("finalised").unwrap().unwrap();

    // covers: OMS-REG-PRCM-03.2
    // At Finalised every action that would change the tender is disabled: finalising it again
    // is rejected and leaves it as it was, with nothing added to its log.
    for reason in TenderFinaliseReason::iter() {
        assert_eq!(
            service.finalise_tender(
                &context,
                &store_id,
                finalise("finalised", Some(reason), Some("Again"))
            ),
            Err(FinaliseTenderError::TenderAlreadyFinalised),
            "{reason:?}"
        );
    }
    assert_eq!(
        repo.find_one_by_id_any_store("finalised").unwrap().unwrap(),
        before
    );
    assert!(tender_logs(&connection, "finalised", ActivityLogType::TenderFinalised).is_empty());
}

/// Editing a tender's notes while it is finalised, handled at once as two requests are. Another
/// transaction holds the tender row while the finalisation and then the edit start, so on
/// Postgres both wait for it, in that order. Without the tender lock in the edit, it reads the
/// tender before the finalisation commits, and writing back that read puts the tender back to
/// Evaluation. With the lock it reads the finalised tender and is refused. The edit can still go
/// first: SQLite runs one write transaction at a time, in no set order, and on a slow machine the
/// edit can reach the row before the finalisation does on Postgres too. Then the edit is accepted
/// and the finalisation follows it, which is also correct.
#[actix_rt::test]
async fn editing_notes_while_finalising_keeps_the_tender_finalised() {
    let (_, connection, connection_manager, _) = setup_all(
        "editing_tender_notes_while_finalising",
        MockDataInserts::all(),
    )
    .await;
    TenderRowRepository::new(&connection)
        .upsert_one(&tender_row("tender", 1, TenderStatus::Evaluation))
        .unwrap();
    let service_provider = ServiceProvider::new(connection_manager);
    let context = || {
        service_provider
            .context(mock_store_a().id, mock_user_account_a().id)
            .unwrap()
    };

    // How long a request is given to reach the tender row and wait on it.
    const QUEUE_TIME: std::time::Duration = std::time::Duration::from_millis(500);
    let held = std::sync::Barrier::new(2);
    let edited = std::thread::scope(|scope| {
        let holder = scope.spawn(|| {
            context()
                .connection
                .transaction_sync(|connection| {
                    TenderRowRepository::new(connection)
                        .find_one_by_id_for_update(&mock_store_a().id, "tender")?;
                    held.wait();
                    std::thread::sleep(QUEUE_TIME * 2);
                    Ok::<_, RepositoryError>(())
                })
                .unwrap();
        });
        held.wait();
        let finalisation = scope.spawn(|| {
            service_provider.tender_service.finalise_tender(
                &context(),
                &mock_store_a().id,
                finalise(
                    "tender",
                    Some(TenderFinaliseReason::NoAcceptableQuotesReceived),
                    None,
                ),
            )
        });
        std::thread::sleep(QUEUE_TIME);
        let edit = scope.spawn(|| {
            service_provider.tender_service.update_tender(
                &context(),
                &mock_store_a().id,
                UpdateTenderInput {
                    id: "tender".to_string(),
                    notes: Some(NullableUpdate {
                        value: Some("Late note".to_string()),
                    }),
                    ..Default::default()
                },
            )
        });
        holder.join().unwrap();
        finalisation.join().unwrap().unwrap();
        edit.join().unwrap()
    });

    // The tender stays finalised, with its reason, whichever went first.
    let tender = TenderRowRepository::new(&connection)
        .find_one_by_id_any_store("tender")
        .unwrap()
        .unwrap();
    assert_eq!(tender.status, TenderStatus::Finalised);
    assert_eq!(
        tender.finalise_reason,
        Some(TenderFinaliseReason::NoAcceptableQuotesReceived)
    );
    match edited {
        Err(UpdateTenderError::TenderIsFinalised) => {}
        Ok(_) => assert_eq!(tender.notes.as_deref(), Some("Late note")),
        Err(error) => panic!("unexpected edit error: {error:?}"),
    }
}
