use chrono::Utc;
use repository::{
    ActivityLogType, TenderAdvertisingRoute, TenderRow, TenderRowRepository, TenderSourcingType,
    TenderStatus, TenderSupplierAddedBy, TenderSupplierRowRepository,
    mock::{MockDataInserts, mock_store_a, mock_user_account_a},
    test_db::setup_all,
};
use serde_json::{Value, json};

use crate::{
    hsh::{HshSettings, settings::set_hsh_settings},
    service_provider::ServiceProvider,
    sync::test_util_set_is_central_server,
    tender::{
        InsertTenderInput,
        test_util::{log_confirmed, tender_logs, tender_row, tender_supplier_row},
    },
    tender_supplier::{
        UpdateTenderAdvertisingRouteError as Error, UpdateTenderAdvertisingRouteInput,
        is_central_server_connected_to_hsh,
        test_util::{SUPPLIER_A, SUPPLIER_B, seed_supplier_names},
    },
};

/// The route chosen by a procurement approver, who can take a tender off HSH
fn route(
    tender_id: &str,
    advertising_route: TenderAdvertisingRoute,
) -> UpdateTenderAdvertisingRouteInput {
    UpdateTenderAdvertisingRouteInput {
        tender_id: tender_id.to_string(),
        advertising_route,
        is_approver: true,
    }
}

/// The route chosen by a procurement officer, without the "confirm tenders" ability
fn officer_route(
    tender_id: &str,
    advertising_route: TenderAdvertisingRoute,
) -> UpdateTenderAdvertisingRouteInput {
    UpdateTenderAdvertisingRouteInput {
        is_approver: false,
        ..route(tender_id, advertising_route)
    }
}

fn hsh_tender(id: &str, number: i64, status: TenderStatus) -> TenderRow {
    TenderRow {
        advertising_route: Some(TenderAdvertisingRoute::Hsh),
        ..tender_row(id, number, status)
    }
}

#[actix_rt::test]
async fn new_tender_route_without_hsh() {
    let (_, _, connection_manager, _) =
        setup_all("new_tender_route_without_hsh", MockDataInserts::all()).await;
    test_util_set_is_central_server(true);
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();

    // covers: OMS-REG-PRCM-SRC-01.1
    // No HSH connection is saved, so the central server isn't connected to HSH.
    assert!(!is_central_server_connected_to_hsh(&context.connection).unwrap());
    let tender = service_provider
        .tender_service
        .insert_tender(
            &context,
            &mock_store_a().id,
            InsertTenderInput {
                id: "new_tender".to_string(),
                sourcing_type: TenderSourcingType::DirectContracting,
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(
        tender.advertising_route,
        Some(TenderAdvertisingRoute::Other)
    );
}

fn connect_to_hsh(connection: &repository::StorageConnection) {
    set_hsh_settings(
        connection,
        &HshSettings {
            is_enabled: true,
            url: "https://hsh.example.org".to_string(),
            username: "integration".to_string(),
            password: "secret".to_string(),
        },
    )
    .unwrap();
}

#[actix_rt::test]
async fn new_tender_route_with_hsh() {
    let (_, connection, connection_manager, _) =
        setup_all("new_tender_route_with_hsh", MockDataInserts::all()).await;
    test_util_set_is_central_server(true);
    connect_to_hsh(&connection);
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();

    // covers: OMS-REG-PRCM-SRC-01.8 — no route until one is chosen
    assert!(is_central_server_connected_to_hsh(&context.connection).unwrap());
    let tender = service_provider
        .tender_service
        .insert_tender(
            &context,
            &mock_store_a().id,
            InsertTenderInput {
                id: "new_tender".to_string(),
                sourcing_type: TenderSourcingType::DirectContracting,
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(tender.advertising_route, None);
}

#[actix_rt::test]
async fn choosing_hsh_when_connected() {
    let (_, connection, connection_manager, _) =
        setup_all("tender_choosing_hsh_when_connected", MockDataInserts::all()).await;
    test_util_set_is_central_server(true);
    connect_to_hsh(&connection);
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    TenderRowRepository::new(&connection)
        .upsert_one(&tender_row("planning_other", 1, TenderStatus::Planning))
        .unwrap();

    // covers: OMS-REG-PRCM-SRC-01.2
    let updated = service_provider
        .tender_supplier_service
        .update_tender_advertising_route(
            &context,
            &mock_store_a().id,
            route("planning_other", TenderAdvertisingRoute::Hsh),
        )
        .unwrap();
    assert_eq!(updated.advertising_route, Some(TenderAdvertisingRoute::Hsh));
}

#[actix_rt::test]
async fn advertising_route_changes() {
    let (_, connection, connection_manager, _) =
        setup_all("tender_advertising_route_changes", MockDataInserts::all()).await;
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let service = &service_provider.tender_supplier_service;
    let store_id = mock_store_a().id;
    let tenders = TenderRowRepository::new(&connection);
    tenders
        .upsert_one(&hsh_tender("planning", 1, TenderStatus::Planning))
        .unwrap();
    tenders
        .upsert_one(&tender_row("planning_other", 2, TenderStatus::Planning))
        .unwrap();
    tenders
        .upsert_one(&hsh_tender("confirmed", 3, TenderStatus::Confirmed))
        .unwrap();
    tenders
        .upsert_one(&tender_row("finalised", 4, TenderStatus::Finalised))
        .unwrap();

    // covers: OMS-REG-PRCM-SRC-01.2
    let updated = service
        .update_tender_advertising_route(
            &context,
            &store_id,
            route("planning", TenderAdvertisingRoute::Other),
        )
        .unwrap();
    assert_eq!(
        updated.advertising_route,
        Some(TenderAdvertisingRoute::Other)
    );
    assert_eq!(
        tenders
            .find_one_by_id("planning")
            .unwrap()
            .unwrap()
            .advertising_route,
        Some(TenderAdvertisingRoute::Other)
    );
    // The change is logged with the old and new route.
    let logs = tender_logs(
        &connection,
        "planning",
        ActivityLogType::TenderAdvertisingRouteChanged,
    );
    assert_eq!(logs.len(), 1);
    let value =
        |text: &Option<String>| serde_json::from_str::<Value>(text.as_ref().unwrap()).unwrap();
    assert_eq!(
        value(&logs[0].changed_from),
        json!({ "advertising-route": "HSH" })
    );
    assert_eq!(
        value(&logs[0].changed_to),
        json!({ "advertising-route": "OTHER" })
    );
    // Choosing the route the tender already has changes nothing and logs nothing.
    service
        .update_tender_advertising_route(
            &context,
            &store_id,
            route("planning", TenderAdvertisingRoute::Other),
        )
        .unwrap();
    assert_eq!(
        tender_logs(
            &connection,
            "planning",
            ActivityLogType::TenderAdvertisingRouteChanged
        )
        .len(),
        1
    );

    // covers: OMS-REG-PRCM-SRC-01.4
    assert_eq!(
        service.update_tender_advertising_route(
            &context,
            &store_id,
            route("planning_other", TenderAdvertisingRoute::Hsh),
        ),
        Err(Error::NotConnectedToHsh)
    );
    assert_eq!(
        tenders
            .find_one_by_id("planning_other")
            .unwrap()
            .unwrap()
            .advertising_route,
        Some(TenderAdvertisingRoute::Other)
    );

    // covers: OMS-REG-PRCM-SRC-01.9 — Confirmed and not yet sent
    let updated = service
        .update_tender_advertising_route(
            &context,
            &store_id,
            route("confirmed", TenderAdvertisingRoute::Other),
        )
        .unwrap();
    assert_eq!(
        updated.advertising_route,
        Some(TenderAdvertisingRoute::Other)
    );

    // covers: OMS-REG-PRCM-SRC-01.10 — once sent: Advertised, or uploaded to HSH
    tenders
        .upsert_one(&tender_row("advertised", 6, TenderStatus::Advertised))
        .unwrap();
    tenders
        .upsert_one(&TenderRow {
            hsh_uploaded_datetime: Some(Utc::now().naive_utc()),
            ..hsh_tender("uploaded", 7, TenderStatus::Confirmed)
        })
        .unwrap();
    for id in ["advertised", "uploaded", "finalised"] {
        assert_eq!(
            service.update_tender_advertising_route(
                &context,
                &store_id,
                route(id, TenderAdvertisingRoute::Hsh),
            ),
            Err(Error::RouteLocked),
            "{id}"
        );
    }
    assert_eq!(
        service.update_tender_advertising_route(
            &context,
            &store_id,
            route("uploaded", TenderAdvertisingRoute::Other),
        ),
        Err(Error::RouteLocked)
    );
    assert!(
        tender_logs(
            &connection,
            "uploaded",
            ActivityLogType::TenderAdvertisingRouteChanged
        )
        .is_empty()
    );

    assert_eq!(
        service.update_tender_advertising_route(
            &context,
            &store_id,
            route("missing", TenderAdvertisingRoute::Other),
        ),
        Err(Error::TenderDoesNotExist)
    );
    assert_eq!(
        service.update_tender_advertising_route(
            &context,
            "store_b",
            route("planning", TenderAdvertisingRoute::Other),
        ),
        Err(Error::NotThisStoreTender)
    );

    // covers: OMS-REG-PRCM-SRC-01.6
    // A confirmed tender returned to Planning (wp5's operation; seeded here as returning leaves
    // it: in Planning, with its confirmation logged) has an editable route again.
    tenders
        .upsert_one(&hsh_tender("returned", 5, TenderStatus::Planning))
        .unwrap();
    log_confirmed(&connection, "returned");
    let updated = service
        .update_tender_advertising_route(
            &context,
            &store_id,
            route("returned", TenderAdvertisingRoute::Other),
        )
        .unwrap();
    assert_eq!(
        updated.advertising_route,
        Some(TenderAdvertisingRoute::Other)
    );
}

#[actix_rt::test]
async fn only_an_approver_takes_a_tender_off_hsh() {
    let (_, connection, connection_manager, _) = setup_all(
        "tender_only_an_approver_takes_a_tender_off_hsh",
        MockDataInserts::all(),
    )
    .await;
    test_util_set_is_central_server(true);
    connect_to_hsh(&connection);
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let service = &service_provider.tender_supplier_service;
    let store_id = mock_store_a().id;
    let tenders = TenderRowRepository::new(&connection);
    tenders
        .upsert_one(&hsh_tender("on_hsh", 1, TenderStatus::Planning))
        .unwrap();
    tenders
        .upsert_one(&TenderRow {
            advertising_route: None,
            ..tender_row("no_route", 2, TenderStatus::Planning)
        })
        .unwrap();

    // covers: OMS-REG-PRCM-SRC-01.13 — an officer can choose either route, and move a tender
    // onto HSH, but not take it off
    let chosen = service
        .update_tender_advertising_route(
            &context,
            &store_id,
            officer_route("no_route", TenderAdvertisingRoute::Other),
        )
        .unwrap();
    assert_eq!(
        chosen.advertising_route,
        Some(TenderAdvertisingRoute::Other)
    );
    let onto = service
        .update_tender_advertising_route(
            &context,
            &store_id,
            officer_route("no_route", TenderAdvertisingRoute::Hsh),
        )
        .unwrap();
    assert_eq!(onto.advertising_route, Some(TenderAdvertisingRoute::Hsh));
    assert_eq!(
        service.update_tender_advertising_route(
            &context,
            &store_id,
            officer_route("on_hsh", TenderAdvertisingRoute::Other),
        ),
        Err(Error::OnlyApproverCanLeaveHsh)
    );
    let off = service
        .update_tender_advertising_route(
            &context,
            &store_id,
            route("on_hsh", TenderAdvertisingRoute::Other),
        )
        .unwrap();
    assert_eq!(off.advertising_route, Some(TenderAdvertisingRoute::Other));
}

#[actix_rt::test]
async fn choosing_hsh_removes_suppliers_invited_by_hand() {
    let (_, connection, connection_manager, _) = setup_all(
        "tender_choosing_hsh_removes_suppliers",
        MockDataInserts::all(),
    )
    .await;
    test_util_set_is_central_server(true);
    connect_to_hsh(&connection);
    seed_supplier_names(&connection);
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    TenderRowRepository::new(&connection)
        .upsert_one(&tender_row("by_hand", 1, TenderStatus::Confirmed))
        .unwrap();
    let suppliers = TenderSupplierRowRepository::new(&connection);
    for (id, name) in [("invited_a", SUPPLIER_A), ("invited_b", SUPPLIER_B)] {
        suppliers
            .upsert_one(&tender_supplier_row(
                id,
                "by_hand",
                name,
                TenderSupplierAddedBy::User,
                None,
            ))
            .unwrap();
    }

    // covers: OMS-REG-PRCM-SRC-01.14 — each is removed, and logged as removed
    service_provider
        .tender_supplier_service
        .update_tender_advertising_route(
            &context,
            &mock_store_a().id,
            route("by_hand", TenderAdvertisingRoute::Hsh),
        )
        .unwrap();
    assert!(suppliers.find_one_by_id("invited_a").unwrap().is_none());
    assert!(suppliers.find_one_by_id("invited_b").unwrap().is_none());
    assert_eq!(
        tender_logs(
            &connection,
            "by_hand",
            ActivityLogType::TenderSupplierRemoved
        )
        .len(),
        2
    );
}
