use chrono::{NaiveDate, Utc};
use repository::{
    ActivityLogType, Incoterm, StorageConnection, TenderDocumentPurpose, TenderDocumentVersionRow,
    TenderFinaliseReason, TenderRow, TenderRowRepository, TenderSourcingType, TenderStatus,
    mock::{MockDataInserts, mock_store_a, mock_user_account_a, mock_user_account_b},
    test_db::setup_all_with_data,
};
use serde_json::{Value, json};
use strum::IntoEnumIterator;

use crate::{
    NullableUpdate,
    service_provider::{ServiceContext, ServiceProvider},
    tender::{
        FinaliseTenderInput, MarkTenderAsSentInput, ReturnTenderToPlanningError, TenderDetailField,
        UpdateTenderError, UpdateTenderInput,
        confirm::test::{
            complete_plan, confirm, item_with_unit_data, return_to_planning, seed_ready_tender,
        },
        test_util::{
            CATEGORY_KEY, CATEGORY_MEDICINES, seed_tender_category, tender_at_status, tender_logs,
        },
    },
    tender_document::{
        RecordTenderDocumentUploadInput, RemoveTenderDocumentVersionError,
        RemoveTenderDocumentVersionInput, StoredTenderDocumentFile, TenderDocumentOwner,
        UploadTenderDocumentError, UploadTenderDocumentInput,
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

fn today() -> NaiveDate {
    Utc::now().date_naive()
}

#[actix_rt::test]
async fn return_tender_to_planning_clears_the_confirmation() {
    let (connection, service_provider, context) =
        setup("return_tender_to_planning_clears_the_confirmation").await;
    let service = &service_provider.tender_service;
    let store_id = mock_store_a().id;
    seed_ready_tender(&connection, "tender", 1);
    let first = service
        .confirm_tender(&context, &store_id, confirm("tender"))
        .unwrap();

    // covers: OMS-REG-PRCM-02.16
    // covers: OMS-REG-PRCM-02.17
    let returned = service
        .return_tender_to_planning(&context, &store_id, return_to_planning("tender"))
        .unwrap();
    assert_eq!(returned.status, TenderStatus::Planning);
    assert_eq!(returned.confirmed_datetime, None);
    assert_eq!(returned.confirmed_by, None);
    assert_eq!(returned.tender_number, first.tender_number);

    // covers: OMS-REG-PRCM-06.14
    let returns = tender_logs(
        &connection,
        "tender",
        ActivityLogType::TenderReturnedToPlanning,
    );
    assert_eq!(returns.len(), 1);
    assert_eq!(returns[0].user_id, Some(mock_user_account_a().id));
    let to: Value = serde_json::from_str(returns[0].changed_to.as_deref().unwrap()).unwrap();
    assert_eq!(to["status"], json!("PLANNING"));
    assert_eq!(
        tender_logs(&connection, "tender", ActivityLogType::TenderConfirmed).len(),
        1
    );

    // covers: OMS-REG-PRCM-02.18
    let other_user = service_provider
        .context(store_id.clone(), mock_user_account_b().id)
        .unwrap();
    let again = service
        .confirm_tender(&other_user, &store_id, confirm("tender"))
        .unwrap();
    assert_eq!(again.status, TenderStatus::Confirmed);
    assert_eq!(again.confirmed_by, Some(mock_user_account_b().id));
    assert!(again.confirmed_datetime.unwrap() >= first.confirmed_datetime.unwrap());
    // Both confirmations are kept in the log.
    let confirmations = tender_logs(&connection, "tender", ActivityLogType::TenderConfirmed);
    assert_eq!(confirmations.len(), 2);
    assert_eq!(confirmations[1].user_id, Some(mock_user_account_b().id));

    assert_eq!(
        service.return_tender_to_planning(&context, &store_id, return_to_planning("missing")),
        Err(ReturnTenderToPlanningError::TenderDoesNotExist)
    );
}

#[actix_rt::test]
async fn return_to_planning_is_rejected_except_from_confirmed() {
    let (connection, service_provider, context) =
        setup("return_to_planning_is_rejected_except_from_confirmed").await;
    let service = &service_provider.tender_service;
    let repo = TenderRowRepository::new(&connection);

    // covers: OMS-REG-PRCM-02.19
    for (number, status) in TenderStatus::iter().enumerate() {
        if status == TenderStatus::Confirmed {
            continue;
        }
        let id = format!("tender_{number}");
        let tender = tender_at_status(&id, number as i64 + 1, status);
        repo.upsert_one(&tender).unwrap();
        assert_eq!(
            service.return_tender_to_planning(
                &context,
                &mock_store_a().id,
                return_to_planning(&id)
            ),
            Err(ReturnTenderToPlanningError::TenderNotConfirmed),
            "{status:?}"
        );
        assert_eq!(repo.find_one_by_id_any_store(&id).unwrap().unwrap(), tender);
    }
}

/// Each status move this module and its siblings make, and the existing ones (changing the
/// plan, finalising), tried at every status: a status is reached only from the one just before
/// it, apart from Finalised, and only returning a confirmed tender moves one back.
#[actix_rt::test]
async fn status_moves_never_skip_or_go_back() {
    let (connection, service_provider, context) = setup("status_moves_never_skip_or_go_back").await;
    let service = &service_provider.tender_service;
    let store_id = mock_store_a().id;
    let repo = TenderRowRepository::new(&connection);
    let position = |status: TenderStatus| TenderStatus::iter().position(|s| s == status).unwrap();

    #[derive(Clone, Copy, Debug)]
    enum Move {
        Update,
        Confirm,
        ReturnToPlanning,
        MarkAsSent,
        Finalise,
    }
    let moves = [
        Move::Update,
        Move::Confirm,
        Move::ReturnToPlanning,
        Move::MarkAsSent,
        Move::Finalise,
    ];

    let mut number = 0;
    for status in TenderStatus::iter() {
        for tender_move in moves {
            number += 1;
            let id = format!("tender_{number}");
            // A tender with nothing holding up any move, at `status`.
            seed_ready_tender(&connection, &id, number);
            let seeded = tender_at_status(&id, number, status);
            repo.upsert_one(&TenderRow {
                status,
                confirmed_datetime: seeded.confirmed_datetime,
                confirmed_by: seeded.confirmed_by,
                advertised_datetime: seeded.advertised_datetime,
                finalised_datetime: seeded.finalised_datetime,
                ..complete_plan(&id, number)
            })
            .unwrap();

            let moved = match tender_move {
                Move::Update => service
                    .update_tender(
                        &context,
                        &store_id,
                        UpdateTenderInput {
                            id: id.clone(),
                            notes: Some(NullableUpdate {
                                value: Some("Note".to_string()),
                            }),
                            ..Default::default()
                        },
                    )
                    .is_ok(),
                Move::Confirm => service
                    .confirm_tender(&context, &store_id, confirm(&id))
                    .is_ok(),
                Move::ReturnToPlanning => service
                    .return_tender_to_planning(&context, &store_id, return_to_planning(&id))
                    .is_ok(),
                Move::MarkAsSent => service
                    .mark_tender_as_sent(
                        &context,
                        &store_id,
                        MarkTenderAsSentInput { id: id.clone() },
                        today(),
                    )
                    .is_ok(),
                Move::Finalise => service
                    .finalise_tender(
                        &context,
                        &store_id,
                        FinaliseTenderInput {
                            id: id.clone(),
                            reason: Some(TenderFinaliseReason::Other),
                            comment: Some("Closed".to_string()),
                        },
                    )
                    .is_ok(),
            };
            let after = repo.find_one_by_id_any_store(&id).unwrap().unwrap().status;
            let (from, to) = (position(status), position(after));

            // covers: OMS-REG-PRCM-02.13
            if to > from {
                assert!(
                    to == from + 1 || after == TenderStatus::Finalised,
                    "{tender_move:?} moved {status:?} to {after:?}"
                );
            }
            // covers: OMS-REG-PRCM-02.15
            if to < from {
                assert!(
                    status == TenderStatus::Confirmed && after == TenderStatus::Planning,
                    "{tender_move:?} moved {status:?} back to {after:?}"
                );
            }

            // Each move succeeds exactly where the lifecycle allows it.
            let expected = match tender_move {
                Move::Update | Move::Finalise => status != TenderStatus::Finalised,
                Move::Confirm => status == TenderStatus::Planning,
                Move::ReturnToPlanning | Move::MarkAsSent => status == TenderStatus::Confirmed,
            };
            assert_eq!(moved, expected, "{tender_move:?} at {status:?}");
        }
    }
}

#[actix_rt::test]
async fn confirming_locks_the_plan_until_returned_to_planning() {
    let (connection, service_provider, context) =
        setup("confirming_locks_the_plan_until_returned_to_planning").await;
    let service = &service_provider.tender_service;
    let store_id = mock_store_a().id;
    seed_tender_category(&connection);
    seed_ready_tender(&connection, "tender", 1);
    seed_ready_tender(&connection, "finalised", 2);
    let update = |id: &str, input: UpdateTenderInput| {
        service.update_tender(
            &context,
            &store_id,
            UpdateTenderInput {
                id: id.to_string(),
                ..input
            },
        )
    };
    let set = |value: &str| {
        Some(NullableUpdate {
            value: Some(value.to_string()),
        })
    };
    let datetime = NaiveDate::from_ymd_opt(2026, 8, 1)
        .unwrap()
        .and_hms_opt(9, 0, 0)
        .unwrap();
    // A change to each detail locked at confirmation, and the field it names.
    let locked_changes = || {
        vec![
            (
                UpdateTenderInput {
                    reference: set("REF-2"),
                    ..Default::default()
                },
                TenderDetailField::Reference,
            ),
            (
                UpdateTenderInput {
                    description: set("Vaccines"),
                    ..Default::default()
                },
                TenderDetailField::Description,
            ),
            (
                UpdateTenderInput {
                    method: Some(NullableUpdate {
                        value: Some(repository::TenderMethod::Rfq),
                    }),
                    ..Default::default()
                },
                TenderDetailField::Method,
            ),
            (
                UpdateTenderInput {
                    incoterm: Some(NullableUpdate {
                        value: Some(Incoterm::Fob),
                    }),
                    ..Default::default()
                },
                TenderDetailField::Incoterm,
            ),
            (
                UpdateTenderInput {
                    workflow: Some(repository::TenderWorkflow::Governance),
                    ..Default::default()
                },
                TenderDetailField::Workflow,
            ),
            (
                UpdateTenderInput {
                    custom_fields: Some(serde_json::Map::from_iter([(
                        CATEGORY_KEY.to_string(),
                        json!(CATEGORY_MEDICINES),
                    )])),
                    ..Default::default()
                },
                TenderDetailField::CustomFields,
            ),
            (
                UpdateTenderInput {
                    planned_advertisement_datetime: Some(NullableUpdate {
                        value: Some(datetime),
                    }),
                    ..Default::default()
                },
                TenderDetailField::PlannedAdvertisementDatetime,
            ),
            (
                UpdateTenderInput {
                    response_deadline_datetime: Some(NullableUpdate {
                        value: Some(datetime),
                    }),
                    ..Default::default()
                },
                TenderDetailField::ResponseDeadlineDatetime,
            ),
            (
                UpdateTenderInput {
                    term: Some(NullableUpdate {
                        value: Some(repository::TenderTerm::ContractEndDate),
                    }),
                    ..Default::default()
                },
                TenderDetailField::Term,
            ),
        ]
    };

    service
        .confirm_tender(&context, &store_id, confirm("tender"))
        .unwrap();

    // covers: OMS-REG-PRCM-PLN-02.10
    for (input, field) in locked_changes() {
        assert_eq!(
            update("tender", input),
            Err(UpdateTenderError::FieldReadOnly(field)),
            "{field:?}"
        );
    }
    // covers: OMS-REG-PRCM-PLN-02.11
    assert_eq!(
        update(
            "tender",
            UpdateTenderInput {
                sourcing_type: Some(TenderSourcingType::DirectContracting),
                ..Default::default()
            }
        ),
        Err(UpdateTenderError::FieldReadOnly(
            TenderDetailField::SourcingType
        ))
    );

    // covers: OMS-REG-PRCM-PLN-02.12
    let noted = update(
        "tender",
        UpdateTenderInput {
            notes: set("Called the supplier"),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(noted.notes.as_deref(), Some("Called the supplier"));
    service
        .mark_tender_as_sent(
            &context,
            &store_id,
            MarkTenderAsSentInput {
                id: "tender".to_string(),
            },
            today(),
        )
        .unwrap();
    assert!(
        update(
            "tender",
            UpdateTenderInput {
                notes: set("Sent by email"),
                ..Default::default()
            }
        )
        .is_ok()
    );

    // covers: OMS-REG-PRCM-PLN-02.14
    service
        .confirm_tender(&context, &store_id, confirm("finalised"))
        .unwrap();
    service
        .finalise_tender(
            &context,
            &store_id,
            FinaliseTenderInput {
                id: "finalised".to_string(),
                reason: Some(TenderFinaliseReason::DidNotProgress),
                comment: None,
            },
        )
        .unwrap();
    assert_eq!(
        update(
            "finalised",
            UpdateTenderInput {
                notes: set("Too late"),
                ..Default::default()
            }
        ),
        Err(UpdateTenderError::TenderIsFinalised)
    );

    // covers: OMS-REG-PRCM-PLN-02.15
    seed_ready_tender(&connection, "returned", 3);
    service
        .confirm_tender(&context, &store_id, confirm("returned"))
        .unwrap();
    service
        .return_tender_to_planning(&context, &store_id, return_to_planning("returned"))
        .unwrap();
    for (input, field) in locked_changes() {
        assert!(update("returned", input).is_ok(), "{field:?}");
    }
    assert_eq!(
        update(
            "returned",
            UpdateTenderInput {
                sourcing_type: Some(TenderSourcingType::DirectContracting),
                method: Some(NullableUpdate { value: None }),
                ..Default::default()
            }
        )
        .map(|tender| tender.sourcing_type),
        Ok(TenderSourcingType::DirectContracting)
    );
}

#[actix_rt::test]
async fn confirming_locks_the_documents_for_suppliers_until_returned_to_planning() {
    let (connection, service_provider, context) =
        setup("confirming_locks_the_documents_for_suppliers_until_returned_to_planning").await;
    let service = &service_provider.tender_service;
    let documents = &service_provider.tender_document_service;
    let store_id = mock_store_a().id;
    seed_ready_tender(&connection, "tender", 1);

    let upload = |purpose: TenderDocumentPurpose,
                  file_name: &str,
                  file_id: &str|
     -> Result<TenderDocumentVersionRow, UploadTenderDocumentError> {
        let upload = UploadTenderDocumentInput {
            tender_id: "tender".to_string(),
            owner: TenderDocumentOwner::Tender,
            purpose,
            file_name: file_name.to_string(),
        };
        let target = documents.prepare_tender_document_upload(&context, &store_id, &upload)?;
        documents.record_tender_document_upload(
            &context,
            &store_id,
            RecordTenderDocumentUploadInput {
                upload,
                document_id: target.document_id,
                file: StoredTenderDocumentFile {
                    id: file_id.to_string(),
                    total_bytes: 1024,
                    mime_type: Some("application/pdf".to_string()),
                },
            },
        )
    };
    let remove = |file_id: &str| {
        documents.remove_tender_document_version(
            &context,
            &store_id,
            RemoveTenderDocumentVersionInput {
                id: file_id.to_string(),
            },
        )
    };
    // The file names listed in each panel, at the tender's current status.
    let listed = |purpose: TenderDocumentPurpose| -> Vec<String> {
        documents
            .get_tender_documents(&context, &store_id, "tender", Some(purpose))
            .unwrap()
            .into_iter()
            .flat_map(|document| document.versions)
            .map(|version| version.id)
            .collect()
    };
    use TenderDocumentPurpose::{ForSuppliers, Internal};

    upload(ForSuppliers, "spec.pdf", "spec_1").unwrap();
    upload(ForSuppliers, "spec.pdf", "spec_2").unwrap();
    upload(Internal, "budget.pdf", "budget_1").unwrap();
    upload(Internal, "budget.pdf", "budget_2").unwrap();
    // covers: OMS-REG-PRCM-PLN-03.7
    assert_eq!(listed(ForSuppliers), vec!["spec_1", "spec_2"]);

    service
        .confirm_tender(&context, &store_id, confirm("tender"))
        .unwrap();

    // covers: OMS-REG-PRCM-PLN-03.3
    assert_eq!(
        upload(ForSuppliers, "spec.pdf", "spec_3"),
        Err(UploadTenderDocumentError::DocumentsForSuppliersLocked)
    );
    assert_eq!(
        upload(ForSuppliers, "terms.pdf", "terms_1"),
        Err(UploadTenderDocumentError::DocumentsForSuppliersLocked)
    );
    // covers: OMS-REG-PRCM-PLN-03.4
    assert_eq!(
        remove("spec_2"),
        Err(RemoveTenderDocumentVersionError::DocumentsForSuppliersLocked)
    );
    // covers: OMS-REG-PRCM-PLN-03.5
    assert!(upload(Internal, "minutes.pdf", "minutes_1").is_ok());
    // covers: OMS-REG-PRCM-PLN-03.8
    assert!(remove("budget_2").is_ok());
    // covers: OMS-REG-PRCM-PLN-03.7
    assert_eq!(listed(ForSuppliers), vec!["spec_1", "spec_2"]);
    assert_eq!(listed(Internal), vec!["budget_1", "minutes_1"]);

    // covers: OMS-REG-PRCM-PLN-03.9
    service
        .return_tender_to_planning(&context, &store_id, return_to_planning("tender"))
        .unwrap();
    assert!(upload(ForSuppliers, "spec.pdf", "spec_3").is_ok());
    assert!(remove("spec_1").is_ok());
    assert_eq!(listed(ForSuppliers), vec!["spec_2", "spec_3"]);

    // Advertised and on: documents for suppliers stay locked, internal ones open.
    service
        .confirm_tender(&context, &store_id, confirm("tender"))
        .unwrap();
    service
        .mark_tender_as_sent(
            &context,
            &store_id,
            MarkTenderAsSentInput {
                id: "tender".to_string(),
            },
            today(),
        )
        .unwrap();
    assert_eq!(
        upload(ForSuppliers, "spec.pdf", "spec_4"),
        Err(UploadTenderDocumentError::DocumentsForSuppliersLocked)
    );
    assert!(upload(Internal, "minutes.pdf", "minutes_2").is_ok());

    // covers: OMS-REG-PRCM-PLN-03.6
    service
        .finalise_tender(
            &context,
            &store_id,
            FinaliseTenderInput {
                id: "tender".to_string(),
                reason: Some(TenderFinaliseReason::Withdrawn),
                comment: None,
            },
        )
        .unwrap();
    assert_eq!(
        upload(Internal, "late.pdf", "late_1"),
        Err(UploadTenderDocumentError::TenderIsFinalised)
    );
    assert_eq!(
        remove("minutes_2"),
        Err(RemoveTenderDocumentVersionError::TenderIsFinalised)
    );
    // covers: OMS-REG-PRCM-PLN-03.7
    assert_eq!(listed(ForSuppliers), vec!["spec_2", "spec_3"]);
    assert_eq!(listed(Internal), vec!["budget_1", "minutes_1", "minutes_2"]);
}
