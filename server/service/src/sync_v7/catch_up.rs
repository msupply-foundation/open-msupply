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
// The same request also pushes the rows this site wrote to the table before the move:
// the v6 push cursor moves past them without sending them, and is then copied to v7.
// That covers rows written while legacy central refused the move, which can last weeks
// while the site's stores are migrated, and rows a migration wrote before the first
// sync (barcode proposals in 3.4.0, stock relocations from 2.x stamped in 3.5.0). The
// push stops at the push cursor the site moved at: everything after it goes through the
// normal v7 push, so it isn't sent twice.
//
// Except child tables, pushed whole for the same reason as the pull: the normal v7 push
// runs before the catch-up, so a line added after the move to a parent from before it
// reaches central first, fails its foreign key and isn't retried. Pushed whole, the line
// comes again in the same run as its parent. Central can't edit these tables, so
// re-sending a row overwrites nothing.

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

/// Child tables a site writes whose parent can be from before the move: pushed whole,
/// see the module comment. A new v7-only child table a site writes belongs here too.
const PUSHED_WHOLE: [ChangelogTableName; 2] = [
    ChangelogTableName::StockRelocationLine,
    ChangelogTableName::PrescriptionRequestLine,
];

/// One sync_request per v7-only table central sends to sites or sites write.
/// - Pull: the whole table. For tables the site writes too, its own rows are left out:
///   it already has them.
/// - Push, for tables the site writes: its rows up to `push_cursor`, the v7 push cursor
///   the move sets, or the whole table for `PUSHED_WHOLE`. The sync only pushes rows
///   stamped with this site's id.
///
/// `site_id` is this site's, if it has one.
pub(crate) fn v7_only_catch_up_requests(
    site_id: Option<i32>,
    push_cursor: u64,
    now: NaiveDateTime,
) -> Vec<SyncRequestRow> {
    v7_only_tables()
        .filter(|table| is_pulled(table) || site_writes(table))
        .map(|table| {
            let table_name = ChangelogCondition::table_name::equal(table.clone());
            let pull_filter = is_pulled(&table).then(|| match site_id {
                Some(site_id) if site_writes(&table) => ChangelogCondition::And(vec![
                    table_name.clone(),
                    ChangelogCondition::source_site_id::not_equal(site_id),
                ]),
                _ => table_name.clone(),
            });
            let push_filter = site_writes(&table).then(|| {
                if PUSHED_WHOLE.contains(&table) {
                    return table_name.clone();
                }
                ChangelogCondition::And(vec![
                    table_name.clone(),
                    ChangelogCondition::cursor::lower_than_or_equal(push_cursor as i64),
                ])
            });

            SyncRequestRow {
                id: util::uuid::uuid(),
                // Assigned by the sync_request_runner when it first picks the request up
                reference_id: None,
                description: Description::TableName {
                    table_name: table.to_string(),
                },
                pull_filter: pull_filter.map(SyncRequestFilter),
                push_filter: push_filter.map(SyncRequestFilter),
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
    const PUSH_CURSOR: u64 = 50;

    fn requests() -> Vec<SyncRequestRow> {
        v7_only_catch_up_requests(Some(SITE_ID), PUSH_CURSOR, chrono::Utc::now().naive_utc())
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
            // The site's own rows from before the move are pushed, up to the push cursor,
            // and child tables whole so a line comes with its parent
            let pushed = match table {
                ChangelogTableName::StockRelocationLine
                | ChangelogTableName::PrescriptionRequestLine => {
                    ChangelogCondition::table_name::equal(table.clone())
                }
                _ => ChangelogCondition::And(vec![
                    ChangelogCondition::table_name::equal(table.clone()),
                    ChangelogCondition::cursor::lower_than_or_equal(PUSH_CURSOR as i64),
                ]),
            };
            assert_eq!(
                serde_json::to_value(&request.push_filter.as_ref().unwrap().0).unwrap(),
                serde_json::to_value(pushed).unwrap()
            );
        }
    }

    #[test]
    fn pulls_whole_tables_when_the_site_id_is_unknown() {
        let requests = v7_only_catch_up_requests(None, PUSH_CURSOR, chrono::Utc::now().naive_utc());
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
                .map(|request| {
                    (
                        format!("{:?}", request.description),
                        pull_filter(request),
                        request
                            .push_filter
                            .as_ref()
                            .map(|filter| serde_json::to_value(&filter.0).unwrap()),
                    )
                })
                .collect();
            filters.sort_by(|a, b| a.0.cmp(&b.0));
            filters
        };
        // Including the site's own id, read from key_value_store, and pushing up to the
        // carried-over push cursor (PUSH_CURSOR)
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

        let requested =
            v7_only_catch_up_requests(Some(SITE_ID), PUSH_CURSOR, chrono::Utc::now().naive_utc())
                .into_iter()
                .filter_map(|request| request.pull_filter.map(|filter| filter.0))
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

    /// Run the queued push filters through the sync's own filter for what this site
    /// pushes, and check which rows they send: the site's rows from before the move, and
    /// every stock relocation line, including one added after the move to a relocation
    /// from before it (the normal v7 push sent it ahead of its parent). Not other rows
    /// written after the move (the normal v7 push sends those) or rows the site received
    /// from central.
    #[actix_rt::test]
    async fn catch_up_pushes_what_the_move_missed() {
        use repository::{
            ChangelogFilter, ChangelogRepository, CursorAndLimit, KeyType, KeyValueStoreRepository,
            StockRelocationLineRow, StockRelocationLineRowRepository, StockRelocationRow,
            StockRelocationRowRepository, mock::MockDataInserts, test_db::setup_all,
        };

        const CENTRAL_SITE_ID: i32 = 1;
        // SITE_ID is mock_store_a's site

        let (_, connection, _, _) = setup_all(
            "v7_catch_up_pushes_what_the_move_missed",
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
        let stock_relocation = |id: &str, site_id: i32| {
            write_as(site_id);
            StockRelocationRowRepository::new(&connection)
                .upsert_one(&StockRelocationRow {
                    id: id.to_string(),
                    store_id: "store_a".to_string(),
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

        stock_relocation("relocation_before_move", SITE_ID);
        stock_relocation_line("line_before_move", "relocation_before_move");
        // Received from central, so stamped with central's id
        stock_relocation("relocation_from_central", CENTRAL_SITE_ID);
        // The move: the push cursor it sets is the last row so far
        let push_cursor = ChangelogRepository::new(&connection).max_cursor().unwrap();
        stock_relocation("relocation_after_move", SITE_ID);
        stock_relocation_line("line_after_move", "relocation_before_move");
        write_as(SITE_ID);

        let requested =
            v7_only_catch_up_requests(Some(SITE_ID), push_cursor, chrono::Utc::now().naive_utc())
                .into_iter()
                .filter_map(|request| request.push_filter.map(|filter| filter.0))
                .collect();
        let mut pushed: Vec<String> = ChangelogRepository::new(&connection)
            .query(
                ChangelogCondition::And(vec![
                    ChangelogFilter::all_data_edited_on_site(SITE_ID),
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
        pushed.sort();

        assert_eq!(
            pushed,
            vec![
                "line_after_move".to_string(),
                "line_before_move".to_string(),
                "relocation_before_move".to_string(),
            ]
        );
    }
}
