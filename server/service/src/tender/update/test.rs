use chrono::{NaiveDate, NaiveDateTime};
use repository::{
    ActivityLogType, Incoterm, TenderMethod, TenderRow, TenderRowRepository, TenderSourcingType,
    TenderStatus, TenderSupplierAddedBy, TenderSupplierRow, TenderSupplierRowRepository,
    TenderTerm, TenderWorkflow,
    mock::{MockDataInserts, mock_name_a, mock_name_b, mock_store_a, mock_user_account_a},
    test_db::setup_all,
};
use serde_json::{Value, json};
use strum::IntoEnumIterator;

use crate::{
    NullableUpdate,
    service_provider::{ServiceContext, ServiceProvider},
    tender::{
        TenderDetailField, TenderServiceTrait, UpdateTenderError, UpdateTenderInput,
        test_util::{
            CATEGORY_EQUIPMENT, CATEGORY_KEY, CATEGORY_MEDICINES, CATEGORY_REMOVED, log_confirmed,
            seed_tender_category, tender_logs, tender_row,
        },
    },
};

fn set<T>(value: T) -> Option<NullableUpdate<T>> {
    Some(NullableUpdate { value: Some(value) })
}

fn clear<T>() -> Option<NullableUpdate<T>> {
    Some(NullableUpdate { value: None })
}

fn datetime(day: u32, hour: u32) -> NaiveDateTime {
    NaiveDate::from_ymd_opt(2026, 8, day)
        .unwrap()
        .and_hms_opt(hour, 30, 0)
        .unwrap()
}

fn category(option_id: &str) -> Option<serde_json::Map<String, Value>> {
    let mut patch = serde_json::Map::new();
    patch.insert(CATEGORY_KEY.to_string(), json!(option_id));
    Some(patch)
}

fn update(id: &str) -> UpdateTenderInput {
    UpdateTenderInput {
        id: id.to_string(),
        ..Default::default()
    }
}

struct Setup {
    context: ServiceContext,
    service: Box<dyn TenderServiceTrait>,
    repo_connection: repository::StorageConnection,
}

async fn setup(name: &str) -> Setup {
    let (_, connection, connection_manager, _) = setup_all(name, MockDataInserts::all()).await;
    seed_tender_category(&connection);
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    Setup {
        context,
        service: service_provider.tender_service,
        repo_connection: connection,
    }
}

fn seed(connection: &repository::StorageConnection, tender: TenderRow) -> TenderRow {
    TenderRowRepository::new(connection)
        .upsert_one(&tender)
        .unwrap();
    tender
}

#[actix_rt::test]
async fn update_tender_details_while_planning() {
    let Setup {
        context,
        service,
        repo_connection: connection,
    } = setup("update_tender_details_while_planning").await;
    let store_id = mock_store_a().id;
    let tender = seed(
        &connection,
        TenderRow {
            description: Some("Draft".to_string()),
            method: Some(TenderMethod::Rft),
            ..tender_row("tender", 7, TenderStatus::Planning)
        },
    );

    // covers: OMS-REG-PRCM-PLN-02.1
    // Saved with the incoterm, dates and term still empty.
    let saved = service
        .update_tender(
            &context,
            &store_id,
            UpdateTenderInput {
                reference: set("PO/2026/14".to_string()),
                description: set("Antimalarials 2026".to_string()),
                ..update("tender")
            },
        )
        .unwrap();
    // covers: OMS-REG-PRCM-PLN-01.3
    assert_eq!(saved.reference.as_deref(), Some("PO/2026/14"));
    assert_eq!(saved.description.as_deref(), Some("Antimalarials 2026"));
    assert_eq!(saved.incoterm, None);
    assert_eq!(saved.term, None);

    // covers: OMS-REG-PRCM-03.3
    // covers: OMS-REG-PRCM-PLN-01.6
    // covers: OMS-REG-PRCM-PLN-01.8
    // covers: OMS-REG-PRCM-PLN-01.17
    let saved = service
        .update_tender(
            &context,
            &store_id,
            UpdateTenderInput {
                incoterm: set(Incoterm::Fob),
                workflow: Some(TenderWorkflow::Governance),
                custom_fields: category(CATEGORY_MEDICINES),
                planned_advertisement_datetime: set(datetime(3, 9)),
                response_deadline_datetime: set(datetime(24, 17)),
                term: set(TenderTerm::ContractPeriod),
                contract_period_years: clear(),
                contract_period_months: set(18),
                contract_period_days: clear(),
                notes: set("Budget line 4.2".to_string()),
                ..update("tender")
            },
        )
        .unwrap();
    assert_eq!(saved.incoterm, Some(Incoterm::Fob));
    assert_eq!(saved.workflow, TenderWorkflow::Governance);
    assert_eq!(
        saved.custom_fields,
        Some(json!({ CATEGORY_KEY: CATEGORY_MEDICINES }))
    );
    assert_eq!(saved.planned_advertisement_datetime, Some(datetime(3, 9)));
    assert_eq!(saved.response_deadline_datetime, Some(datetime(24, 17)));
    assert_eq!(saved.term, Some(TenderTerm::ContractPeriod));
    assert_eq!(
        (
            saved.contract_period_years,
            saved.contract_period_months,
            saved.contract_period_days
        ),
        (None, Some(18), None)
    );
    assert_eq!(saved.notes.as_deref(), Some("Budget line 4.2"));
    // covers: OMS-REG-PRCM-01.4
    assert_eq!(saved.tender_number, tender.tender_number);

    // covers: OMS-REG-PRCM-PLN-01.23
    let logs = tender_logs(&connection, "tender", ActivityLogType::TenderDetailsChanged);
    assert_eq!(logs.len(), 2);
    let from: Value = serde_json::from_str(logs[0].changed_from.as_deref().unwrap()).unwrap();
    let to: Value = serde_json::from_str(logs[0].changed_to.as_deref().unwrap()).unwrap();
    assert_eq!(from, json!({ "reference": null, "description": "Draft" }));
    assert_eq!(
        to,
        json!({ "reference": "PO/2026/14", "description": "Antimalarials 2026" })
    );
    let to: Value = serde_json::from_str(logs[1].changed_to.as_deref().unwrap()).unwrap();
    assert_eq!(to["incoterm"], json!("FOB"));
    assert_eq!(to["workflow"], json!("GOVERNANCE"));
    assert_eq!(to["term"], json!("CONTRACT_PERIOD"));
    assert_eq!(
        to["custom-fields"],
        json!({ CATEGORY_KEY: CATEGORY_MEDICINES })
    );
    assert!(to.get("description").is_none());

    // A value equal to the current one is not a change, and adds no entry.
    service
        .update_tender(
            &context,
            &store_id,
            UpdateTenderInput {
                incoterm: set(Incoterm::Fob),
                ..update("tender")
            },
        )
        .unwrap();
    assert_eq!(
        tender_logs(&connection, "tender", ActivityLogType::TenderDetailsChanged).len(),
        2
    );
}

#[actix_rt::test]
async fn update_tender_term_rules() {
    let Setup {
        context,
        service,
        repo_connection: connection,
    } = setup("update_tender_term_rules").await;
    let store_id = mock_store_a().id;
    seed(
        &connection,
        TenderRow {
            term: Some(TenderTerm::ContractPeriod),
            contract_period_years: Some(2),
            ..tender_row("tender", 1, TenderStatus::Planning)
        },
    );
    let run = |input: UpdateTenderInput| service.update_tender(&context, &store_id, input);

    // covers: OMS-REG-PRCM-PLN-01.9
    // covers: OMS-REG-PRCM-PLN-01.11
    let end_date = NaiveDate::from_ymd_opt(2028, 6, 30).unwrap();
    let saved = run(UpdateTenderInput {
        term: set(TenderTerm::ContractEndDate),
        contract_end_date: set(end_date),
        ..update("tender")
    })
    .unwrap();
    assert_eq!(saved.term, Some(TenderTerm::ContractEndDate));
    assert_eq!(saved.contract_end_date, Some(end_date));
    assert_eq!(saved.contract_period_years, None);

    // covers: OMS-REG-PRCM-PLN-01.10
    let saved = run(UpdateTenderInput {
        term: set(TenderTerm::OneOff),
        ..update("tender")
    })
    .unwrap();
    assert_eq!(saved.term, Some(TenderTerm::OneOff));
    assert_eq!(saved.contract_end_date, None);

    // A period or end date given for another term is rejected rather than dropped.
    assert_eq!(
        run(UpdateTenderInput {
            contract_period_months: set(3),
            ..update("tender")
        }),
        Err(UpdateTenderError::ContractPeriodNeedsContractPeriodTerm)
    );
    assert_eq!(
        run(UpdateTenderInput {
            contract_end_date: set(end_date),
            ..update("tender")
        }),
        Err(UpdateTenderError::ContractEndDateNeedsContractEndDateTerm)
    );

    // covers: OMS-REG-PRCM-PLN-01.12
    // The period is a whole number of months, 1 or more, given in months only.
    let months = |months| UpdateTenderInput {
        term: set(TenderTerm::ContractPeriod),
        contract_period_months: set(months),
        ..update("tender")
    };
    assert_eq!(
        run(months(0)),
        Err(UpdateTenderError::InvalidContractPeriod)
    );
    assert_eq!(
        run(months(-1)),
        Err(UpdateTenderError::InvalidContractPeriod)
    );
    assert_eq!(
        run(UpdateTenderInput {
            contract_period_years: set(1),
            ..months(6)
        }),
        Err(UpdateTenderError::InvalidContractPeriod)
    );
    assert_eq!(
        run(UpdateTenderInput {
            term: set(TenderTerm::ContractPeriod),
            contract_period_days: set(45),
            ..update("tender")
        }),
        Err(UpdateTenderError::InvalidContractPeriod)
    );
    let saved = run(months(30)).unwrap();
    assert_eq!(saved.contract_period_months, Some(30));
    // A period with no length can be saved; it holds up only confirming.
    let saved = run(UpdateTenderInput {
        contract_period_years: clear(),
        contract_period_months: clear(),
        contract_period_days: clear(),
        ..update("tender")
    })
    .unwrap();
    assert_eq!(saved.term, Some(TenderTerm::ContractPeriod));
    assert_eq!(saved.contract_period_days, None);
}

#[actix_rt::test]
async fn update_tender_months_alone_hold_the_period() {
    let Setup {
        context,
        service,
        repo_connection: connection,
    } = setup("update_tender_months_alone_hold_the_period").await;
    let store_id = mock_store_a().id;
    let with_years_and_days = |id: &str, number| TenderRow {
        term: Some(TenderTerm::ContractPeriod),
        contract_period_years: Some(1),
        contract_period_days: Some(10),
        ..tender_row(id, number, TenderStatus::Planning)
    };
    seed(&connection, with_years_and_days("given", 1));
    seed(&connection, with_years_and_days("cleared", 2));
    let period = |tender: &TenderRow| {
        (
            tender.contract_period_years,
            tender.contract_period_months,
            tender.contract_period_days,
        )
    };

    // covers: OMS-REG-PRCM-PLN-01.12
    // Months given alone replace the whole period, so it can't become 1 year and 36 months.
    let saved = service
        .update_tender(
            &context,
            &store_id,
            UpdateTenderInput {
                contract_period_months: set(36),
                ..update("given")
            },
        )
        .unwrap();
    assert_eq!(period(&saved), (None, Some(36), None));

    // Clearing the months alone clears the whole period.
    let saved = service
        .update_tender(
            &context,
            &store_id,
            UpdateTenderInput {
                contract_period_months: clear(),
                ..update("cleared")
            },
        )
        .unwrap();
    assert_eq!(period(&saved), (None, None, None));
    assert_eq!(saved.term, Some(TenderTerm::ContractPeriod));
}

#[actix_rt::test]
async fn update_tender_method_and_the_term() {
    let Setup {
        context,
        service,
        repo_connection: connection,
    } = setup("update_tender_method_and_the_term").await;
    let store_id = mock_store_a().id;
    seed(
        &connection,
        TenderRow {
            method: Some(TenderMethod::Rft),
            ..tender_row("no_term", 1, TenderStatus::Planning)
        },
    );
    seed(
        &connection,
        TenderRow {
            method: Some(TenderMethod::Rft),
            term: Some(TenderTerm::ContractEndDate),
            ..tender_row("with_term", 2, TenderStatus::Planning)
        },
    );
    seed(
        &connection,
        TenderRow {
            method: Some(TenderMethod::Rft),
            term: Some(TenderTerm::ContractPeriod),
            contract_period_months: Some(6),
            ..tender_row("direct_with_term", 3, TenderStatus::Planning)
        },
    );
    seed(
        &connection,
        TenderRow {
            method: Some(TenderMethod::Rft),
            ..tender_row("direct_no_term", 4, TenderStatus::Planning)
        },
    );
    seed(
        &connection,
        TenderRow {
            method: Some(TenderMethod::Rft),
            term: Some(TenderTerm::NoTerm),
            ..tender_row("rfq_no_term_chosen", 5, TenderStatus::Planning)
        },
    );
    seed(
        &connection,
        TenderRow {
            method: Some(TenderMethod::Rft),
            term: Some(TenderTerm::NoTerm),
            ..tender_row("direct_no_term_chosen", 6, TenderStatus::Planning)
        },
    );
    seed(
        &connection,
        TenderRow {
            method: Some(TenderMethod::Rfq),
            ..tender_row("rft_no_term", 7, TenderStatus::Planning)
        },
    );
    seed(
        &connection,
        TenderRow {
            method: Some(TenderMethod::Rft),
            ..tender_row("direct_nothing_chosen", 8, TenderStatus::Planning)
        },
    );

    // covers: OMS-REG-PRCM-PLN-01.33
    let saved = service
        .update_tender(
            &context,
            &store_id,
            UpdateTenderInput {
                method: set(TenderMethod::Rfq),
                ..update("no_term")
            },
        )
        .unwrap();
    assert_eq!(saved.term, Some(TenderTerm::OneOff));
    let saved = service
        .update_tender(
            &context,
            &store_id,
            UpdateTenderInput {
                sourcing_type: Some(TenderSourcingType::DirectContracting),
                ..update("direct_nothing_chosen")
            },
        )
        .unwrap();
    assert_eq!(saved.term, Some(TenderTerm::OneOff));
    // Choosing RFT leaves a tender with no term chosen as it is.
    let saved = service
        .update_tender(
            &context,
            &store_id,
            UpdateTenderInput {
                method: set(TenderMethod::Rft),
                ..update("rft_no_term")
            },
        )
        .unwrap();
    assert_eq!(saved.term, None);
    // A term given with the change is the one kept.
    let saved = service
        .update_tender(
            &context,
            &store_id,
            UpdateTenderInput {
                sourcing_type: Some(TenderSourcingType::DirectContracting),
                term: set(TenderTerm::ContractEndDate),
                ..update("direct_no_term")
            },
        )
        .unwrap();
    assert_eq!(saved.term, Some(TenderTerm::ContractEndDate));

    // covers: OMS-REG-PRCM-PLN-01.34
    let saved = service
        .update_tender(
            &context,
            &store_id,
            UpdateTenderInput {
                method: set(TenderMethod::Rfq),
                ..update("rfq_no_term_chosen")
            },
        )
        .unwrap();
    assert_eq!(saved.term, Some(TenderTerm::NoTerm));
    let saved = service
        .update_tender(
            &context,
            &store_id,
            UpdateTenderInput {
                sourcing_type: Some(TenderSourcingType::DirectContracting),
                ..update("direct_no_term_chosen")
            },
        )
        .unwrap();
    assert_eq!(saved.term, Some(TenderTerm::NoTerm));

    // covers: OMS-REG-PRCM-PLN-01.25
    let saved = service
        .update_tender(
            &context,
            &store_id,
            UpdateTenderInput {
                method: set(TenderMethod::Rfq),
                ..update("with_term")
            },
        )
        .unwrap();
    assert_eq!(saved.term, Some(TenderTerm::ContractEndDate));
    let saved = service
        .update_tender(
            &context,
            &store_id,
            UpdateTenderInput {
                sourcing_type: Some(TenderSourcingType::DirectContracting),
                ..update("direct_with_term")
            },
        )
        .unwrap();
    assert_eq!(saved.term, Some(TenderTerm::ContractPeriod));
    assert_eq!(saved.contract_period_months, Some(6));

    // covers: OMS-REG-PRCM-PLN-01.35
    let saved = service
        .update_tender(
            &context,
            &store_id,
            UpdateTenderInput {
                term: set(TenderTerm::NoTerm),
                ..update("direct_with_term")
            },
        )
        .unwrap();
    assert_eq!(saved.term, Some(TenderTerm::NoTerm));
    assert_eq!(saved.contract_period_months, None);
}

#[actix_rt::test]
async fn update_tender_sourcing_type_while_planning() {
    let Setup {
        context,
        service,
        repo_connection: connection,
    } = setup("update_tender_sourcing_type_while_planning").await;
    let store_id = mock_store_a().id;
    let tender = seed(
        &connection,
        TenderRow {
            description: Some("Gloves".to_string()),
            reference: Some("R-1".to_string()),
            method: Some(TenderMethod::Rft),
            incoterm: Some(Incoterm::Dap),
            term: Some(TenderTerm::ContractEndDate),
            contract_end_date: NaiveDate::from_ymd_opt(2027, 1, 31),
            notes: Some("Note".to_string()),
            ..tender_row("tender", 1, TenderStatus::Planning)
        },
    );

    // covers: OMS-REG-PRCM-04.8
    // covers: OMS-REG-PRCM-PLN-01.16
    // covers: OMS-REG-PRCM-PLN-01.21
    let direct = service
        .update_tender(
            &context,
            &store_id,
            UpdateTenderInput {
                sourcing_type: Some(TenderSourcingType::DirectContracting),
                ..update("tender")
            },
        )
        .unwrap();
    assert_eq!(direct.sourcing_type, TenderSourcingType::DirectContracting);
    assert_eq!(direct.method, None);
    assert_eq!(
        TenderRow {
            sourcing_type: tender.sourcing_type,
            method: tender.method,
            ..direct.clone()
        },
        tender
    );

    // A direct-contracting tender has no method.
    assert_eq!(
        service.update_tender(
            &context,
            &store_id,
            UpdateTenderInput {
                method: set(TenderMethod::Rfq),
                ..update("tender")
            },
        ),
        Err(UpdateTenderError::MethodNotAllowedForDirectContracting)
    );

    // covers: OMS-REG-PRCM-PLN-01.22
    let competitive = service
        .update_tender(
            &context,
            &store_id,
            UpdateTenderInput {
                sourcing_type: Some(TenderSourcingType::Competitive),
                ..update("tender")
            },
        )
        .unwrap();
    assert_eq!(competitive.sourcing_type, TenderSourcingType::Competitive);
    assert_eq!(competitive.method, None);

    // covers: OMS-REG-PRCM-SRC-01.15
    // A tender whose route isn't chosen yet is sent by the user once it is direct contracting.
    seed(
        &connection,
        TenderRow {
            advertising_route: None,
            ..tender_row("unrouted", 2, TenderStatus::Planning)
        },
    );
    let direct = service
        .update_tender(
            &context,
            &store_id,
            UpdateTenderInput {
                sourcing_type: Some(TenderSourcingType::DirectContracting),
                ..update("unrouted")
            },
        )
        .unwrap();
    assert_eq!(
        direct.advertising_route,
        Some(repository::TenderAdvertisingRoute::Other)
    );

    // covers: OMS-REG-PRCM-04.9
    let suppliers = TenderSupplierRowRepository::new(&connection);
    for (id, name_id) in [
        ("supplier_a", mock_name_a().id),
        ("supplier_b", mock_name_b().id),
    ] {
        suppliers
            .upsert_one(&TenderSupplierRow {
                id: id.to_string(),
                tender_id: "tender".to_string(),
                added_by: TenderSupplierAddedBy::User,
                date_sent: None,
                supplier_name_id: name_id,
                ..Default::default()
            })
            .unwrap();
    }
    assert_eq!(
        service.update_tender(
            &context,
            &store_id,
            UpdateTenderInput {
                sourcing_type: Some(TenderSourcingType::DirectContracting),
                ..update("tender")
            },
        ),
        Err(UpdateTenderError::TooManySuppliersForDirectContracting)
    );
    suppliers.delete("supplier_b").unwrap();
    service
        .update_tender(
            &context,
            &store_id,
            UpdateTenderInput {
                sourcing_type: Some(TenderSourcingType::DirectContracting),
                ..update("tender")
            },
        )
        .unwrap();
}

#[actix_rt::test]
async fn update_tender_category() {
    let Setup {
        context,
        service,
        repo_connection: connection,
    } = setup("update_tender_category").await;
    let store_id = mock_store_a().id;
    seed(&connection, tender_row("tender", 1, TenderStatus::Planning));
    let run = |custom_fields| {
        service.update_tender(
            &context,
            &store_id,
            UpdateTenderInput {
                custom_fields,
                ..update("tender")
            },
        )
    };

    // covers: OMS-REG-PRCM-PLN-01.7
    let saved = run(category(CATEGORY_EQUIPMENT)).unwrap();
    assert_eq!(
        saved.custom_fields,
        Some(json!({ CATEGORY_KEY: CATEGORY_EQUIPMENT }))
    );
    // None: clearing the category.
    let mut clear_category = serde_json::Map::new();
    clear_category.insert(CATEGORY_KEY.to_string(), Value::Null);
    assert_eq!(run(Some(clear_category)).unwrap().custom_fields, None);

    // covers: OMS-REG-PRCM-PLN-01.15
    assert_eq!(
        run(category("not_a_category")),
        Err(UpdateTenderError::UnknownCustomFieldOption {
            key: CATEGORY_KEY.to_string(),
            value: "not_a_category".to_string(),
        })
    );
    assert_eq!(
        run(category(CATEGORY_REMOVED)),
        Err(UpdateTenderError::UnknownCustomFieldOption {
            key: CATEGORY_KEY.to_string(),
            value: CATEGORY_REMOVED.to_string(),
        })
    );
    let mut unknown_key = serde_json::Map::new();
    unknown_key.insert("purchase_order_category".to_string(), json!("x"));
    assert_eq!(
        run(Some(unknown_key)),
        Err(UpdateTenderError::UnknownCustomFieldKey(
            "purchase_order_category".to_string()
        ))
    );
    let mut wrong_type = serde_json::Map::new();
    wrong_type.insert(CATEGORY_KEY.to_string(), json!(3));
    assert!(matches!(
        run(Some(wrong_type)),
        Err(UpdateTenderError::InvalidCustomFieldValue { .. })
    ));
}

/// The incoterm, method and workflow are fixed lists: each input is an enum, so a value outside
/// its list can't be given.
#[test]
fn incoterm_and_method_lists() {
    // covers: OMS-REG-PRCM-PLN-01.4
    assert_eq!(
        Incoterm::iter()
            .map(|incoterm| incoterm.as_ref().to_string())
            .collect::<Vec<_>>(),
        [
            "EXW", "FCA", "CPT", "CIP", "DAP", "DPU", "DDP", "FAS", "FOB", "CFR", "CIF"
        ]
    );
    // covers: OMS-REG-PRCM-PLN-01.5
    assert_eq!(
        TenderMethod::iter()
            .map(|method| method.as_ref().to_string())
            .collect::<Vec<_>>(),
        ["RFQ", "RFT"]
    );
}

#[actix_rt::test]
async fn update_tender_locked_after_confirmation() {
    let Setup {
        context,
        service,
        repo_connection: connection,
    } = setup("update_tender_locked_after_confirmation").await;
    let store_id = mock_store_a().id;

    let locked_changes: Vec<(TenderDetailField, UpdateTenderInput)> = vec![
        (
            TenderDetailField::SourcingType,
            UpdateTenderInput {
                sourcing_type: Some(TenderSourcingType::DirectContracting),
                ..Default::default()
            },
        ),
        (
            TenderDetailField::Reference,
            UpdateTenderInput {
                reference: set("New".to_string()),
                ..Default::default()
            },
        ),
        (
            TenderDetailField::Description,
            UpdateTenderInput {
                description: set("New".to_string()),
                ..Default::default()
            },
        ),
        (
            TenderDetailField::Method,
            UpdateTenderInput {
                method: set(TenderMethod::Rfq),
                ..Default::default()
            },
        ),
        (
            TenderDetailField::Incoterm,
            UpdateTenderInput {
                incoterm: set(Incoterm::Cif),
                ..Default::default()
            },
        ),
        (
            TenderDetailField::Workflow,
            UpdateTenderInput {
                workflow: Some(TenderWorkflow::Governance),
                ..Default::default()
            },
        ),
        (
            TenderDetailField::CustomFields,
            UpdateTenderInput {
                custom_fields: category(CATEGORY_EQUIPMENT),
                ..Default::default()
            },
        ),
        (
            TenderDetailField::PlannedAdvertisementDatetime,
            UpdateTenderInput {
                planned_advertisement_datetime: set(datetime(4, 9)),
                ..Default::default()
            },
        ),
        (
            TenderDetailField::ResponseDeadlineDatetime,
            UpdateTenderInput {
                response_deadline_datetime: clear(),
                ..Default::default()
            },
        ),
        (
            TenderDetailField::Term,
            UpdateTenderInput {
                term: set(TenderTerm::OneOff),
                ..Default::default()
            },
        ),
        (
            TenderDetailField::ContractEndDate,
            UpdateTenderInput {
                term: set(TenderTerm::ContractEndDate),
                contract_end_date: set(NaiveDate::from_ymd_opt(2030, 1, 1).unwrap()),
                ..Default::default()
            },
        ),
    ];
    let confirmed_plan = |id: &str, number, status| TenderRow {
        description: Some("Plan".to_string()),
        method: Some(TenderMethod::Rft),
        incoterm: Some(Incoterm::Fob),
        custom_fields: Some(json!({ CATEGORY_KEY: CATEGORY_MEDICINES })),
        planned_advertisement_datetime: Some(datetime(3, 9)),
        response_deadline_datetime: Some(datetime(24, 17)),
        term: Some(TenderTerm::ContractEndDate),
        contract_end_date: NaiveDate::from_ymd_opt(2028, 1, 1),
        ..tender_row(id, number, status)
    };

    let later_statuses = [
        TenderStatus::Confirmed,
        TenderStatus::Advertised,
        TenderStatus::ResponsesReceived,
        TenderStatus::Evaluation,
        TenderStatus::NegotiationAndAward,
    ];
    for (number, status) in later_statuses.into_iter().enumerate() {
        let id = format!("tender_{number}");
        let tender = seed(&connection, confirmed_plan(&id, number as i64, status));

        // covers: OMS-REG-PRCM-03.1
        // covers: OMS-REG-PRCM-04.2
        // covers: OMS-REG-PRCM-PLN-02.10
        // covers: OMS-REG-PRCM-PLN-02.11
        for (field, input) in &locked_changes {
            assert_eq!(
                service.update_tender(
                    &context,
                    &store_id,
                    UpdateTenderInput {
                        id: id.clone(),
                        ..input.clone()
                    }
                ),
                Err(UpdateTenderError::FieldReadOnly(*field)),
                "{field:?} at {status:?}"
            );
        }
        // A value equal to the current one is not a change.
        service
            .update_tender(
                &context,
                &store_id,
                UpdateTenderInput {
                    incoterm: set(Incoterm::Fob),
                    ..update(&id)
                },
            )
            .unwrap();

        // covers: OMS-REG-PRCM-PLN-02.12
        let saved = service
            .update_tender(
                &context,
                &store_id,
                UpdateTenderInput {
                    notes: set(format!("Still open at {status:?}")),
                    ..update(&id)
                },
            )
            .unwrap();
        assert_eq!(saved.notes, Some(format!("Still open at {status:?}")));
        // covers: OMS-REG-PRCM-01.4
        assert_eq!(saved.tender_number, tender.tender_number);
        assert_eq!(saved.status, status);
    }

    // covers: OMS-REG-PRCM-08.5
    // covers: OMS-REG-PRCM-PLN-02.14
    seed(
        &connection,
        confirmed_plan("finalised", 50, TenderStatus::Finalised),
    );
    assert_eq!(
        service.update_tender(
            &context,
            &store_id,
            UpdateTenderInput {
                notes: set("Too late".to_string()),
                ..update("finalised")
            },
        ),
        Err(UpdateTenderError::TenderIsFinalised)
    );
    assert_eq!(
        service.update_tender(
            &context,
            &store_id,
            UpdateTenderInput {
                description: set("Too late".to_string()),
                ..update("finalised")
            },
        ),
        Err(UpdateTenderError::TenderIsFinalised)
    );

    // covers: OMS-REG-PRCM-PLN-02.15
    // A tender returned to Planning: in Planning, with an earlier confirmation in its log.
    seed(
        &connection,
        TenderRow {
            confirmed_datetime: None,
            confirmed_by: None,
            ..confirmed_plan("returned", 51, TenderStatus::Planning)
        },
    );
    log_confirmed(&connection, "returned");
    for (field, input) in locked_changes {
        if field == TenderDetailField::SourcingType {
            continue;
        }
        service
            .update_tender(
                &context,
                &store_id,
                UpdateTenderInput {
                    id: "returned".to_string(),
                    ..input
                },
            )
            .unwrap_or_else(|error| panic!("{field:?}: {error:?}"));
    }
    service
        .update_tender(
            &context,
            &store_id,
            UpdateTenderInput {
                sourcing_type: Some(TenderSourcingType::DirectContracting),
                method: clear(),
                ..update("returned")
            },
        )
        .unwrap();
}

#[actix_rt::test]
async fn update_tender_lookup_errors() {
    let Setup {
        context,
        service,
        repo_connection: connection,
    } = setup("update_tender_lookup_errors").await;
    seed(
        &connection,
        TenderRow {
            store_id: repository::mock::mock_store_b().id,
            ..tender_row("other_store", 1, TenderStatus::Planning)
        },
    );
    assert_eq!(
        service.update_tender(&context, &mock_store_a().id, update("missing")),
        Err(UpdateTenderError::TenderDoesNotExist)
    );
    assert_eq!(
        service.update_tender(&context, &mock_store_a().id, update("other_store")),
        Err(UpdateTenderError::TenderDoesNotExist)
    );
}
