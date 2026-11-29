// Catch-up for a site moving from sync v6 to v7.
//
// The move carries the v6 cursors over to v7 (see `try_upgrade_to_v7`), so v7 starts
// where v6 left off. Tables that travel over v7 only were never sent over v6, so their
// rows central wrote before the move (e.g. custom fields) would never reach the site.
//
// One sync_request per table pulls the whole table, not just the rows behind the cursor.
// The normal v7 sync runs before the catch-up, so a child row written after the move
// would otherwise arrive ahead of its parent from before it, fail its foreign key and
// never be retried. Pulled whole, each child comes in the same request as its parent,
// and integration order saves the parent first. Rows the normal sync already sent come
// again, which is cheap: central writes little in these tables, and at the move the
// catch-up runs on the very next sync. The table list is read off `sync_style()`, so a
// table added as v7-only later is covered too.
//
// Not covered: rows this site wrote to v7-only tables while on 3.x over v6. The v6 push
// cursor moves past them, so they never reach central. That only happens if legacy
// central refused the move for a while: a site upgrading from 2.x normally moves at the
// end of its first 3.x sync.

use chrono::NaiveDateTime;
use repository::{
    Authoring, ChangelogCondition, ChangelogTableName, Description, Distribution, FilterBuilder,
    SyncRequestFilter, SyncRequestRow,
};
use strum::IntoEnumIterator;

/// Changelog tables that only travel over v7: in neither the v5 nor the v6 transport.
fn v7_only_tables() -> impl Iterator<Item = ChangelogTableName> {
    ChangelogTableName::iter().filter(|table| {
        let transport = table.sync_style().transport;
        !transport.is_v5 && !transport.is_v6
    })
}

/// Central sends the table to some remote site.
fn is_pulled(table: &ChangelogTableName) -> bool {
    table
        .sync_style()
        .distribution
        .iter()
        .any(|distribution| *distribution != Distribution::NotDistributed)
}

/// A remote site may write the table and push it to central.
fn site_writes(table: &ChangelogTableName) -> bool {
    table.sync_style().authoring.iter().any(|authoring| {
        !matches!(
            authoring,
            Authoring::Central | Authoring::CentralForStore | Authoring::LegacyOnly
        )
    })
}

/// One sync_request per v7-only table central sends to sites, pulling the whole table.
/// For tables the site writes too, its own rows are left out: it already has them.
/// `site_id` is this site's, if it has one.
pub(crate) fn v7_only_catch_up_requests(
    site_id: Option<i32>,
    now: NaiveDateTime,
) -> Vec<SyncRequestRow> {
    v7_only_tables()
        .filter(is_pulled)
        .map(|table| {
            let table_name = ChangelogCondition::table_name::equal(table.clone());
            let pull_filter = match site_id {
                Some(site_id) if site_writes(&table) => ChangelogCondition::And(vec![
                    table_name,
                    ChangelogCondition::source_site_id::not_equal(site_id),
                ]),
                _ => table_name,
            };

            SyncRequestRow {
                id: util::uuid::uuid(),
                // Assigned by the sync_request_runner when it first picks the request up
                reference_id: None,
                description: Description::TableName {
                    table_name: table.to_string(),
                },
                pull_filter: Some(SyncRequestFilter(pull_filter)),
                push_filter: None,
                created_datetime: now,
                finished_datetime: None,
            }
        })
        .collect()
}

#[cfg(test)]
mod test {
    use super::*;

    const SITE_ID: i32 = 100;

    fn requests() -> Vec<SyncRequestRow> {
        v7_only_catch_up_requests(Some(SITE_ID), chrono::Utc::now().naive_utc())
    }

    fn pull_filter(request: &SyncRequestRow) -> serde_json::Value {
        serde_json::to_value(&request.pull_filter.as_ref().unwrap().0).unwrap()
    }

    fn request_for(table: ChangelogTableName) -> Option<SyncRequestRow> {
        requests().into_iter().find(|request| {
            request.description
                == Description::TableName {
                    table_name: table.to_string(),
                }
        })
    }

    #[test]
    fn pulls_central_only_v7_tables_whole() {
        for table in [
            ChangelogTableName::BundledItem,
            ChangelogTableName::CustomField,
            ChangelogTableName::CustomFieldOption,
            ChangelogTableName::CustomFieldScope,
        ] {
            let request = request_for(table.clone())
                .unwrap_or_else(|| panic!("no catch-up request for {table}"));
            assert_eq!(
                pull_filter(&request),
                serde_json::to_value(ChangelogCondition::table_name::equal(table.clone())).unwrap()
            );
            assert!(request.push_filter.is_none(), "{table} isn't pushed");
            assert_eq!(request.reference_id, None);
            assert_eq!(request.finished_datetime, None);
        }
    }

    #[test]
    fn pulls_site_authored_v7_tables_without_the_sites_own_rows() {
        for table in [
            ChangelogTableName::ConsumptionEstimate,
            ChangelogTableName::TemperatureSummary,
            ChangelogTableName::StockRelocation,
            ChangelogTableName::StockRelocationLine,
            ChangelogTableName::PrescriptionRequest,
            ChangelogTableName::PrescriptionRequestLine,
            ChangelogTableName::BarcodeProposal,
        ] {
            let request = request_for(table.clone())
                .unwrap_or_else(|| panic!("no catch-up request for {table}"));
            assert_eq!(
                pull_filter(&request),
                serde_json::to_value(ChangelogCondition::And(vec![
                    ChangelogCondition::table_name::equal(table.clone()),
                    ChangelogCondition::source_site_id::not_equal(SITE_ID),
                ]))
                .unwrap()
            );
            // Rows a site wrote while on 3.x over v6 aren't caught up: see the module comment
            assert!(request.push_filter.is_none(), "{table} isn't pushed");
        }
    }

    #[test]
    fn pulls_whole_tables_when_the_site_id_is_unknown() {
        let requests = v7_only_catch_up_requests(None, chrono::Utc::now().naive_utc());
        let relocation = requests
            .iter()
            .find(|request| {
                request.description
                    == Description::TableName {
                        table_name: ChangelogTableName::StockRelocation.to_string(),
                    }
            })
            .unwrap();
        assert_eq!(
            pull_filter(relocation),
            serde_json::to_value(ChangelogCondition::table_name::equal(
                ChangelogTableName::StockRelocation
            ))
            .unwrap()
        );
    }

    #[test]
    fn leaves_tables_sent_over_v5_or_v6_alone() {
        // Already on the site from v5/v6 sync, and their cursors carried over correctly.
        for table in [
            ChangelogTableName::Item,      // v5
            ChangelogTableName::Report,    // v6
            ChangelogTableName::Name,      // v5 + v6
            ChangelogTableName::Asset,     // v6, site-authored
            ChangelogTableName::StockLine, // v5, site-authored
            ChangelogTableName::SyncFileReference,
        ] {
            assert!(
                request_for(table.clone()).is_none(),
                "{table} isn't v7-only, so needs no catch-up"
            );
        }
    }

    #[test]
    fn one_request_per_table() {
        let requests = requests();
        let mut names: Vec<_> = requests
            .iter()
            .map(|request| format!("{:?}", request.description))
            .collect();
        names.sort();
        names.dedup();
        assert_eq!(names.len(), requests.len());
    }

    /// The move to v7 queues the catch-up together with the switch itself.
    #[actix_rt::test]
    async fn moving_to_v7_queues_the_catch_up() {
        use crate::{cursor_controller::CursorController, sync::synchroniser::switch_to_v7};
        use repository::{
            KeyType, KeyValueStoreRepository, SyncRequestCondition, SyncRequestRepository,
            SyncVersion, mock::MockDataInserts, test_db::setup_all,
        };

        let (_, connection, _, _) =
            setup_all("v7_catch_up_queued_on_move", MockDataInserts::none()).await;
        KeyValueStoreRepository::new(&connection)
            .set_i32(KeyType::SettingsSyncSiteId, Some(SITE_ID))
            .unwrap();
        // v6 cursors sit one past the last row seen
        CursorController::new(KeyType::SyncPullCursorV6)
            .update(&connection, 101)
            .unwrap();
        CursorController::new(KeyType::SyncPushCursorV6)
            .update(&connection, 51)
            .unwrap();

        switch_to_v7(&connection, "https://central".to_string()).unwrap();

        assert_eq!(
            SyncVersion::get(&connection, false).unwrap(),
            SyncVersion::V7
        );
        let queued = SyncRequestRepository::new(&connection)
            .query(SyncRequestCondition::FinishedDatetime::is_null())
            .unwrap();
        let filters = |requests: Vec<SyncRequestRow>| {
            let mut filters: Vec<_> = requests
                .iter()
                .map(|request| (format!("{:?}", request.description), pull_filter(request)))
                .collect();
            filters.sort_by(|a, b| a.0.cmp(&b.0));
            filters
        };
        // Including the site's own id, read from key_value_store
        assert_eq!(filters(queued), filters(requests()));
        // The v6 cursors carry over, less one
        assert_eq!(
            CursorController::new(KeyType::SyncPullCursorV7)
                .get(&connection)
                .unwrap(),
            100
        );
        assert_eq!(
            CursorController::new(KeyType::SyncPushCursorV7)
                .get(&connection)
                .unwrap(),
            50
        );
    }

    /// Run the queued filters through central's filter for the site, the way the sync
    /// does, and check which rows they actually pull: what central wrote in v7-only
    /// tables, including children written after the move to a parent from before it
    /// (the main sync sent those ahead of their parent), but not the site's own rows.
    #[actix_rt::test]
    async fn catch_up_pulls_what_the_move_missed() {
        use repository::{
            ChangelogFilter, ChangelogRepository, ConsumptionEstimateRow,
            ConsumptionEstimateRowRepository, CursorAndLimit, CustomFieldOptionRow,
            CustomFieldOptionRowRepository, CustomFieldRow, CustomFieldRowRepository, KeyType,
            KeyValueStoreRepository, StockRelocationLineRow, StockRelocationLineRowRepository,
            StockRelocationRow, StockRelocationRowRepository, mock::MockDataInserts,
            test_db::setup_all,
        };

        const CENTRAL_SITE_ID: i32 = 1;
        // SITE_ID is mock_store_a's site

        let (_, connection, _, _) = setup_all(
            "v7_catch_up_pulls_what_the_move_missed",
            MockDataInserts::none()
                .units()
                .items()
                .names()
                .stores()
                .locations()
                .stock_lines(),
        )
        .await;

        // Changelog rows are stamped with the site id from key_value_store
        let write_as = |site_id: i32| {
            KeyValueStoreRepository::new(&connection)
                .set_i32(KeyType::SettingsSyncSiteId, Some(site_id))
                .unwrap()
        };
        let custom_field = |id: &str| {
            write_as(CENTRAL_SITE_ID);
            CustomFieldRowRepository::new(&connection)
                .upsert_one(&CustomFieldRow {
                    id: id.to_string(),
                    key: id.to_string(),
                    ..Default::default()
                })
                .unwrap();
        };
        let stock_relocation = |id: &str| {
            write_as(SITE_ID);
            StockRelocationRowRepository::new(&connection)
                .upsert_one(&StockRelocationRow {
                    id: id.to_string(),
                    store_id: "store_a".to_string(),
                    ..Default::default()
                })
                .unwrap();
        };

        let custom_field_option = |id: &str, custom_field_id: &str| {
            write_as(CENTRAL_SITE_ID);
            CustomFieldOptionRowRepository::new(&connection)
                .upsert_one(&CustomFieldOptionRow {
                    id: id.to_string(),
                    custom_field_id: custom_field_id.to_string(),
                    key: id.to_string(),
                    ..Default::default()
                })
                .unwrap();
        };
        let stock_relocation_line = |id: &str, stock_relocation_id: &str| {
            write_as(SITE_ID);
            StockRelocationLineRowRepository::new(&connection)
                .upsert_one(&StockRelocationLineRow {
                    id: id.to_string(),
                    stock_relocation_id: stock_relocation_id.to_string(),
                    stock_line_id: "item_a_line_a".to_string(),
                    ..Default::default()
                })
                .unwrap();
        };

        let consumption_estimate = |id: &str| {
            write_as(CENTRAL_SITE_ID);
            ConsumptionEstimateRowRepository::new(&connection)
                .upsert_one(&ConsumptionEstimateRow {
                    id: id.to_string(),
                    store_id: "store_a".to_string(),
                    item_id: "item_a".to_string(),
                    ..Default::default()
                })
                .unwrap();
        };

        custom_field("custom_field_before_move");
        stock_relocation("relocation_before_move");
        // The move
        custom_field_option("option_after_move", "custom_field_before_move");
        consumption_estimate("estimate_after_move");
        stock_relocation_line("line_after_move", "relocation_before_move");

        let requested = v7_only_catch_up_requests(Some(SITE_ID), chrono::Utc::now().naive_utc())
            .into_iter()
            .map(|request| request.pull_filter.unwrap().0)
            .collect();
        let mut pulled: Vec<String> = ChangelogRepository::new(&connection)
            .query(
                ChangelogCondition::And(vec![
                    ChangelogFilter::all_data_for_site(SITE_ID, true, None),
                    ChangelogCondition::Or(requested),
                ]),
                CursorAndLimit {
                    cursor: 0,
                    limit: 1000,
                },
            )
            .unwrap()
            .rows
            .into_iter()
            .map(|row| row.record_id)
            .collect();
        pulled.sort();

        // Central's rows, from before and after the move, and none of the site's own
        assert_eq!(
            pulled,
            vec![
                "custom_field_before_move".to_string(),
                "estimate_after_move".to_string(),
                "option_after_move".to_string(),
            ]
        );
    }
}
