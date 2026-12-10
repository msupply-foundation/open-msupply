use chrono::Utc;
use repository::{
    ActivityLogType, TenderAdvertisingRoute, TenderRow, TenderRowRepository, TenderSourcingType,
    TenderStatus, TenderSupplierAddedBy, TenderSupplierRowRepository,
    mock::{MockDataInserts, mock_name_a, mock_name_b, mock_store_a, mock_user_account_a},
    test_db::setup_all,
};
use serde_json::{Value, json};

use crate::{
    hsh::{HshSettings, settings::set_hsh_settings},
    service_provider::ServiceProvider,
    sync::test_util_set_is_central_server,
    tender::{
        InsertTenderInput,
        test_util::{log_confirmed, tender_logs, tender_row},
    },
    tender_supplier::{
        UpdateTenderAdvertisingRouteError as Error, UpdateTenderAdvertisingRouteInput,
        is_central_server_connected_to_hsh,
    },
};

fn route(
    tender_id: &str,
    advertising_route: TenderAdvertisingRoute,
) -> UpdateTenderAdvertisingRouteInput {
    UpdateTenderAdvertisingRouteInput {
        tender_id: tender_id.to_string(),
        advertising_route,
        user_can_confirm: true,
    }
}

/// The route change as a user who can't confirm tenders, such as a procurement officer.
fn officer_route(
    tender_id: &str,
    advertising_route: TenderAdvertisingRoute,
) -> UpdateTenderAdvertisingRouteInput {
    UpdateTenderAdvertisingRouteInput {
        user_can_confirm: false,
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
            ..Default::default()
        },
    )
    .unwrap();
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
            .find_one_by_id_any_store("planning")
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
            .find_one_by_id_any_store("planning_other")
            .unwrap()
            .unwrap()
            .advertising_route,
        Some(TenderAdvertisingRoute::Other)
    );

    // covers: OMS-REG-PRCM-SRC-01.24
    // Confirmed: the route is part of what was confirmed, so it is refused and nothing is logged,
    // whether or not anything has been sent.
    assert_eq!(
        service.update_tender_advertising_route(
            &context,
            &store_id,
            route("confirmed", TenderAdvertisingRoute::Other),
        ),
        Err(Error::RouteLocked)
    );
    assert_eq!(
        tenders
            .find_one_by_id_any_store("confirmed")
            .unwrap()
            .unwrap()
            .advertising_route,
        Some(TenderAdvertisingRoute::Hsh)
    );
    assert!(
        tender_logs(
            &connection,
            "confirmed",
            ActivityLogType::TenderAdvertisingRouteChanged
        )
        .is_empty()
    );

    // covers: OMS-REG-PRCM-SRC-01.24
    // Sending it yourself, Confirmed: moving it onto HSH is refused too, before any HSH check.
    tenders
        .upsert_one(&tender_row("confirmed_other", 9, TenderStatus::Confirmed))
        .unwrap();
    assert_eq!(
        service.update_tender_advertising_route(
            &context,
            &store_id,
            route("confirmed_other", TenderAdvertisingRoute::Hsh),
        ),
        Err(Error::RouteLocked)
    );
    assert_eq!(
        tenders
            .find_one_by_id_any_store("confirmed_other")
            .unwrap()
            .unwrap()
            .advertising_route,
        Some(TenderAdvertisingRoute::Other)
    );
    assert!(
        tender_logs(
            &connection,
            "confirmed_other",
            ActivityLogType::TenderAdvertisingRouteChanged
        )
        .is_empty()
    );

    // covers: OMS-REG-PRCM-SRC-01.22
    // Once sent: Advertised, or uploaded to HSH.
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

    // covers: OMS-REG-PRCM-SRC-01.22
    // A tender in Planning whose upload to HSH has started is held too. No service move leaves a
    // tender like this (return to Planning refuses it), so the row is seeded as it would be.
    tenders
        .upsert_one(&TenderRow {
            hsh_upload_started_datetime: Some(Utc::now().naive_utc()),
            ..hsh_tender("started_in_planning", 8, TenderStatus::Planning)
        })
        .unwrap();
    assert_eq!(
        service.update_tender_advertising_route(
            &context,
            &store_id,
            route("started_in_planning", TenderAdvertisingRoute::Other),
        ),
        Err(Error::RouteLocked)
    );
    assert_eq!(
        tenders
            .find_one_by_id_any_store("started_in_planning")
            .unwrap()
            .unwrap()
            .advertising_route,
        Some(TenderAdvertisingRoute::Hsh)
    );
    assert!(
        tender_logs(
            &connection,
            "started_in_planning",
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
        Err(Error::TenderDoesNotExist)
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
async fn new_tender_route_with_hsh() {
    let (_, connection, connection_manager, _) =
        setup_all("new_tender_route_with_hsh", MockDataInserts::all()).await;
    test_util_set_is_central_server(true);
    connect_to_hsh(&connection);
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let insert = |id: &str, sourcing_type| {
        service_provider
            .tender_service
            .insert_tender(
                &context,
                &mock_store_a().id,
                InsertTenderInput {
                    id: id.to_string(),
                    sourcing_type,
                    method: (sourcing_type == TenderSourcingType::Competitive)
                        .then_some(repository::TenderMethod::Rfq),
                    ..Default::default()
                },
            )
            .unwrap()
    };

    // covers: OMS-REG-PRCM-SRC-01.8
    // A competitive tender starts with no route, so the Source tab asks how it will be sent.
    assert_eq!(
        insert("competitive", TenderSourcingType::Competitive).advertising_route,
        None
    );
    // covers: OMS-REG-PRCM-SRC-01.15
    // Direct contracting is always sent by the user.
    assert_eq!(
        insert("direct", TenderSourcingType::DirectContracting).advertising_route,
        Some(TenderAdvertisingRoute::Other)
    );
}

#[actix_rt::test]
async fn advertising_route_chosen_and_moved_onto_hsh() {
    let (_, connection, connection_manager, _) =
        setup_all("tender_advertising_route_chosen", MockDataInserts::all()).await;
    test_util_set_is_central_server(true);
    connect_to_hsh(&connection);
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let service = &service_provider.tender_supplier_service;
    let store_id = mock_store_a().id;
    let tenders = TenderRowRepository::new(&connection);
    let unchosen = |id: &str, number| TenderRow {
        advertising_route: None,
        ..tender_row(id, number, TenderStatus::Planning)
    };
    tenders.upsert_one(&unchosen("unchosen", 1)).unwrap();
    tenders.upsert_one(&unchosen("unchosen_hsh", 2)).unwrap();
    tenders
        .upsert_one(&tender_row("with_suppliers", 3, TenderStatus::Planning))
        .unwrap();
    tenders
        .upsert_one(&TenderRow {
            sourcing_type: TenderSourcingType::DirectContracting,
            ..tender_row("direct", 4, TenderStatus::Planning)
        })
        .unwrap();
    let suppliers = TenderSupplierRowRepository::new(&connection);
    for (id, name_id) in [
        ("supplier_a", mock_name_a().id),
        ("supplier_b", mock_name_b().id),
    ] {
        suppliers
            .upsert_one(&repository::TenderSupplierRow {
                id: id.to_string(),
                tender_id: "with_suppliers".to_string(),
                supplier_name_id: name_id,
                added_by: TenderSupplierAddedBy::User,
                ..Default::default()
            })
            .unwrap();
    }

    // covers: OMS-REG-PRCM-SRC-01.2
    // A route not yet chosen is chosen, either one, and the choice is logged from blank.
    let chosen = service
        .update_tender_advertising_route(
            &context,
            &store_id,
            officer_route("unchosen", TenderAdvertisingRoute::Other),
        )
        .unwrap();
    assert_eq!(
        chosen.advertising_route,
        Some(TenderAdvertisingRoute::Other)
    );
    let logs = tender_logs(
        &connection,
        "unchosen",
        ActivityLogType::TenderAdvertisingRouteChanged,
    );
    let value =
        |text: &Option<String>| serde_json::from_str::<Value>(text.as_ref().unwrap()).unwrap();
    assert_eq!(
        value(&logs[0].changed_from),
        json!({ "advertising-route": "" })
    );
    let chosen = service
        .update_tender_advertising_route(
            &context,
            &store_id,
            officer_route("unchosen_hsh", TenderAdvertisingRoute::Hsh),
        )
        .unwrap();
    assert_eq!(chosen.advertising_route, Some(TenderAdvertisingRoute::Hsh));

    // covers: OMS-REG-PRCM-SRC-01.14
    // Anyone moves a tender onto HSH; only a user who can confirm tenders takes it off.
    assert_eq!(
        service.update_tender_advertising_route(
            &context,
            &store_id,
            officer_route("unchosen_hsh", TenderAdvertisingRoute::Other),
        ),
        Err(Error::OnlyApproverCanLeaveHsh)
    );
    assert_eq!(
        tenders
            .find_one_by_id_any_store("unchosen_hsh")
            .unwrap()
            .unwrap()
            .advertising_route,
        Some(TenderAdvertisingRoute::Hsh)
    );
    let left = service
        .update_tender_advertising_route(
            &context,
            &store_id,
            route("unchosen_hsh", TenderAdvertisingRoute::Other),
        )
        .unwrap();
    assert_eq!(left.advertising_route, Some(TenderAdvertisingRoute::Other));

    // covers: OMS-REG-PRCM-SRC-01.13
    // Moving onto HSH removes the suppliers a user invited, each logged as removed.
    service
        .update_tender_advertising_route(
            &context,
            &store_id,
            officer_route("with_suppliers", TenderAdvertisingRoute::Hsh),
        )
        .unwrap();
    assert!(
        suppliers
            .find_one_by_id_any_store("supplier_a")
            .unwrap()
            .is_none()
            && suppliers
                .find_one_by_id_any_store("supplier_b")
                .unwrap()
                .is_none()
    );
    assert_eq!(
        tender_logs(
            &connection,
            "with_suppliers",
            ActivityLogType::TenderSupplierRemoved
        )
        .len(),
        2
    );

    // covers: OMS-REG-PRCM-SRC-01.15
    assert_eq!(
        service.update_tender_advertising_route(
            &context,
            &store_id,
            route("direct", TenderAdvertisingRoute::Hsh),
        ),
        Err(Error::DirectContractingIsSentByUser)
    );
}

#[actix_rt::test]
async fn a_tender_sent_to_a_supplier_stays_off_hsh() {
    let (_, connection, connection_manager, _) = setup_all(
        "tender_a_tender_sent_to_a_supplier_stays_off_hsh",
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
    TenderRowRepository::new(&connection)
        .upsert_one(&tender_row("sent_one", 1, TenderStatus::Planning))
        .unwrap();
    let suppliers = TenderSupplierRowRepository::new(&connection);
    let invited = |id: &str, name_id: String, date_sent| repository::TenderSupplierRow {
        id: id.to_string(),
        tender_id: "sent_one".to_string(),
        supplier_name_id: name_id,
        added_by: TenderSupplierAddedBy::User,
        date_sent,
        ..Default::default()
    };
    suppliers
        .upsert_one(&invited("not_sent", mock_name_a().id, None))
        .unwrap();
    suppliers
        .upsert_one(&invited(
            "sent",
            mock_name_b().id,
            Some(Utc::now().date_naive()),
        ))
        .unwrap();

    // covers: OMS-REG-PRCM-SRC-01.23
    // In Planning, with one supplier already sent the tender: moving onto HSH is refused, and both
    // suppliers stay with their dates
    assert_eq!(
        service.update_tender_advertising_route(
            &context,
            &store_id,
            route("sent_one", TenderAdvertisingRoute::Hsh),
        ),
        Err(Error::TenderSentToSupplier)
    );
    assert!(
        suppliers
            .find_one_by_id_any_store("sent")
            .unwrap()
            .is_some()
    );
    assert!(
        suppliers
            .find_one_by_id_any_store("not_sent")
            .unwrap()
            .is_some()
    );
    assert_eq!(
        TenderRowRepository::new(&connection)
            .find_one_by_id_any_store("sent_one")
            .unwrap()
            .unwrap()
            .advertising_route,
        Some(TenderAdvertisingRoute::Other)
    );

    // With no date sent, it moves, and the suppliers added here are removed
    suppliers
        .upsert_one(&invited("sent", mock_name_b().id, None))
        .unwrap();
    service
        .update_tender_advertising_route(
            &context,
            &store_id,
            route("sent_one", TenderAdvertisingRoute::Hsh),
        )
        .unwrap();
    assert!(
        suppliers
            .find_one_by_id_any_store("sent")
            .unwrap()
            .is_none()
    );
}

#[actix_rt::test]
async fn routes_kept_when_connection_is_off() {
    let (_, connection, connection_manager, _) = setup_all(
        "tender_routes_kept_when_connection_is_off",
        MockDataInserts::all(),
    )
    .await;
    test_util_set_is_central_server(true);
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    let service = &service_provider.tender_supplier_service;
    let store_id = mock_store_a().id;
    let tenders = TenderRowRepository::new(&connection);
    // Made while the server was connected: one with no route yet, one on HSH. No connection is
    // saved now.
    tenders
        .upsert_one(&TenderRow {
            advertising_route: None,
            ..tender_row("unchosen", 1, TenderStatus::Planning)
        })
        .unwrap();
    tenders
        .upsert_one(&hsh_tender("on_hsh", 2, TenderStatus::Planning))
        .unwrap();
    assert!(!is_central_server_connected_to_hsh(&connection).unwrap());

    // covers: OMS-REG-PRCM-SRC-01.4
    // A tender with no route can't be put on HSH while the server isn't connected, and can be
    // sent by the user.
    assert_eq!(
        service.update_tender_advertising_route(
            &context,
            &store_id,
            route("unchosen", TenderAdvertisingRoute::Hsh),
        ),
        Err(Error::NotConnectedToHsh)
    );
    let chosen = service
        .update_tender_advertising_route(
            &context,
            &store_id,
            route("unchosen", TenderAdvertisingRoute::Other),
        )
        .unwrap();
    assert_eq!(
        chosen.advertising_route,
        Some(TenderAdvertisingRoute::Other)
    );

    // covers: OMS-REG-PRCM-SRC-01.14
    // A tender on HSH stays on it until an approver changes it, connected or not.
    assert_eq!(
        service.update_tender_advertising_route(
            &context,
            &store_id,
            officer_route("on_hsh", TenderAdvertisingRoute::Other),
        ),
        Err(Error::OnlyApproverCanLeaveHsh)
    );
    let left = service
        .update_tender_advertising_route(
            &context,
            &store_id,
            route("on_hsh", TenderAdvertisingRoute::Other),
        )
        .unwrap();
    assert_eq!(left.advertising_route, Some(TenderAdvertisingRoute::Other));
}
