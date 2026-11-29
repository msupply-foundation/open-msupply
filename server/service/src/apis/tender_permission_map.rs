//! Which legacy mSupply (4D) store permissions give which tender permissions.
//!
//! This is the whole of the 4D mapping for tenders: `permissions_to_domain` reads it whenever a
//! user's 4D permissions are converted (the `user_store` sync translator and a V5/V6 online
//! login). On a server whose users come from 4D, nothing else gives a tender permission; a
//! standalone central gives its setup admin every permission, and its central data import can
//! give any. Each permission it gives is the real one that every check in the server and front
//! end reads.
//!
//! A change to the table reaches existing users only when their 4D permissions are converted
//! again, so it needs a migration fragment like
//! `v3_05_00::reintegrate_user_store_for_tender_permissions` (in `repository`), under a new
//! identifier, which integrates 4D's `user_store` records again on the central server. Without
//! one, a user gets the change only when someone next changes their permissions in 4D.
//!
//! The table follows the proposal in spec/procurement/data.md § Permissions, with "Confirm
//! tenders" and "See commercially sensitive contracts" on "Manage tenders" (45): 4D checks 45
//! nowhere, so a site can give it to approvers and staff cleared for contracts without changing
//! anything else they can do in 4D.
//!
//! TO-DO: when product and the 4D team agree the tender permissions (#1843), update the table to
//! match, and move "Confirm tenders" and "See commercially sensitive contracts" to the new 4D
//! store permissions once a 4D release adds them.

use repository::PermissionType;

use super::permissions::Permissions;

/// A change here needs a migration fragment too, or existing users keep their old tender
/// permissions (see the module doc).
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
}
