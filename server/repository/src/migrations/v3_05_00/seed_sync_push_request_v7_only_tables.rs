// Seeds sync_request rows on remote sites that have already switched from sync v6 to v7,
// so the rows they wrote to v7-only tables before switching get pushed to central.
//
// The v6 push cursor moves past rows in v7-only tables without sending them, and the
// switch copies it to v7, so those rows were never sent: rows written while legacy
// central refused the switch, barcode proposals from the 3.4.0 migration, and stock
// relocations from 2.x (stamped by `stamp_stock_relocations_written_on_2x`). From 3.5.0
// the switch queues the same push itself (see `service::sync_v7::catch_up`); this covers
// the sites that switched before that.
//
// Only rows at or behind the push cursor the site switched at are pushed: everything
// after it went through the normal v7 push. The v6 push cursor is still in
// key_value_store, since nothing writes it once a site is on v7. The sync only pushes
// rows stamped with this site's id, so rows it received from central aren't sent back.
//
// Except the line tables, pushed whole: since switching, these sites' normal v7 push has
// sent every line added after the switch to a parent from before it ahead of its
// parent, so the line failed its foreign key on central and isn't retried. Pushed whole,
// it comes again in the same run as its parent. Central can't edit these tables, so
// re-sending a row overwrites nothing.
//
// Skipped on sites still on v6 (the switch will queue it), on sites with no v6 pull
// cursor (sites set up fresh on v7, and central), and on sites with no v6 push cursor,
// whose v7 push started from the beginning and so already sent everything.

use crate::{
    ChangelogCondition, ChangelogTableName, FilterBuilder,
    migrations::{helpers::seed_sync_push_request, *},
};
use diesel::{
    dsl::sql,
    prelude::*,
    sql_types::{Integer, Nullable, Text},
};

pub(crate) struct Migrate;

impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "seed_sync_push_request_v7_only_tables"
    }

    fn migrate(&self, connection: &StorageConnection) -> anyhow::Result<()> {
        if sync_version(connection)?.as_deref() != Some("V7") {
            return Ok(());
        }
        if !key_value_int(connection, "SYNC_PULL_CURSOR_V6")?.is_some_and(|c| c > 0) {
            return Ok(());
        }
        let Some(v6_push) = key_value_int(connection, "SYNC_PUSH_CURSOR_V6")?.filter(|c| *c > 0)
        else {
            return Ok(());
        };
        // The push cursor v7 started from at the switch: v6 cursors sit one past the last
        // row seen (`adjust_v6_cursor` in the service crate).
        let pushed_up_to = (v6_push - 1) as i64;

        for table in SITE_WRITTEN_V7_TABLES {
            let whole = ChangelogCondition::table_name::equal(table.clone());
            let filter = if PUSHED_WHOLE.contains(&table) {
                whole
            } else {
                ChangelogCondition::And(vec![
                    whole,
                    ChangelogCondition::cursor::lower_than_or_equal(pushed_up_to),
                ])
            };
            seed_sync_push_request(connection, table, filter)?;
        }

        Ok(())
    }
}

/// The v7-only tables sites write, as of 3.5.0, hard-coded rather than read off
/// `sync_style()` so later changes there don't alter what this migration does. Left out:
/// - `consumption_estimate`: only central writes it.
/// - `common_medicine`: new in 3.5.0, so these sites only wrote it after switching, and
///   the normal v7 push sends it.
const SITE_WRITTEN_V7_TABLES: [ChangelogTableName; 6] = [
    ChangelogTableName::StockRelocation,
    ChangelogTableName::StockRelocationLine,
    ChangelogTableName::PrescriptionRequest,
    ChangelogTableName::PrescriptionRequestLine,
    ChangelogTableName::BarcodeProposal,
    ChangelogTableName::TemperatureSummary,
];

/// Child tables whose parent can be from before the switch: pushed whole, see the
/// comment at the top.
const PUSHED_WHOLE: [ChangelogTableName; 2] = [
    ChangelogTableName::StockRelocationLine,
    ChangelogTableName::PrescriptionRequestLine,
];

// Keys are inline literals because on Postgres the id column is the `key_type` enum,
// which does not compare with a text bind parameter. A scalar subquery so a missing row
// reads as null rather than NotFound.
fn sync_version(connection: &StorageConnection) -> anyhow::Result<Option<String>> {
    Ok(diesel::select(sql::<Nullable<Text>>(
        "(SELECT value_string FROM key_value_store WHERE id = 'SETTINGS_SYNC_VERSION')",
    ))
    .get_result(connection.lock().connection())?)
}

fn key_value_int(connection: &StorageConnection, key: &'static str) -> anyhow::Result<Option<i32>> {
    Ok(diesel::select(sql::<Nullable<Integer>>(&format!(
        "(SELECT value_int FROM key_value_store WHERE id = '{key}')"
    )))
    .get_result(connection.lock().connection())?)
}

#[cfg(test)]
mod tests {
    use crate::{
        ChangelogCondition, ChangelogTableName, FilterBuilder,
        migrations::{v3_04_01::V3_04_01, v3_05_00::V3_05_00, *},
        test_db::*,
    };
    use diesel::{connection::SimpleConnection, prelude::*, sql_query, sql_types::Text};

    #[derive(QueryableByName, Debug)]
    struct Seeded {
        #[diesel(sql_type = Text)]
        description: String,
        #[diesel(sql_type = diesel::sql_types::Nullable<Text>)]
        pull_filter: Option<String>,
        #[diesel(sql_type = diesel::sql_types::Nullable<Text>)]
        push_filter: Option<String>,
    }

    /// The push requests seeded by migrating a site set up with `kv`
    async fn migrate_with_kv(db_name: &str, kv: &str) -> Vec<Seeded> {
        let SetupResult { connection, .. } = setup_test(SetupOption {
            db_name,
            version: Some(V3_04_01.version()),
            ..Default::default()
        })
        .await;
        // Start from a site that has never synced, then set up only what the test gives
        connection
            .lock()
            .connection()
            .batch_execute(
                "DELETE FROM key_value_store WHERE id IN ('SETTINGS_SYNC_VERSION', \
                 'SETTINGS_SYNC_SITE_ID', \
                 'SYNC_PULL_CURSOR_V6', 'SYNC_PUSH_CURSOR_V6', \
                 'SYNC_PULL_CURSOR_V7', 'SYNC_PUSH_CURSOR_V7');",
            )
            .unwrap();
        if !kv.is_empty() {
            connection.lock().connection().batch_execute(kv).unwrap();
        }

        migrate(
            &connection,
            Some(V3_05_00.version()),
            MigrationConfig::default(),
        )
        .unwrap();

        sql_query(
            "SELECT description, pull_filter, push_filter FROM sync_request \
             WHERE push_filter IS NOT NULL",
        )
        .load(connection.lock().connection())
        .unwrap()
    }

    const SWITCHED: &str = r#"
        INSERT INTO key_value_store (id, value_string) VALUES ('SETTINGS_SYNC_VERSION', 'V7');
        INSERT INTO key_value_store (id, value_int) VALUES ('SETTINGS_SYNC_SITE_ID', 100);
        INSERT INTO key_value_store (id, value_int) VALUES ('SYNC_PULL_CURSOR_V6', 101);
        INSERT INTO key_value_store (id, value_int) VALUES ('SYNC_PUSH_CURSOR_V6', 51);
        INSERT INTO key_value_store (id, value_int) VALUES ('SYNC_PULL_CURSOR_V7', 900);
        INSERT INTO key_value_store (id, value_int) VALUES ('SYNC_PUSH_CURSOR_V7', 800);
    "#;

    #[actix_rt::test]
    async fn migration_seed_sync_push_request_on_site_that_switched() {
        let seeded = migrate_with_kv("migration_seed_sync_push_request_switched", SWITCHED).await;

        assert_eq!(seeded.len(), 6);
        for table in [
            ChangelogTableName::StockRelocation,
            ChangelogTableName::StockRelocationLine,
            ChangelogTableName::PrescriptionRequest,
            ChangelogTableName::PrescriptionRequestLine,
            ChangelogTableName::BarcodeProposal,
            ChangelogTableName::TemperatureSummary,
        ] {
            let request = seeded
                .iter()
                .find(|s| s.description.contains(&format!("\"{table}\"")))
                .unwrap_or_else(|| panic!("no push request for {table}"));
            assert_eq!(request.pull_filter, None);
            // Up to the push cursor the site switched at, one before the v6 push cursor,
            // and line tables whole so a line comes with its parent
            let pushed = match table {
                ChangelogTableName::StockRelocationLine
                | ChangelogTableName::PrescriptionRequestLine => {
                    ChangelogCondition::table_name::equal(table.clone())
                }
                _ => ChangelogCondition::And(vec![
                    ChangelogCondition::table_name::equal(table.clone()),
                    ChangelogCondition::cursor::lower_than_or_equal(50),
                ]),
            };
            assert_eq!(
                request.push_filter.as_deref(),
                Some(serde_json::to_string(&pushed).unwrap().as_str())
            );
        }
    }

    #[actix_rt::test]
    async fn migration_seed_sync_push_request_skips_site_still_on_v6() {
        let seeded = migrate_with_kv(
            "migration_seed_sync_push_request_on_v6",
            r#"
            INSERT INTO key_value_store (id, value_string) VALUES ('SETTINGS_SYNC_VERSION', 'V5_V6');
            INSERT INTO key_value_store (id, value_int) VALUES ('SYNC_PULL_CURSOR_V6', 101);
            INSERT INTO key_value_store (id, value_int) VALUES ('SYNC_PUSH_CURSOR_V6', 51);
            "#,
        )
        .await;
        assert!(seeded.is_empty(), "the switch to v7 queues these itself");
    }

    #[actix_rt::test]
    async fn migration_seed_sync_push_request_skips_fresh_v7_site() {
        // Also central, which never pulls over v6
        let seeded = migrate_with_kv(
            "migration_seed_sync_push_request_fresh_v7",
            r#"
            INSERT INTO key_value_store (id, value_string) VALUES ('SETTINGS_SYNC_VERSION', 'V7');
            INSERT INTO key_value_store (id, value_int) VALUES ('SYNC_PUSH_CURSOR_V7', 900);
            "#,
        )
        .await;
        assert!(seeded.is_empty(), "its v7 push started from the beginning");
    }

    #[actix_rt::test]
    async fn migration_seed_sync_push_request_skips_site_without_v6_push_cursor() {
        let seeded = migrate_with_kv(
            "migration_seed_sync_push_request_no_v6_push",
            r#"
            INSERT INTO key_value_store (id, value_string) VALUES ('SETTINGS_SYNC_VERSION', 'V7');
            INSERT INTO key_value_store (id, value_int) VALUES ('SYNC_PULL_CURSOR_V6', 101);
            "#,
        )
        .await;
        assert!(seeded.is_empty(), "its v7 push started from the beginning");
    }
}
