//! Which legacy mSupply (4D) store permissions give which tender permissions.
//!
//! This is the whole of the 4D mapping for tenders: `permissions_to_domain` reads it whenever a
//! user's 4D permissions are converted (the `user_store` sync translator and a V5/V6 online
//! login), and nothing else gives a tender permission. Each permission it gives is the real one
//! that every check in the server and front end reads.
//!
//! A change to the table reaches every user without a migration. Before it integrates, the v5/v6
//! sync calls [`reapply_tender_permission_map_if_changed`], which compares the table with the one
//! it last applied and, when they differ, integrates 4D's latest `user_store` record for every
//! user and store again, rebuilding their permissions from this table. The v5/v6 sync runs on
//! the central server and on V5/V6 sites; V7 sites receive central's rebuilt permissions through
//! sync.
//!
//! The table follows the proposal in spec/procurement/data.md § Permissions, with "Confirm
//! tenders" and "See commercially sensitive contracts" on "Manage tenders" (45): 4D checks 45
//! nowhere, so a site can give it to approvers and staff cleared for contracts without changing
//! anything else they can do in 4D.
//!
//! TO-DO: when product and the 4D team agree the tender permissions (#1843), update the table to
//! match, and move "Confirm tenders" and "See commercially sensitive contracts" to the new 4D
//! store permissions once a 4D release adds them.

use repository::{
    KeyType, KeyValueStoreRepository, PermissionType, RepositoryError, StorageConnection,
    SyncBufferRepository, SyncVersion,
};

use super::permissions::Permissions;

pub const TENDER_PERMISSIONS_FROM_4D: [(Permissions, &[PermissionType]); 3] = [
    // 45 "Manage tenders"
    (
        Permissions::ManageTenders,
        &[
            PermissionType::TenderQuery,
            PermissionType::TenderConfirm,
            PermissionType::TenderContractQuery,
        ],
    ),
    // 58 "Create & edit tenders"
    (
        Permissions::CreateEditTenders,
        &[
            PermissionType::TenderQuery,
            PermissionType::TenderMutate,
            PermissionType::TenderQuoteQuery,
        ],
    ),
    // 11 "Edit & delete quotes"
    (
        Permissions::EditDeleteQuotes,
        &[PermissionType::TenderQuoteMutate],
    ),
];

/// The tender permissions a 4D permission gives, if any.
pub fn tender_permissions_from_4d(permission: &Permissions) -> &'static [PermissionType] {
    TENDER_PERMISSIONS_FROM_4D
        .iter()
        .find(|(from, _)| from == permission)
        .map_or(&[], |(_, to)| to)
}

/// The table written out as text, stored once the table has been applied, so a later sync can
/// tell that it has changed.
pub fn tender_permission_map_fingerprint() -> String {
    TENDER_PERMISSIONS_FROM_4D
        .iter()
        .map(|(from, to)| format!("{from:?}={to:?}"))
        .collect::<Vec<_>>()
        .join(";")
}

/// When the table differs from the one last applied on this site, moves 4D's latest `user_store`
/// record for every user and store back to pending, so the integration that follows rebuilds
/// each user's permissions from the table. The translator also deletes any permission the table
/// no longer gives. Returns how many records were moved.
///
/// Only the v5/v6 sync calls this, just before it integrates: it is the only sync that
/// integrates 4D's `user_store` records. A site with none yet, such as one initialising, moves
/// nothing and records the table as applied.
pub(crate) fn reapply_tender_permission_map_if_changed(
    connection: &StorageConnection,
) -> Result<usize, RepositoryError> {
    let fingerprint = tender_permission_map_fingerprint();
    let key_value_store = KeyValueStoreRepository::new(connection);
    if key_value_store.get_string(KeyType::TenderPermissionMapApplied)? == Some(fingerprint.clone())
    {
        return Ok(0);
    }

    connection
        .transaction_sync(|connection| {
            let requeued = SyncBufferRepository::new(connection)
                .requeue_newest_per_record("user_store", SyncVersion::V5V6)?;
            KeyValueStoreRepository::new(connection)
                .set_string(KeyType::TenderPermissionMapApplied, Some(fingerprint))?;
            Ok(requeued)
        })
        .map_err(|error| error.to_inner_error())
}

#[cfg(test)]
mod test {
    use super::*;
    use crate::apis::permissions::{map_api_permissions, permissions_to_domain};

    /// 4D sends a tick per store permission, 1-indexed.
    fn ticked(numbers: &[usize]) -> Vec<bool> {
        let mut ticks = vec![false; 120];
        for number in numbers {
            ticks[number - 1] = true;
        }
        ticks
    }

    fn tender_permissions_given(numbers: &[usize]) -> Vec<PermissionType> {
        let mut given: Vec<PermissionType> =
            permissions_to_domain(map_api_permissions(ticked(numbers)))
                .into_iter()
                .filter(|permission| format!("{permission:?}").starts_with("Tender"))
                .collect();
        given.sort_by_key(|permission| format!("{permission:?}"));
        given
    }

    /// spec/procurement/data.md § Permissions: each 4D permission gives the tender permissions
    /// the map names, and no others.
    #[test]
    fn each_4d_permission_gives_its_tender_permissions() {
        assert_eq!(
            tender_permissions_given(&[45]),
            vec![
                PermissionType::TenderConfirm,
                PermissionType::TenderContractQuery,
                PermissionType::TenderQuery,
            ]
        );
        assert_eq!(
            tender_permissions_given(&[58]),
            vec![
                PermissionType::TenderMutate,
                PermissionType::TenderQuery,
                PermissionType::TenderQuoteQuery,
            ]
        );
        assert_eq!(
            tender_permissions_given(&[11]),
            vec![PermissionType::TenderQuoteMutate]
        );
    }

    /// A user without a tender permission in 4D has none here, whatever else they hold. 4D's
    /// other tender and quote permissions (21, 100–105, 140) give nothing.
    #[test]
    fn a_user_without_the_4d_tender_permissions_has_no_tender_permission() {
        assert_eq!(tender_permissions_given(&[]), vec![]);

        let everything_else: Vec<usize> = (1..=120)
            .filter(|number| ![11, 45, 58].contains(number))
            .collect();
        assert_eq!(tender_permissions_given(&everything_else), vec![]);
    }

    /// The tender permissions never come with the log permission: viewing the log is 4D's
    /// "View log" (76) alone.
    #[test]
    fn the_tender_permissions_do_not_give_the_log() {
        let given = permissions_to_domain(map_api_permissions(ticked(&[11, 45, 58])));
        assert!(!given.contains(&PermissionType::LogQuery));
    }

    /// Every tender permission is given by some 4D permission, so each can be held.
    #[test]
    fn every_tender_permission_can_be_given() {
        assert_eq!(
            tender_permissions_given(&[11, 45, 58]),
            vec![
                PermissionType::TenderConfirm,
                PermissionType::TenderContractQuery,
                PermissionType::TenderMutate,
                PermissionType::TenderQuery,
                PermissionType::TenderQuoteMutate,
                PermissionType::TenderQuoteQuery,
            ]
        );
    }

    /// spec/procurement/data.md § Permissions: when the map differs from the one last applied,
    /// the next v5/v6 integration rebuilds each user's permissions from 4D's stored record,
    /// removing any tender permission the map doesn't give; with the map unchanged it does
    /// nothing.
    #[actix_rt::test]
    async fn a_changed_map_rebuilds_permissions_from_the_stored_4d_records() {
        use crate::sync::synchroniser::integrate_and_translate_sync_buffer;
        use chrono::Utc;
        use repository::{
            EqualFilter, IntegrationResult, SyncAction, SyncBufferRowInsert, SyncRecordData,
            UserPermissionFilter, UserPermissionRepository, UserPermissionRow,
            mock::{MockData, MockDataInserts, mock_store_a, mock_user_account_a},
            test_db::setup_all_with_data,
        };

        let user_id = mock_user_account_a().id;
        let store_id = mock_store_a().id;
        let row = |permission: PermissionType| UserPermissionRow {
            id: UserPermissionRow::deterministic_id(&user_id, Some(&store_id), &permission),
            user_id: user_id.clone(),
            store_id: Some(store_id.clone()),
            permission,
            context_id: None,
        };
        // Every tender permission, as a site held them before the map
        let (_, connection, _, _) = setup_all_with_data(
            "a_changed_map_rebuilds_permissions_from_the_stored_4d_records",
            MockDataInserts::none().user_accounts().stores(),
            MockData {
                user_permissions: [
                    PermissionType::StoreAccess,
                    PermissionType::TenderQuery,
                    PermissionType::TenderMutate,
                    PermissionType::TenderConfirm,
                    PermissionType::TenderQuoteQuery,
                    PermissionType::TenderQuoteMutate,
                    PermissionType::TenderContractQuery,
                ]
                .map(row)
                .to_vec(),
                ..Default::default()
            },
        )
        .await;

        // 4D's record for the user in the store, already integrated: "Create & edit tenders" (58)
        let buffer = SyncBufferRepository::new(&connection);
        buffer
            .insert_many(&[SyncBufferRowInsert {
                record_id: "user_store_a".to_string(),
                table_name: "user_store".to_string(),
                action: SyncAction::Upsert,
                sync_version: SyncVersion::V5V6,
                data: SyncRecordData(serde_json::json!({
                    "ID": "user_store_a",
                    "user_ID": user_id,
                    "store_ID": store_id,
                    "permissions": ticked(&[58]),
                    "store_default": true,
                    "can_login": true,
                    "can_action_replenishments": false,
                })),
                ..Default::default()
            }])
            .unwrap();
        let cursor = buffer.get_all().unwrap()[0].cursor;
        buffer
            .set_integration_result(
                cursor,
                Utc::now().naive_utc(),
                IntegrationResult::Success,
                None,
            )
            .unwrap();

        assert_eq!(
            reapply_tender_permission_map_if_changed(&connection).unwrap(),
            1
        );
        integrate_and_translate_sync_buffer(&connection, None, 0, true).unwrap();

        let mut held: Vec<PermissionType> = UserPermissionRepository::new(&connection)
            .query_by_filter(
                UserPermissionFilter::new()
                    .user_id(EqualFilter::equal_to(user_id.clone()))
                    .store_id(EqualFilter::equal_to(store_id.clone())),
            )
            .unwrap()
            .into_iter()
            .map(|row| row.permission)
            .collect();
        held.sort_by_key(|permission| format!("{permission:?}"));
        assert_eq!(
            held,
            vec![
                PermissionType::StoreAccess,
                PermissionType::TenderMutate,
                PermissionType::TenderQuery,
                PermissionType::TenderQuoteQuery,
            ]
        );

        // Unchanged since it was applied: nothing to do
        assert_eq!(
            reapply_tender_permission_map_if_changed(&connection).unwrap(),
            0
        );
        assert!(buffer.get_all().unwrap()[0].is_integrated);

        // A different map was applied last: the record is integrated again
        KeyValueStoreRepository::new(&connection)
            .set_string(
                KeyType::TenderPermissionMapApplied,
                Some("an earlier map".to_string()),
            )
            .unwrap();
        assert_eq!(
            reapply_tender_permission_map_if_changed(&connection).unwrap(),
            1
        );
    }

    #[test]
    fn the_fingerprint_names_every_entry() {
        assert_eq!(
            tender_permission_map_fingerprint(),
            "ManageTenders=[TenderQuery, TenderConfirm, TenderContractQuery];\
             CreateEditTenders=[TenderQuery, TenderMutate, TenderQuoteQuery];\
             EditDeleteQuotes=[TenderQuoteMutate]"
        );
    }
}
