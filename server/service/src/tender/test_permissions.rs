//! The tender abilities are checked by the API layer before it calls a tender service, through
//! the auth resources below. These tests prove what each resource needs, per store.

use std::sync::{Arc, RwLock};

use repository::{
    PermissionType, UserAccountRow, UserPermissionRow,
    mock::{MockData, MockDataInserts, mock_store_a, mock_store_b},
    test_db::setup_all_with_data,
};

use crate::{
    auth::{Resource, ResourceAccessRequest},
    auth_data::AuthData,
    service_provider::ServiceProvider,
    session_store::SessionStore,
};

fn user(id: &str) -> UserAccountRow {
    UserAccountRow {
        id: id.to_string(),
        username: id.to_string(),
        ..Default::default()
    }
}

fn grants(user_id: &str, store_id: &str, permissions: &[PermissionType]) -> Vec<UserPermissionRow> {
    permissions
        .iter()
        .map(|permission| UserPermissionRow {
            id: format!("{user_id}_{store_id}_{permission:?}"),
            user_id: user_id.to_string(),
            store_id: Some(store_id.to_string()),
            permission: permission.clone(),
            context_id: None,
        })
        .collect()
}

#[actix_rt::test]
async fn tender_resources_need_their_permission_in_the_store() {
    use PermissionType::*;
    let store_a = mock_store_a().id;
    let store_b = mock_store_b().id;

    let permissions = [
        grants("viewer", &store_a, &[StoreAccess, TenderQuery]),
        grants(
            "editor",
            &store_a,
            &[StoreAccess, TenderQuery, TenderMutate],
        ),
        grants("no_tenders", &store_a, &[StoreAccess]),
        grants(
            "approver",
            &store_a,
            &[
                StoreAccess,
                TenderQuery,
                TenderConfirm,
                TenderQuoteMutate,
                LogQuery,
            ],
        ),
        grants(
            "contracts",
            &store_a,
            &[StoreAccess, TenderQuery, TenderContractQuery],
        ),
        grants(
            "other_store",
            &store_b,
            &[
                StoreAccess,
                TenderQuery,
                TenderMutate,
                TenderContractQuery,
                LogQuery,
            ],
        ),
    ]
    .concat();
    let users = [
        "viewer",
        "editor",
        "no_tenders",
        "approver",
        "contracts",
        "other_store",
    ];

    let (_, _, connection_manager, _) = setup_all_with_data(
        "tender_resources_need_their_permission_in_the_store",
        MockDataInserts::all(),
        MockData {
            user_accounts: users.iter().map(|id| user(id)).collect(),
            user_permissions: permissions,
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

    let allowed = |user_id: &str, resource: Resource, store_id: &str| {
        let token = auth_data.session_store.write().unwrap().create(user_id);
        service_provider
            .validation_service
            .validate(
                &context,
                &auth_data,
                &Some(token),
                &None,
                &ResourceAccessRequest {
                    resource,
                    store_id: Some(store_id.to_string()),
                    require_central_standalone: false,
                },
            )
            .is_ok()
    };

    // covers: OMS-REG-PRCM-05.1
    // covers: OMS-REG-PRCM-OVW-01.3
    assert!(!allowed("no_tenders", Resource::QueryTender, &store_a));
    // covers: OMS-REG-PRCM-05.2
    assert!(allowed("viewer", Resource::QueryTender, &store_a));

    // Creating, changing, duplicating, deleting, finalising and uploading or removing a
    // document all need the "create and edit tenders" ability.
    // covers: OMS-REG-PRCM-05.3
    // covers: OMS-REG-PRCM-05.4
    // covers: OMS-REG-PRCM-OVW-03.19
    // covers: OMS-REG-PRCM-OVW-04.11
    // covers: OMS-REG-PRCM-07.15
    assert!(allowed("editor", Resource::MutateTender, &store_a));
    assert!(!allowed("viewer", Resource::MutateTender, &store_a));
    assert!(!allowed("approver", Resource::MutateTender, &store_a));

    // covers: OMS-REG-PRCM-07.16
    // covers: OMS-REG-PRCM-PLN-03.12
    // Viewing tenders is enough to download one of their documents, not to upload.
    assert!(!allowed("no_tenders", Resource::QueryTender, &store_a));
    assert!(allowed("viewer", Resource::QueryTender, &store_a));
    assert!(!allowed("viewer", Resource::MutateTender, &store_a));

    // covers: OMS-REG-PRCM-07.17
    assert!(!allowed("editor", Resource::QueryTenderContract, &store_a));
    assert!(allowed(
        "contracts",
        Resource::QueryTenderContract,
        &store_a
    ));

    // covers: OMS-REG-PRCM-05.8
    // covers: OMS-REG-PRCM-05.15
    assert!(!allowed("editor", Resource::QueryLog, &store_a));
    assert!(allowed("approver", Resource::QueryLog, &store_a));

    assert!(allowed("approver", Resource::ConfirmTender, &store_a));
    assert!(!allowed("editor", Resource::ConfirmTender, &store_a));
    assert!(allowed("approver", Resource::MutateTenderQuote, &store_a));
    assert!(!allowed("editor", Resource::MutateTenderQuote, &store_a));

    // covers: OMS-REG-PRCM-05.10
    for resource in [
        Resource::QueryTender,
        Resource::MutateTender,
        Resource::QueryTenderContract,
        Resource::QueryLog,
    ] {
        assert!(allowed("other_store", resource.clone(), &store_b));
        assert!(!allowed("other_store", resource, &store_a));
    }
}
