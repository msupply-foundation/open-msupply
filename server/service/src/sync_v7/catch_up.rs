// Catch-up for a site moving from sync v6 to v7.
//
// The move carries the v6 cursors over to v7 (see `try_upgrade_to_v7`), so v7 starts
// where v6 left off. Tables that travel over v7 only were never sent over v6, so their
// rows behind those cursors would never be sent at all:
//   - pull: rows central wrote before the move (e.g. custom fields), and
//   - push: rows this site wrote while still on v6 (e.g. stock relocations), because the
//     v6 push cursor moves past every changelog row, not just the v6 tables it sends.
//     Rare: a site upgrading from 2.x normally moves at the end of its first 3.x sync,
//     so this only finds anything if legacy central refused the move for a while.
//
// One sync_request per table re-sends the whole table, not just the rows behind the
// cursors. The normal v7 sync runs before the catch-up, so a child row written after the
// move would otherwise arrive ahead of its parent from before it, fail its foreign key
// and never be retried. Sent whole, each child comes in the same request as its parent,
// and integration order saves the parent first. Rows the normal sync already sent are
// sent again, which is cheap: these tables are small, and at the move the catch-up runs
// on the very next sync. The table list is read off `sync_style()`, so a table added as
// v7-only later is covered too.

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
fn is_pushed(table: &ChangelogTableName) -> bool {
    table.sync_style().authoring.iter().any(|authoring| {
        !matches!(
            authoring,
            Authoring::Central | Authoring::CentralForStore | Authoring::LegacyOnly
        )
    })
}

/// One sync_request per v7-only table, re-sending the whole table.
pub(crate) fn v7_only_catch_up_requests(now: NaiveDateTime) -> Vec<SyncRequestRow> {
    v7_only_tables()
        .filter_map(|table| {
            let whole = || SyncRequestFilter(ChangelogCondition::table_name::equal(table.clone()));
            let pull_filter = is_pulled(&table).then(whole);
            let push_filter = is_pushed(&table).then(whole);
            if pull_filter.is_none() && push_filter.is_none() {
                return None;
            }

            Some(SyncRequestRow {
                id: util::uuid::uuid(),
                // Assigned by the sync_request_runner when it first picks the request up
                reference_id: None,
                description: Description::TableName {
                    table_name: table.to_string(),
                },
                pull_filter,
                push_filter,
                created_datetime: now,
                finished_datetime: None,
            })
        })
        .collect()
}

#[cfg(test)]
mod test {
    use super::*;

    fn requests() -> Vec<SyncRequestRow> {
        v7_only_catch_up_requests(chrono::Utc::now().naive_utc())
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
    fn catches_up_central_only_v7_tables_on_pull_only() {
        for table in [
            ChangelogTableName::BundledItem,
            ChangelogTableName::CustomField,
            ChangelogTableName::CustomFieldOption,
            ChangelogTableName::CustomFieldScope,
        ] {
            let request = request_for(table.clone())
                .unwrap_or_else(|| panic!("no catch-up request for {table}"));
            assert!(request.pull_filter.is_some(), "{table} should be pulled");
            assert!(request.push_filter.is_none(), "{table} is central's alone");
            assert_eq!(request.reference_id, None);
            assert_eq!(request.finished_datetime, None);
        }
    }

    #[test]
    fn catches_up_site_authored_v7_tables_on_push_too() {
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
            assert!(request.pull_filter.is_some(), "{table} should be pulled");
            assert!(request.push_filter.is_some(), "{table} should be pushed");
        }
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

    #[test]
    fn sends_each_table_whole() {
        let request = request_for(ChangelogTableName::StockRelocation).unwrap();
        let whole = serde_json::to_value(ChangelogCondition::table_name::equal(
            ChangelogTableName::StockRelocation,
        ))
        .unwrap();
        assert_eq!(
            serde_json::to_value(&request.pull_filter.unwrap().0).unwrap(),
            whole
        );
        assert_eq!(
            serde_json::to_value(&request.push_filter.unwrap().0).unwrap(),
            whole
        );
    }

    /// The move to v7 queues the catch-up together with the switch itself.
    #[actix_rt::test]
    async fn moving_to_v7_queues_the_catch_up() {
        use crate::{cursor_controller::CursorController, sync::synchroniser::switch_to_v7};
        use repository::{
            KeyType, SyncRequestCondition, SyncRequestRepository, SyncVersion,
            mock::MockDataInserts, test_db::setup_all,
        };

        let (_, connection, _, _) =
            setup_all("v7_catch_up_queued_on_move", MockDataInserts::none()).await;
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
        assert_eq!(queued.len(), requests().len());

        let custom_field = queued
            .iter()
            .find(|request| {
                request.description
                    == Description::TableName {
                        table_name: ChangelogTableName::CustomField.to_string(),
                    }
            })
            .unwrap();
        let expected = serde_json::to_value(ChangelogCondition::table_name::equal(
            ChangelogTableName::CustomField,
        ))
        .unwrap();
        assert_eq!(
            serde_json::to_value(&custom_field.pull_filter.as_ref().unwrap().0).unwrap(),
            expected
        );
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

    /// Run the queued filters the way the sync does (central's filter for the site on
    /// pull, the site's own edits on push) and check which rows they actually send: the
    /// rows from before the move that v6 never sent, and children written after the move
    /// to a parent from before it, which the main sync sent ahead of their parent.
    #[actix_rt::test]
    async fn catch_up_sends_what_the_move_missed() {
        use repository::{
            ChangelogFilter, ChangelogRepository, CursorAndLimit, CustomFieldOptionRow,
            CustomFieldOptionRowRepository, CustomFieldRow, CustomFieldRowRepository, KeyType,
            KeyValueStoreRepository, StockRelocationLineRow, StockRelocationLineRowRepository,
            StockRelocationRow, StockRelocationRowRepository, mock::MockDataInserts,
            test_db::setup_all,
        };

        const CENTRAL_SITE_ID: i32 = 1;
        // mock_store_a's site
        const SITE_ID: i32 = 100;

        let (_, connection, _, _) = setup_all(
            "v7_catch_up_sends_rows_from_before_the_move",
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

        custom_field("custom_field_before_move");
        stock_relocation("relocation_before_move");
        custom_field_option("option_after_move", "custom_field_before_move");
        stock_relocation_line("line_after_move", "relocation_before_move");

        let requests = v7_only_catch_up_requests(chrono::Utc::now().naive_utc());
        let sent = |site_filter: ChangelogCondition::Inner,
                    side: fn(&SyncRequestRow) -> &Option<SyncRequestFilter>| {
            let requested = requests
                .iter()
                .filter_map(|request| side(request).as_ref().map(|filter| filter.0.clone()))
                .collect();
            let mut ids: Vec<String> = ChangelogRepository::new(&connection)
                .query(
                    ChangelogCondition::And(vec![site_filter, ChangelogCondition::Or(requested)]),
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
            ids.sort();
            ids
        };

        let pulled = sent(
            ChangelogFilter::all_data_for_site(SITE_ID, true, None),
            |r| &r.pull_filter,
        );
        assert!(pulled.contains(&"custom_field_before_move".to_string()));
        assert!(pulled.contains(&"option_after_move".to_string()));

        let pushed = sent(ChangelogFilter::all_data_edited_on_site(SITE_ID), |r| {
            &r.push_filter
        });
        assert_eq!(
            pushed,
            vec![
                "line_after_move".to_string(),
                "relocation_before_move".to_string()
            ]
        );
    }
}
