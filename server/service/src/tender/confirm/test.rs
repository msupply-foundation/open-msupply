use std::sync::{Arc, RwLock};

use chrono::{NaiveDate, Utc};
use repository::{
    ActivityLogType, Incoterm, ItemRow, ItemRowRepository, NameLinkRow, NameRow, PermissionType,
    StorageConnection, TenderAdvertisingRoute, TenderLineRowRepository, TenderMethod, TenderRow,
    TenderRowRepository, TenderSourcingType, TenderStatus, TenderSupplierAddedBy,
    TenderSupplierRowRepository, TenderTerm, UnitRow, UserAccountRow, UserPermissionRow,
    mock::{
        MockData, MockDataInserts, mock_item_a, mock_name_a, mock_store_a, mock_user_account_a,
        mock_user_account_b,
    },
    test_db::setup_all_with_data,
};
use serde_json::{Value, json};

use crate::{
    auth::{Resource, ResourceAccessRequest},
    auth_data::AuthData,
    preference::{CanConfirmOwnTender, Preference},
    service_provider::{ServiceContext, ServiceProvider},
    session_store::SessionStore,
    sync::test_util_set_is_central_server,
    tender::{
        ConfirmTenderError, ConfirmTenderInput, ReturnTenderToPlanningInput,
        TenderConfirmGap as Gap,
        test_util::{LineQuantity, tender_line_row, tender_logs, tender_row, tender_supplier_row},
    },
};

// Shared by the status moves' tests in this module's siblings.

pub(crate) const FROZEN_ITEM: &str = "frozen_item";
pub(crate) const UNIT_TABLET: &str = "unit_tablet";
pub(crate) const UNIT_CAPSULE: &str = "unit_capsule";

/// The name ids of suppliers invited beside the one [`seed_ready_tender`] invites.
pub(crate) fn extra_supplier(number: usize) -> String {
    format!("extra_supplier_{number}")
}

/// An item with a unit, a second unit to change it to, and five more suppliers to invite.
pub(crate) fn item_with_unit_data() -> MockData {
    let names: Vec<NameRow> = (1..=5)
        .map(|number| NameRow {
            id: extra_supplier(number),
            name: extra_supplier(number),
            code: extra_supplier(number),
            is_supplier: true,
            ..Default::default()
        })
        .collect();
    MockData {
        name_links: names
            .iter()
            .map(|name| NameLinkRow {
                id: name.id.clone(),
                name_id: name.id.clone(),
            })
            .collect(),
        names,
        units: vec![
            UnitRow {
                id: UNIT_TABLET.to_string(),
                name: "Tablet".to_string(),
                index: 1,
                is_active: true,
                ..Default::default()
            },
            UnitRow {
                id: UNIT_CAPSULE.to_string(),
                name: "Capsule".to_string(),
                index: 2,
                is_active: true,
                ..Default::default()
            },
        ],
        items: vec![ItemRow {
            id: FROZEN_ITEM.to_string(),
            name: "Paracetamol 500mg".to_string(),
            code: "PARA500".to_string(),
            unit_id: Some(UNIT_TABLET.to_string()),
            ..mock_item_a()
        }],
        ..Default::default()
    }
}

/// A tender in Planning whose plan has every detail confirming needs.
pub(crate) fn complete_plan(id: &str, number: i64) -> TenderRow {
    let day = NaiveDate::from_ymd_opt(2026, 7, 1).unwrap();
    TenderRow {
        description: Some("Antimalarials".to_string()),
        method: Some(TenderMethod::Rft),
        incoterm: Some(Incoterm::Cif),
        planned_advertisement_datetime: Some(day.and_hms_opt(9, 0, 0).unwrap()),
        response_deadline_datetime: Some(day.and_hms_opt(17, 0, 0).unwrap()),
        term: Some(TenderTerm::OneOff),
        ..tender_row(id, number, TenderStatus::Planning)
    }
}

/// A tender in Planning with nothing holding up confirming: a complete plan, one line for
/// [`FROZEN_ITEM`] with a quantity, and an invited supplier with no date sent.
pub(crate) fn seed_ready_tender(connection: &StorageConnection, id: &str, number: i64) {
    TenderRowRepository::new(connection)
        .upsert_one(&complete_plan(id, number))
        .unwrap();
    TenderLineRowRepository::new(connection)
        .upsert_one(&tender_line_row(
            &format!("{id}_line"),
            id,
            1,
            FROZEN_ITEM,
            LineQuantity::Packs {
                pack_size: 10.0,
                number_of_packs: 5,
            },
        ))
        .unwrap();
    TenderSupplierRowRepository::new(connection)
        .upsert_one(&tender_supplier_row(
            &format!("{id}_supplier"),
            id,
            &mock_name_a().id,
            TenderSupplierAddedBy::User,
            None,
        ))
        .unwrap();
}

pub(crate) fn confirm(id: &str) -> ConfirmTenderInput {
    ConfirmTenderInput { id: id.to_string() }
}

pub(crate) fn return_to_planning(id: &str) -> ReturnTenderToPlanningInput {
    ReturnTenderToPlanningInput { id: id.to_string() }
}

/// The item name, unit and code a tender line shows: what it kept at confirmation, or else the
/// item record's current values. The code always comes from the item record.
pub(crate) fn shown_item_details(
    connection: &StorageConnection,
    line_id: &str,
) -> (String, Option<String>, String) {
    let line = TenderLineRowRepository::new(connection)
        .find_one_by_id_any_store(line_id)
        .unwrap()
        .unwrap();
    let item = ItemRowRepository::new(connection)
        .find_one_by_id(&line.item_id)
        .unwrap()
        .unwrap();
    let unit = item.unit_id.as_ref().map(|unit_id| {
        repository::UnitRowRepository::new(connection)
            .find_one_by_id(unit_id)
            .unwrap()
            .unwrap()
            .name
    });
    (
        line.item_name.unwrap_or(item.name),
        line.unit_name.or(unit),
        item.code,
    )
}

/// Changes the item record's name and unit, as a change from legacy mSupply would.
pub(crate) fn change_item(connection: &StorageConnection, name: &str, unit_id: &str) {
    let repository = ItemRowRepository::new(connection);
    let item = repository.find_one_by_id(FROZEN_ITEM).unwrap().unwrap();
    repository
        .upsert_one(&ItemRow {
            name: name.to_string(),
            unit_id: Some(unit_id.to_string()),
            ..item
        })
        .unwrap();
}

fn status_log(changed: &Option<String>) -> Value {
    serde_json::from_str(changed.as_deref().unwrap()).unwrap()
}

async fn setup(db_name: &str) -> (StorageConnection, ServiceProvider, ServiceContext) {
    let (_, connection, connection_manager, _) =
        setup_all_with_data(db_name, MockDataInserts::all(), item_with_unit_data()).await;
    let service_provider = ServiceProvider::new(connection_manager);
    let context = service_provider
        .context(mock_store_a().id, mock_user_account_a().id)
        .unwrap();
    (connection, service_provider, context)
}

#[actix_rt::test]
async fn confirm_tender_moves_planning_to_confirmed() {
    let (connection, service_provider, context) =
        setup("confirm_tender_moves_planning_to_confirmed").await;
    let service = &service_provider.tender_service;
    let store_id = mock_store_a().id;
    seed_ready_tender(&connection, "tender", 1);

    let before = Utc::now().naive_utc();
    // covers: OMS-REG-PRCM-02.2
    // covers: OMS-REG-PRCM-03.5
    // covers: OMS-REG-PRCM-PLN-02.6
    // covers: OMS-REG-PRCM-SRC-04.2
    let confirmed = service
        .confirm_tender(&context, &store_id, confirm("tender"))
        .unwrap();
    assert_eq!(confirmed.status, TenderStatus::Confirmed);
    // covers: OMS-REG-PRCM-02.3
    assert_eq!(confirmed.confirmed_by, Some(mock_user_account_a().id));
    // covers: OMS-REG-PRCM-02.10
    assert!(confirmed.confirmed_datetime.unwrap() >= before);
    assert_eq!(
        TenderRowRepository::new(&connection)
            .find_one_by_id_any_store("tender")
            .unwrap()
            .unwrap(),
        confirmed
    );

    // covers: OMS-REG-PRCM-06.2
    let logs = tender_logs(&connection, "tender", ActivityLogType::TenderConfirmed);
    assert_eq!(logs.len(), 1);
    assert_eq!(logs[0].user_id, Some(mock_user_account_a().id));
    assert_eq!(
        status_log(&logs[0].changed_from)["status"],
        json!("PLANNING")
    );
    assert_eq!(
        status_log(&logs[0].changed_to)["status"],
        json!("CONFIRMED")
    );

    // Confirm is Disabled from Confirmed on.
    assert_eq!(
        service.confirm_tender(&context, &store_id, confirm("tender")),
        Err(ConfirmTenderError::TenderNotInPlanning)
    );
    assert_eq!(
        service.confirm_tender(&context, &store_id, confirm("missing")),
        Err(ConfirmTenderError::TenderDoesNotExist)
    );
}

#[actix_rt::test]
async fn confirm_tender_is_rejected_while_a_page_has_a_gap() {
    let (connection, service_provider, context) =
        setup("confirm_tender_is_rejected_while_a_page_has_a_gap").await;
    let service = &service_provider.tender_service;
    let store_id = mock_store_a().id;
    let tenders = TenderRowRepository::new(&connection);
    let attempt = |tender: TenderRow| {
        tenders.upsert_one(&tender).unwrap();
        service.confirm_tender(&context, &store_id, confirm(&tender.id))
    };
    let gaps = |gaps: Vec<Gap>| Err(ConfirmTenderError::TenderHasGaps(gaps));
    seed_ready_tender(&connection, "tender", 1);
    let ready = complete_plan("tender", 1);

    // covers: OMS-REG-PRCM-PLN-02.2
    // covers: OMS-REG-PRCM-03.4
    assert_eq!(
        attempt(TenderRow {
            incoterm: None,
            ..ready.clone()
        }),
        gaps(vec![Gap::Incoterm])
    );
    // covers: OMS-REG-PRCM-PLN-02.3
    assert_eq!(
        attempt(TenderRow {
            description: Some(" ".to_string()),
            ..ready.clone()
        }),
        gaps(vec![Gap::Description])
    );
    assert_eq!(
        attempt(TenderRow {
            planned_advertisement_datetime: None,
            ..ready.clone()
        }),
        gaps(vec![Gap::AdvertisementDate])
    );
    assert_eq!(
        attempt(TenderRow {
            response_deadline_datetime: None,
            ..ready.clone()
        }),
        gaps(vec![Gap::ResponseDeadline])
    );
    // covers: OMS-REG-PRCM-PLN-02.29
    assert_eq!(
        attempt(TenderRow {
            term: None,
            ..ready.clone()
        }),
        gaps(vec![Gap::Term])
    );
    // covers: OMS-REG-PRCM-PLN-02.28
    assert_eq!(
        attempt(TenderRow {
            term: Some(TenderTerm::NoTerm),
            ..ready.clone()
        })
        .map(|tender| tender.status),
        Ok(TenderStatus::Confirmed)
    );
    service
        .return_tender_to_planning(&context, &store_id, return_to_planning("tender"))
        .unwrap();
    // covers: OMS-REG-PRCM-PLN-02.5
    assert_eq!(
        attempt(TenderRow {
            response_deadline_datetime: Some(
                NaiveDate::from_ymd_opt(2026, 6, 30)
                    .unwrap()
                    .and_hms_opt(9, 0, 0)
                    .unwrap()
            ),
            ..ready.clone()
        }),
        gaps(vec![Gap::ResponseDeadlineBeforeAdvertisement])
    );
    // covers: OMS-REG-PRCM-PLN-02.7
    assert_eq!(
        attempt(TenderRow {
            term: Some(TenderTerm::ContractPeriod),
            contract_period_years: Some(0),
            ..ready.clone()
        }),
        gaps(vec![Gap::ContractPeriodLength])
    );
    assert_eq!(
        attempt(TenderRow {
            term: Some(TenderTerm::ContractEndDate),
            ..ready.clone()
        }),
        gaps(vec![Gap::ContractEndDate])
    );
    // covers: OMS-REG-PRCM-PLN-02.20
    assert_eq!(
        attempt(TenderRow {
            method: None,
            ..ready.clone()
        }),
        gaps(vec![Gap::Method])
    );
    // A direct-contracting tender has no method, so none is needed.
    assert_eq!(
        attempt(TenderRow {
            sourcing_type: TenderSourcingType::DirectContracting,
            method: None,
            ..ready.clone()
        })
        .map(|tender| tender.status),
        Ok(TenderStatus::Confirmed)
    );
    service
        .return_tender_to_planning(&context, &store_id, return_to_planning("tender"))
        .unwrap();

    // Items: a line with no total quantity, then no lines.
    let lines = TenderLineRowRepository::new(&connection);
    lines
        .upsert_one(&tender_line_row(
            "tender_line_2",
            "tender",
            2,
            &mock_item_a().id,
            LineQuantity::PackSizeOnly { pack_size: 10.0 },
        ))
        .unwrap();
    // covers: OMS-REG-PRCM-ITM-01.12
    assert_eq!(attempt(ready.clone()), gaps(vec![Gap::IncompleteLines]));
    // A line with a total and no pack size is complete.
    lines
        .upsert_one(&tender_line_row(
            "tender_line_2",
            "tender",
            2,
            &mock_item_a().id,
            LineQuantity::TotalOnly {
                total_quantity: 100.0,
            },
        ))
        .unwrap();
    // covers: OMS-REG-PRCM-ITM-01.13
    assert_eq!(
        attempt(ready.clone()).map(|tender| tender.status),
        Ok(TenderStatus::Confirmed)
    );
    service
        .return_tender_to_planning(&context, &store_id, return_to_planning("tender"))
        .unwrap();
    lines.delete("tender_line").unwrap();
    lines.delete("tender_line_2").unwrap();
    // covers: OMS-REG-PRCM-ITM-01.11
    assert_eq!(attempt(ready.clone()), gaps(vec![Gap::NoLines]));

    // Source: no invited supplier.
    // covers: OMS-REG-PRCM-SRC-04.1
    TenderSupplierRowRepository::new(&connection)
        .delete("tender_supplier")
        .unwrap();
    assert_eq!(
        attempt(ready.clone()),
        gaps(vec![Gap::NoLines, Gap::NoInvitedSupplier])
    );

    // Every page's gaps at once, in page order.
    assert_eq!(
        attempt(TenderRow {
            description: None,
            incoterm: None,
            ..ready.clone()
        }),
        gaps(vec![
            Gap::Description,
            Gap::Incoterm,
            Gap::NoLines,
            Gap::NoInvitedSupplier
        ])
    );

    // Nothing was confirmed or logged by a rejection: only the three confirms
    // that succeeded above are in the log.
    assert_eq!(
        tenders
            .find_one_by_id_any_store("tender")
            .unwrap()
            .unwrap()
            .status,
        TenderStatus::Planning
    );
    assert_eq!(
        tender_logs(&connection, "tender", ActivityLogType::TenderConfirmed).len(),
        3
    );
}

#[actix_rt::test]
async fn confirm_tender_honours_the_confirm_own_tender_preference() {
    let (connection, service_provider, creator) =
        setup("confirm_tender_honours_the_confirm_own_tender_preference").await;
    let service = &service_provider.tender_service;
    let store_id = mock_store_a().id;
    let other_user = service_provider
        .context(store_id.clone(), mock_user_account_b().id)
        .unwrap();
    // Each tender is created by user A.
    seed_ready_tender(&connection, "on", 1);
    seed_ready_tender(&connection, "off", 2);
    seed_ready_tender(&connection, "off_other_user", 3);

    // On by default.
    // covers: OMS-REG-PRCM-05.11
    assert!(
        !service
            .own_tender_confirm_blocked(&creator, &store_id, "on")
            .unwrap()
    );
    assert_eq!(
        service
            .confirm_tender(&creator, &store_id, confirm("on"))
            .map(|tender| tender.status),
        Ok(TenderStatus::Confirmed)
    );

    // Preferences are set on the central server, where tenders are run.
    test_util_set_is_central_server(true);
    CanConfirmOwnTender
        .upsert(&connection, false, Some(store_id.clone()))
        .unwrap();
    // covers: OMS-REG-PRCM-05.12
    assert!(
        service
            .own_tender_confirm_blocked(&creator, &store_id, "off")
            .unwrap()
    );
    assert_eq!(
        service.confirm_tender(&creator, &store_id, confirm("off")),
        Err(ConfirmTenderError::CannotConfirmOwnTender)
    );

    // covers: OMS-REG-PRCM-05.13
    assert!(
        !service
            .own_tender_confirm_blocked(&other_user, &store_id, "off_other_user")
            .unwrap()
    );
    let confirmed = service
        .confirm_tender(&other_user, &store_id, confirm("off_other_user"))
        .unwrap();
    assert_eq!(confirmed.status, TenderStatus::Confirmed);
    assert_eq!(confirmed.confirmed_by, Some(mock_user_account_b().id));
}

#[actix_rt::test]
async fn confirming_needs_the_confirm_tenders_ability() {
    let store_a = mock_store_a().id;
    let grants = |user_id: &str, permissions: &[PermissionType]| -> Vec<UserPermissionRow> {
        permissions
            .iter()
            .map(|permission| UserPermissionRow {
                id: format!("{user_id}_{permission:?}"),
                user_id: user_id.to_string(),
                store_id: Some(store_a.clone()),
                permission: permission.clone(),
                context_id: None,
            })
            .collect()
    };
    let user = |id: &str| UserAccountRow {
        id: id.to_string(),
        username: id.to_string(),
        ..Default::default()
    };
    use PermissionType::*;
    let (_, _, connection_manager, _) = setup_all_with_data(
        "confirming_needs_the_confirm_tenders_ability",
        MockDataInserts::all(),
        MockData {
            user_accounts: vec![user("officer"), user("approver")],
            user_permissions: [
                grants("officer", &[StoreAccess, TenderQuery, TenderMutate]),
                grants("approver", &[StoreAccess, TenderQuery, TenderConfirm]),
            ]
            .concat(),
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
    let can_confirm = |user_id: &str| {
        let token = auth_data.session_store.write().unwrap().create(user_id);
        service_provider
            .validation_service
            .validate(
                &context,
                &auth_data,
                &Some(token),
                &None,
                &ResourceAccessRequest {
                    resource: Resource::ConfirmTender,
                    store_id: Some(store_a.clone()),
                    require_central_standalone: false,
                },
            )
            .is_ok()
    };

    // covers: OMS-REG-PRCM-05.5
    assert!(!can_confirm("officer"));
    // covers: OMS-REG-PRCM-05.6
    assert!(can_confirm("approver"));
}

#[actix_rt::test]
async fn an_hsh_tender_needs_no_invited_supplier_to_confirm() {
    let (connection, service_provider, context) =
        setup("an_hsh_tender_needs_no_invited_supplier_to_confirm").await;
    seed_ready_tender(&connection, "hsh", 1);
    TenderSupplierRowRepository::new(&connection)
        .delete("hsh_supplier")
        .unwrap();
    TenderRowRepository::new(&connection)
        .upsert_one(&TenderRow {
            advertising_route: Some(TenderAdvertisingRoute::Hsh),
            ..complete_plan("hsh", 1)
        })
        .unwrap();

    assert_eq!(
        service_provider
            .tender_service
            .confirm_tender(&context, &mock_store_a().id, confirm("hsh"))
            .map(|tender| tender.status),
        Ok(TenderStatus::Confirmed)
    );
}

#[actix_rt::test]
async fn confirming_keeps_each_lines_item_name_and_unit() {
    let (connection, service_provider, context) =
        setup("confirming_keeps_each_lines_item_name_and_unit").await;
    let service = &service_provider.tender_service;
    let store_id = mock_store_a().id;
    seed_ready_tender(&connection, "tender", 1);
    let shown = || shown_item_details(&connection, "tender_line");
    let tablet = Some("Tablet".to_string());
    let capsule = Some("Capsule".to_string());

    // covers: OMS-REG-PRCM-03.10
    assert_eq!(
        TenderLineRowRepository::new(&connection)
            .find_one_by_id_any_store("tender_line")
            .unwrap()
            .unwrap()
            .item_name,
        None
    );
    change_item(&connection, "Paracetamol 500 mg", UNIT_TABLET);
    assert_eq!(shown().0, "Paracetamol 500 mg");

    service
        .confirm_tender(&context, &store_id, confirm("tender"))
        .unwrap();
    let line = TenderLineRowRepository::new(&connection)
        .find_one_by_id_any_store("tender_line")
        .unwrap()
        .unwrap();
    assert_eq!(line.item_name.as_deref(), Some("Paracetamol 500 mg"));
    assert_eq!(line.unit_name, tablet);
    // The item VERIFY is open: product specifications aren't kept yet.
    assert_eq!(line.product_specifications, None);

    // covers: OMS-REG-PRCM-03.6
    // covers: OMS-REG-PRCM-03.7
    change_item(&connection, "Acetaminophen 500 mg", UNIT_CAPSULE);
    assert_eq!(
        shown(),
        (
            "Paracetamol 500 mg".to_string(),
            tablet.clone(),
            "PARA500".to_string()
        )
    );

    // covers: OMS-REG-PRCM-03.9
    let item = ItemRowRepository::new(&connection)
        .find_one_by_id(FROZEN_ITEM)
        .unwrap()
        .unwrap();
    ItemRowRepository::new(&connection)
        .upsert_one(&ItemRow {
            code: "ACET500".to_string(),
            ..item
        })
        .unwrap();
    assert_eq!(shown().2, "ACET500");

    // covers: OMS-REG-PRCM-03.11
    service
        .return_tender_to_planning(&context, &store_id, return_to_planning("tender"))
        .unwrap();
    assert_eq!(
        shown(),
        (
            "Acetaminophen 500 mg".to_string(),
            capsule.clone(),
            "ACET500".to_string()
        )
    );
    change_item(&connection, "Acetaminophen 1 g", UNIT_TABLET);
    assert_eq!(shown().0, "Acetaminophen 1 g");

    // Confirming again keeps the details as they are then.
    service
        .confirm_tender(&context, &store_id, confirm("tender"))
        .unwrap();
    change_item(&connection, "Renamed again", UNIT_CAPSULE);
    assert_eq!(shown().0, "Acetaminophen 1 g");
    assert_eq!(shown().1, tablet);
}
