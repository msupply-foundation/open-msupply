use std::{
    collections::BTreeSet,
    sync::{Arc, RwLock},
};

use repository::{
    ContextType, PermissionType, UserAccountRow, UserPermissionRow,
    mock::{MockData, MockDataInserts},
    test_db::setup_all_with_data,
};
use serde_json::json;

use super::{
    ESTIMATED_COSTS, Fixture, ITEMS_SCHEDULE, TENDER_REPORTS, TENDER_STATUSES, arguments, codes,
};
use crate::{
    auth::{Resource, ResourceAccessRequest},
    auth_data::AuthData,
    report::report_service::PrintFormat,
    service_provider::ServiceProvider,
    session_store::SessionStore,
};

fn schedule_data(status: &str) -> serde_json::Value {
    json!({
        "tender": { "id": "tender_a", "number": 7, "description": "Vaccines", "incoterm": "CIP", "status": status },
        "tenderLines": { "nodes": [
            { "lineNumber": 1, "itemCode": "VAC1", "itemName": "Measles vaccine", "unitName": "vial",
              "productSpecifications": null, "packSize": 10.0, "numberOfPacks": 5, "totalQuantity": 50.0,
              "supplyConditions": null }
        ] }
    })
}

fn estimated_costs_data() -> serde_json::Value {
    json!({
        "tender": { "id": "tender_a", "number": 7, "description": "Vaccines" },
        "tenderEstimatedCosts": {
            "lines": [
                { "lineNumber": 1, "item": { "code": "VAC1", "name": "Measles vaccine" },
                  "packSize": 10.0, "numberOfPacks": 5, "totalQuantity": 50.0,
                  "pricePerUnit": 2.0, "predictedPricePerPack": 20.0, "predictedCost": 100.0,
                  "lastPurchase": null }
            ],
            "linesWithoutPrice": 0, "months": 12, "totalCost": 100.0
        },
        "currencies": { "nodes": [{ "code": "USD" }] }
    })
}

#[actix_rt::test]
async fn tender_report_list_holds_the_tender_reports() {
    // covers: OMS-REG-PRCM-09.1, OMS-REG-PRCM-EVL-10.1
    let fixture = Fixture::new("tender_report_list_holds_the_tender_reports").await;

    let reports = fixture.reports_for(ContextType::Tender);

    assert_eq!(
        codes(&reports),
        BTreeSet::from(TENDER_REPORTS.map(String::from))
    );
    let names: BTreeSet<_> = reports.iter().map(|r| r.report_row.name.as_str()).collect();
    assert_eq!(
        names,
        BTreeSet::from([
            "Tender Items Schedule",
            "Estimated Costs",
            "Tender Lines with Supplier Quote",
            "Market Competition",
            "Competition Trends",
            "All Suppliers' Responses",
            "Supplier Quotes for Each Item",
            "Supplier Quotes with Adjusted Price",
            "Evaluation Report",
        ])
    );
}

#[actix_rt::test]
async fn tender_report_list_holds_no_other_reports() {
    // covers: OMS-REG-PRCM-09.2
    let fixture = Fixture::new("tender_report_list_holds_no_other_reports").await;

    // Every report the tender's list holds is a tender report...
    let reports = fixture.reports_for(ContextType::Tender);
    assert!(!reports.is_empty());
    for report in &reports {
        assert_eq!(report.report_row.context, ContextType::Tender);
    }

    // ...and no other record's list holds one, though they hold reports of their own
    let tender_codes = BTreeSet::from(TENDER_REPORTS.map(String::from));
    for context in [
        ContextType::PurchaseOrder,
        ContextType::InboundShipment,
        ContextType::OutboundShipment,
        ContextType::Requisition,
        ContextType::Stocktake,
        ContextType::Report,
    ] {
        let others = fixture.reports_for(context.clone());
        assert!(!others.is_empty(), "{context:?} has reports");
        assert!(
            codes(&others).is_disjoint(&tender_codes),
            "{context:?} lists no tender report"
        );
    }
}

#[actix_rt::test]
async fn tender_reports_print_and_export_at_every_status() {
    // covers: OMS-REG-PRCM-09.3
    let fixture = Fixture::new("tender_reports_print_and_export_at_every_status").await;

    for status in TENDER_STATUSES {
        for format in [PrintFormat::Html, PrintFormat::Excel] {
            let path = fixture.generate(ITEMS_SCHEDULE, schedule_data(status), arguments(), format);
            assert!(std::fs::metadata(&path).unwrap().len() > 0, "{status}");
        }
    }

    // The estimated costs' query reads no status, and `tenderEstimatedCosts` answers for a
    // tender at any status, so the report's data and its output are the same at every status:
    // printing and exporting it once covers them all
    let estimated_costs_arguments = json!({ "timezone": "UTC", "basis": "LAST_PURCHASE" });
    let html = fixture.html(
        ESTIMATED_COSTS,
        estimated_costs_data(),
        estimated_costs_arguments.clone(),
    );
    assert!(html.contains("100.00"));
    let sheet = fixture.excel(
        ESTIMATED_COSTS,
        estimated_costs_data(),
        estimated_costs_arguments,
    );
    // The heading sits above the table, and the table's first row is the first line
    assert_eq!(sheet.values(["A2", "B2"]), vec!["Tender", "7"]);
    assert_eq!(sheet.value("A5"), "Line");
    assert_eq!(sheet.values(["A6", "B6"]), vec!["1", "VAC1"]);
}

#[actix_rt::test]
async fn tender_reports_print_in_the_users_language() {
    // covers: OMS-REG-PRCM-09.5
    let fixture = Fixture::new("tender_reports_print_in_the_users_language").await;

    let costs_arguments = json!({ "timezone": "UTC", "basis": "LAST_PURCHASE" });
    let sheet = fixture.excel_in(
        ESTIMATED_COSTS,
        estimated_costs_data(),
        costs_arguments,
        "fr",
    );
    assert!(sheet.value("A1").starts_with("Coûts estimés:"));
    assert_eq!(sheet.values(["A2", "A5"]), vec!["Appel d'offres", "Ligne"]);

    let sheet = fixture.excel_in(ITEMS_SCHEDULE, schedule_data("PLANNING"), arguments(), "fr");
    assert_eq!(sheet.value("A2"), "Appel d'offres");
}

/// A string missing from a language prints in English in that language's report, so every
/// string a tender report asks for (in its templates and its style sheet, which numbers the
/// pages) is in every language's catalog. A dialect such as `fr-DJ` only overrides its base
/// language, so it isn't checked.
#[actix_rt::test]
async fn every_tender_report_string_is_in_every_language() {
    // covers: OMS-REG-PRCM-09.5
    let fixture = Fixture::new("every_tender_report_string_is_in_every_language").await;
    let key = regex::Regex::new(r#"\bt\(\s*k\s*=\s*["']([a-z0-9._-]+)["']"#).unwrap();

    let mut keys = BTreeSet::new();
    for code in TENDER_REPORTS {
        let report = fixture.resolve(code);
        let sources = report
            .templates
            .values()
            .map(|template| template.template.clone())
            .chain(report.resources.values().map(|resource| match resource {
                serde_json::Value::String(text) => text.clone(),
                other => other.to_string(),
            }));
        for source in sources {
            keys.extend(key.captures_iter(&source).map(|found| found[1].to_string()));
        }
    }
    assert!(
        keys.contains("report.packs"),
        "the reports' strings are found"
    );

    let translations = &fixture.localisations.translations;
    let mut missing = Vec::new();
    for (language, namespaces) in translations {
        if language == "en" || language.contains('-') {
            continue;
        }
        let common = &namespaces["common.json"];
        missing.extend(
            keys.iter()
                .filter(|key| !common.contains_key(*key))
                .map(|key| format!("{language}: {key}")),
        );
    }
    missing.sort();
    assert!(translations.len() > 2, "the languages are loaded");
    assert_eq!(missing, Vec::<String>::new());
}

#[actix_rt::test]
async fn tender_items_schedule_asks_for_no_options() {
    // covers: OMS-REG-PRCM-ITM-09.1
    let fixture = Fixture::new("tender_items_schedule_asks_for_no_options").await;

    let schedule = fixture.report(ITEMS_SCHEDULE);

    assert_eq!(schedule.report_row.context, ContextType::Tender);
    assert!(schedule.argument_schema.is_none());
    // The estimated costs ask for their basis
    assert!(fixture.report(ESTIMATED_COSTS).argument_schema.is_some());
}

/// Printing calls three resources: the report list and print (`Report`), and the tender's data
/// the report's query reads (`QueryTender`, which `tender`, `tenderLines` and
/// `tenderEstimatedCosts` all check). A user who views tenders, with no ability to edit or
/// confirm them, passes all three.
#[actix_rt::test]
async fn a_user_who_only_views_tenders_can_print_their_reports() {
    // covers: OMS-REG-PRCM-09.4
    fn viewer() -> UserAccountRow {
        UserAccountRow {
            id: "tender_viewer".to_string(),
            username: "tender_viewer".to_string(),
            ..Default::default()
        }
    }
    fn permission(permission: PermissionType) -> UserPermissionRow {
        UserPermissionRow {
            id: format!("tender_viewer_{permission:?}"),
            user_id: viewer().id,
            store_id: Some("store_a".to_string()),
            permission,
            context_id: None,
        }
    }

    let (_, _, connection_manager, _) = setup_all_with_data(
        "a_user_who_only_views_tenders_can_print_their_reports",
        MockDataInserts::all(),
        MockData {
            user_accounts: vec![viewer()],
            user_permissions: vec![
                permission(PermissionType::StoreAccess),
                permission(PermissionType::Report),
                permission(PermissionType::TenderQuery),
            ],
            ..Default::default()
        },
    )
    .await;
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider.basic_context().unwrap();
    let auth_data = AuthData {
        session_store: Arc::new(RwLock::new(SessionStore::new())),
        cookie_suffix: "test".to_string(),
        no_ssl: true,
        debug_no_access_control: false,
    };
    let token = auth_data
        .session_store
        .write()
        .unwrap()
        .create(&viewer().id);
    let validate = |resource: Resource| {
        service_provider.validation_service.validate(
            &context,
            &auth_data,
            &Some(token.clone()),
            &None,
            &ResourceAccessRequest {
                resource,
                store_id: Some("store_a".to_string()),
                require_central_standalone: false,
            },
        )
    };

    assert!(validate(Resource::Report).is_ok());
    assert!(validate(Resource::QueryTender).is_ok());
    // A viewer only: none of this is needed to print
    assert!(validate(Resource::MutateTender).is_err());
    assert!(validate(Resource::ConfirmTender).is_err());
}
