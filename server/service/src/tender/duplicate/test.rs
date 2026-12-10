use chrono::{NaiveDate, Utc};
use repository::{
    ActivityLogType, EqualFilter, Incoterm, TenderAdvertisingRoute, TenderDocumentFilter,
    TenderDocumentRepository, TenderDocumentVersionRowRepository, TenderExchangeRateRowRepository,
    TenderFinaliseReason, TenderLineFilter, TenderLineRepository, TenderLineRow,
    TenderLineRowRepository, TenderMethod, TenderRow, TenderRowRepository, TenderSourcingType,
    TenderStatus, TenderSupplierRowRepository, TenderTerm, TenderWorkflow,
    mock::{MockDataInserts, mock_store_a, mock_user_account_a, mock_user_account_b},
    test_db::setup_all,
};
use serde_json::json;

use crate::{
    service_provider::ServiceProvider,
    sync::test_util_set_is_central_server,
    tender::{
        DuplicateTenderError,
        test_util::{CATEGORY_KEY, CATEGORY_MEDICINES, seed_tender_parts, tender_logs, tender_row},
    },
};

#[actix_rt::test]
async fn duplicate_tenders_copies_what_is_bought_and_how() {
    let (_, connection, connection_manager, _) =
        setup_all("duplicate_tenders_copies", MockDataInserts::all()).await;
    test_util_set_is_central_server(true);
    let service_provider = ServiceProvider::new(connection_manager);
    // The copy is made by a different user from the original's creator.
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_b().id)
        .unwrap();
    let service = service_provider.tender_service;
    let store_id = mock_store_a().id;
    let repo = TenderRowRepository::new(&connection);

    let datetime = |day| {
        NaiveDate::from_ymd_opt(2026, 2, day)
            .unwrap()
            .and_hms_opt(9, 0, 0)
            .unwrap()
    };
    let finalised = TenderRow {
        description: Some("Antimalarials".to_string()),
        reference: Some("REF-9".to_string()),
        sourcing_type: TenderSourcingType::Competitive,
        method: Some(TenderMethod::Rft),
        advertising_route: Some(TenderAdvertisingRoute::Hsh),
        incoterm: Some(Incoterm::Cip),
        workflow: TenderWorkflow::Governance,
        custom_fields: Some(json!({ CATEGORY_KEY: CATEGORY_MEDICINES })),
        planned_advertisement_datetime: Some(datetime(1)),
        response_deadline_datetime: Some(datetime(20)),
        term: Some(TenderTerm::ContractPeriod),
        contract_period_years: Some(1),
        contract_period_months: Some(6),
        contract_period_days: Some(0),
        notes: Some("Original notes".to_string()),
        advertised_datetime: Some(datetime(2)),
        responses_received_datetime: Some(datetime(21)),
        evaluation_datetime: Some(datetime(22)),
        negotiation_and_award_datetime: Some(datetime(23)),
        finalise_reason: Some(TenderFinaliseReason::Other),
        finalise_comment: Some("Budget withdrawn".to_string()),
        ..tender_row("finalised", 41, TenderStatus::Finalised)
    };
    repo.upsert_one(&finalised).unwrap();
    seed_tender_parts(&connection, "finalised");
    // The original's lines hold the item details kept at its confirmation.
    let line_repo = TenderLineRowRepository::new(&connection);
    for line_id in ["finalised_line_1", "finalised_line_2"] {
        let line = line_repo
            .find_one_by_id_any_store(line_id)
            .unwrap()
            .unwrap();
        line_repo
            .upsert_one(&TenderLineRow {
                item_name: Some("Name at confirmation".to_string()),
                unit_name: Some("Tab".to_string()),
                product_specifications: Some("Spec at confirmation".to_string()),
                pack_size: Some(20.0),
                number_of_packs: Some(10),
                total_quantity: Some(200.0),
                supply_conditions: Some("Cold chain".to_string()),
                internal_comment: Some("Short last year".to_string()),
                estimated_price_per_unit: Some(0.15),
                evaluation_note: Some("Compare shelf lives".to_string()),
                is_ranked_by_hand: true,
                ..line
            })
            .unwrap();
    }

    let end_date = TenderRow {
        description: None,
        sourcing_type: TenderSourcingType::DirectContracting,
        method: None,
        term: Some(TenderTerm::ContractEndDate),
        contract_end_date: NaiveDate::from_ymd_opt(2027, 12, 31),
        ..tender_row("end_date", 42, TenderStatus::Confirmed)
    };
    repo.upsert_one(&end_date).unwrap();
    let no_term = TenderRow {
        term: Some(TenderTerm::NoTerm),
        ..tender_row("no_term", 40, TenderStatus::Confirmed)
    };
    repo.upsert_one(&no_term).unwrap();

    let before = Utc::now().naive_utc();
    // covers: OMS-REG-PRCM-OVW-03.17
    // covers: OMS-REG-PRCM-OVW-03.18
    let results = service.duplicate_tenders(
        &context,
        &store_id,
        vec![
            "finalised".to_string(),
            "end_date".to_string(),
            "no_term".to_string(),
        ],
    );
    assert_eq!(results.len(), 3);
    let copy = results[0].result.as_ref().unwrap().clone();
    let end_date_copy = results[1].result.as_ref().unwrap().clone();
    let no_term_copy = results[2].result.as_ref().unwrap().clone();
    assert_eq!(results[0].input, "finalised");
    assert_ne!(copy.id, end_date_copy.id);

    // covers: OMS-REG-PRCM-OVW-03.1
    assert_eq!(copy.tender_number, 43);
    assert_eq!(end_date_copy.tender_number, 44);
    // covers: OMS-REG-PRCM-OVW-03.2
    assert_eq!(copy.status, TenderStatus::Planning);
    // covers: OMS-REG-PRCM-OVW-03.3
    assert_eq!(copy.created_by, mock_user_account_b().id);
    assert!(copy.created_datetime >= before);
    assert_eq!(copy.store_id, store_id);

    // covers: OMS-REG-PRCM-OVW-03.4
    assert_eq!(copy.description.as_deref(), Some("Antimalarials (copy)"));
    // covers: OMS-REG-PRCM-OVW-03.23
    assert_eq!(end_date_copy.description, None);
    // covers: OMS-REG-PRCM-OVW-03.5
    assert_eq!(copy.sourcing_type, TenderSourcingType::Competitive);
    assert_eq!(copy.method, Some(TenderMethod::Rft));
    assert_eq!(
        end_date_copy.sourcing_type,
        TenderSourcingType::DirectContracting
    );
    // covers: OMS-REG-PRCM-OVW-03.6
    assert_eq!(copy.incoterm, Some(Incoterm::Cip));
    assert_eq!(copy.term, Some(TenderTerm::ContractPeriod));
    // covers: OMS-REG-PRCM-OVW-03.26
    assert_eq!(no_term_copy.term, Some(TenderTerm::NoTerm));
    // covers: OMS-REG-PRCM-OVW-03.7
    assert_eq!(copy.advertising_route, Some(TenderAdvertisingRoute::Hsh));
    // covers: OMS-REG-PRCM-OVW-03.25
    assert_eq!(
        (
            copy.contract_period_years,
            copy.contract_period_months,
            copy.contract_period_days
        ),
        (Some(1), Some(6), Some(0))
    );
    // covers: OMS-REG-PRCM-PLN-01.20
    assert_eq!(copy.workflow, TenderWorkflow::Governance);
    assert_eq!(
        copy.custom_fields,
        Some(json!({ CATEGORY_KEY: CATEGORY_MEDICINES }))
    );
    // covers: OMS-REG-PRCM-OVW-03.12
    assert_eq!(copy.notes.as_deref(), Some("Duplicated from tender 41"));

    // covers: OMS-REG-PRCM-OVW-03.11
    assert_eq!(copy.reference, None);
    assert_eq!(copy.planned_advertisement_datetime, None);
    assert_eq!(copy.response_deadline_datetime, None);
    // covers: OMS-REG-PRCM-OVW-03.24
    assert_eq!(end_date_copy.term, Some(TenderTerm::ContractEndDate));
    assert_eq!(end_date_copy.contract_end_date, None);
    // covers: OMS-REG-PRCM-OVW-03.16
    assert_eq!(
        (
            copy.confirmed_datetime,
            copy.confirmed_by.clone(),
            copy.advertised_datetime,
            copy.responses_received_datetime,
            copy.evaluation_datetime,
            copy.negotiation_and_award_datetime,
            copy.finalised_datetime,
            copy.finalise_reason,
            copy.finalise_comment.clone(),
        ),
        (None, None, None, None, None, None, None, None, None)
    );

    // covers: OMS-REG-PRCM-OVW-03.8
    // covers: OMS-REG-PRCM-OVW-03.22
    let copied_lines = TenderLineRepository::new(&connection)
        .query_by_filter(TenderLineFilter::new().tender_id(EqualFilter::equal_to(copy.id.clone())))
        .unwrap();
    let original_lines = TenderLineRepository::new(&connection)
        .query_by_filter(
            TenderLineFilter::new().tender_id(EqualFilter::equal_to("finalised".to_string())),
        )
        .unwrap();
    assert_eq!(copied_lines.len(), 2);
    for (copied, original) in copied_lines.iter().zip(&original_lines) {
        assert_eq!(copied.line_number, original.line_number);
        assert_eq!(copied.item_id, original.item_id);
        assert_ne!(copied.id, original.id);
        assert_eq!(
            (
                copied.item_name.clone(),
                copied.unit_name.clone(),
                copied.product_specifications.clone()
            ),
            (None, None, None)
        );
        // The quantity, supply conditions, comment and estimate are kept; the evaluation's note
        // and ranking belong to the original.
        assert_eq!(
            (
                copied.pack_size,
                copied.number_of_packs,
                copied.total_quantity,
                copied.supply_conditions.as_deref(),
                copied.internal_comment.as_deref(),
                copied.estimated_price_per_unit,
            ),
            (
                Some(20.0),
                Some(10),
                Some(200.0),
                Some("Cold chain"),
                Some("Short last year"),
                Some(0.15),
            )
        );
        assert_eq!(
            (copied.evaluation_note.clone(), copied.is_ranked_by_hand),
            (None, false)
        );
    }

    // covers: OMS-REG-PRCM-OVW-03.9
    assert!(
        TenderSupplierRowRepository::new(&connection)
            .find_many_by_tender_id(&copy.id)
            .unwrap()
            .is_empty()
    );
    // covers: OMS-REG-PRCM-OVW-03.15
    // Quotes and contracts belong to invited suppliers, so a copy with none has none.
    assert!(
        TenderExchangeRateRowRepository::new(&connection)
            .find_many_by_tender_id(&copy.id)
            .unwrap()
            .is_empty()
    );
    // covers: OMS-REG-PRCM-OVW-03.13
    let copy_documents = TenderDocumentRepository::new(&connection)
        .query_by_filter(
            TenderDocumentFilter::new().tender_id(EqualFilter::equal_to(copy.id.clone())),
        )
        .unwrap();
    assert!(copy_documents.is_empty());

    // covers: OMS-REG-PRCM-OVW-03.20
    let created = tender_logs(&connection, &copy.id, ActivityLogType::TenderCreated);
    assert_eq!(created.len(), 1);
    assert_eq!(created[0].changed_from.as_deref(), Some("41"));
    assert_eq!(created[0].user_id, Some(mock_user_account_b().id));

    // covers: OMS-REG-PRCM-OVW-03.21
    assert_eq!(
        repo.find_one_by_id_any_store("finalised").unwrap(),
        Some(finalised)
    );
    assert_eq!(original_lines.len(), 2);
    assert_eq!(
        original_lines[0].item_name.as_deref(),
        Some("Name at confirmation")
    );
    assert_eq!(
        TenderDocumentVersionRowRepository::new(&connection)
            .find_many_by_document_ids(&["finalised_internal_document".to_string()])
            .unwrap()
            .len(),
        2
    );
}

#[actix_rt::test]
async fn duplicate_tenders_errors() {
    let (_, connection, connection_manager, _) =
        setup_all("duplicate_tenders_errors", MockDataInserts::all()).await;
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let service = service_provider.tender_service;
    TenderRowRepository::new(&connection)
        .upsert_one(&tender_row("tender", 1, TenderStatus::Planning))
        .unwrap();

    test_util_set_is_central_server(false);
    let results = service.duplicate_tenders(&context, &mock_store_a().id, vec!["tender".into()]);
    assert_eq!(
        results[0].result,
        Err(DuplicateTenderError::NotACentralServerStore)
    );

    test_util_set_is_central_server(true);
    let results = service.duplicate_tenders(
        &context,
        &mock_store_a().id,
        vec!["missing".into(), "tender".into()],
    );
    assert_eq!(
        results[0].result,
        Err(DuplicateTenderError::TenderDoesNotExist)
    );
    assert!(results[1].result.is_ok());
}
