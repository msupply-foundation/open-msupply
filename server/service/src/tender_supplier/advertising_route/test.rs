use repository::{
    ActivityLogType, TenderAdvertisingRoute, TenderRow, TenderRowRepository, TenderSourcingType,
    TenderStatus,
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
    }
}

fn hsh_tender(id: &str, number: i64, status: TenderStatus) -> TenderRow {
    TenderRow {
        advertising_route: TenderAdvertisingRoute::Hsh,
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
    assert_eq!(tender.advertising_route, TenderAdvertisingRoute::Other);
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
async fn new_tender_route_with_hsh() {
    let (_, connection, connection_manager, _) =
        setup_all("new_tender_route_with_hsh", MockDataInserts::all()).await;
    test_util_set_is_central_server(true);
    connect_to_hsh(&connection);
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();

    // covers: OMS-REG-PRCM-SRC-01.7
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
    assert_eq!(tender.advertising_route, TenderAdvertisingRoute::Hsh);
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
    assert_eq!(updated.advertising_route, TenderAdvertisingRoute::Hsh);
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
    assert_eq!(updated.advertising_route, TenderAdvertisingRoute::Other);
    assert_eq!(
        tenders
            .find_one_by_id("planning")
            .unwrap()
            .unwrap()
            .advertising_route,
        TenderAdvertisingRoute::Other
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
        TenderAdvertisingRoute::Other
    );

    // covers: OMS-REG-PRCM-SRC-01.3
    assert_eq!(
        service.update_tender_advertising_route(
            &context,
            &store_id,
            route("confirmed", TenderAdvertisingRoute::Other),
        ),
        Err(Error::TenderNotInPlanning)
    );
    assert_eq!(
        service.update_tender_advertising_route(
            &context,
            &store_id,
            route("finalised", TenderAdvertisingRoute::Other),
        ),
        Err(Error::TenderNotInPlanning)
    );
    assert!(
        tender_logs(
            &connection,
            "confirmed",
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
    assert_eq!(updated.advertising_route, TenderAdvertisingRoute::Other);
}
