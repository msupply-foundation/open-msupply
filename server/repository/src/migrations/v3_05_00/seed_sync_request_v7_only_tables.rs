// Seeds sync_request rows on remote sites that have already moved from sync v6 to v7,
// so the rows of v7-only tables they missed in the move get pulled.
//
// The move carries the v6 cursors over to v7, so v7 starts where v6 left off. Tables
// that only travel over v7 were never sent over v6, so central's rows behind the pull
// cursor (e.g. custom fields) never reached the site. From 3.5.0 the move queues the
// same catch-up itself (see `service::sync_v7::catch_up`); this covers the sites that
// moved before that.
//
// Each table is pulled whole, not just the rows from before the move. Since moving,
// these sites' normal v7 sync has sent every child row written after the move (e.g. a
// new option on an existing custom field) ahead of a parent from before it, so the child
// failed its foreign key and isn't retried. Pulled whole, it comes again with its parent.
// The site's own rows are left out: it already has them. Central writes little in these
// tables, so even a site that moved a while ago pulls few rows.
//
// Skipped on sites still on v6 (the move will queue it), and on sites with no v6 pull
// cursor: sites set up fresh on v7, whose initial sync sent everything, and central,
// which never pulls over v6 (it can still have a sync version of V7 stored).

use crate::{
    ChangelogCondition, ChangelogTableName, FilterBuilder,
    migrations::{helpers::seed_sync_request, *},
};
use diesel::{
    dsl::sql,
    prelude::*,
    sql_types::{Integer, Nullable, Text},
};

pub(crate) struct Migrate;

impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "seed_sync_request_v7_only_tables"
    }

    fn migrate(&self, connection: &StorageConnection) -> anyhow::Result<()> {
        if sync_version(connection)?.as_deref() != Some("V7") {
            return Ok(());
        }
        // The v6 pull cursor is still in key_value_store, since nothing writes it once a
        // site is on v7. Only a site that pulled over v6 has one.
        if !key_value_int(connection, "SYNC_PULL_CURSOR_V6")?.is_some_and(|c| c > 0) {
            return Ok(());
        }
        let site_id = key_value_int(connection, "SETTINGS_SYNC_SITE_ID")?;

        for table in CENTRAL_ONLY_V7_TABLES {
            let whole = ChangelogCondition::table_name::equal(table.clone());
            seed_sync_request(connection, table, whole)?;
        }
        for table in SITE_AUTHORED_V7_TABLES {
            let whole = ChangelogCondition::table_name::equal(table.clone());
            let filter = match site_id {
                Some(site_id) => ChangelogCondition::And(vec![
                    whole,
                    ChangelogCondition::source_site_id::not_equal(site_id),
                ]),
                None => whole,
            };
            seed_sync_request(connection, table, filter)?;
        }

        Ok(())
    }
}

/// The v7-only tables as of 3.5.0, hard-coded rather than read off `sync_style()` so
/// later changes there don't alter what this migration does. A table that becomes
/// v7-only later has nothing to catch up on these sites: all its rows are written
/// after they moved, so the normal v7 sync sends them.
///
/// Central writes these and sends them to sites.
const CENTRAL_ONLY_V7_TABLES: [ChangelogTableName; 4] = [
    ChangelogTableName::BundledItem,
    ChangelogTableName::CustomField,
    ChangelogTableName::CustomFieldOption,
    ChangelogTableName::CustomFieldScope,
];

/// Sites write these too, so only the rows central wrote are pulled.
const SITE_AUTHORED_V7_TABLES: [ChangelogTableName; 7] = [
    ChangelogTableName::ConsumptionEstimate,
    ChangelogTableName::TemperatureSummary,
    ChangelogTableName::StockRelocation,
    ChangelogTableName::StockRelocationLine,
    ChangelogTableName::PrescriptionRequest,
    ChangelogTableName::PrescriptionRequestLine,
    ChangelogTableName::BarcodeProposal,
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

        sql_query("SELECT description, pull_filter, push_filter FROM sync_request")
            .load(connection.lock().connection())
            .unwrap()
    }

    fn find<'a>(seeded: &'a [Seeded], table: &str) -> &'a Seeded {
        seeded
            .iter()
            .find(|s| s.description.contains(&format!("\"{table}\"")))
            .unwrap_or_else(|| panic!("no sync_request for {table}"))
    }

    fn whole(table: ChangelogTableName) -> String {
        serde_json::to_string(&ChangelogCondition::table_name::equal(table)).unwrap()
    }

    #[actix_rt::test]
    async fn migration_seed_sync_request_v7_only_tables_on_site_that_moved() {
        let seeded = migrate_with_kv(
            "migration_seed_sync_request_v7_only_tables_moved",
            r#"
            INSERT INTO key_value_store (id, value_string) VALUES ('SETTINGS_SYNC_VERSION', 'V7');
            INSERT INTO key_value_store (id, value_int) VALUES ('SETTINGS_SYNC_SITE_ID', 100);
            INSERT INTO key_value_store (id, value_int) VALUES ('SYNC_PULL_CURSOR_V6', 101);
            INSERT INTO key_value_store (id, value_int) VALUES ('SYNC_PUSH_CURSOR_V6', 51);
            INSERT INTO key_value_store (id, value_int) VALUES ('SYNC_PULL_CURSOR_V7', 900);
            INSERT INTO key_value_store (id, value_int) VALUES ('SYNC_PUSH_CURSOR_V7', 800);
            "#,
        )
        .await;

        assert_eq!(seeded.len(), 11);
        assert!(seeded.iter().all(|s| s.push_filter.is_none()));

        // Central's tables: pulled whole
        for table in [
            ChangelogTableName::BundledItem,
            ChangelogTableName::CustomField,
            ChangelogTableName::CustomFieldOption,
        ] {
            let request = find(&seeded, &table.to_string());
            assert_eq!(
                request.pull_filter.as_deref(),
                Some(whole(table.clone()).as_str())
            );
        }

        // Tables the site writes too: pulled whole, less the site's own rows
        for table in [
            ChangelogTableName::ConsumptionEstimate,
            ChangelogTableName::StockRelocationLine,
        ] {
            let request = find(&seeded, &table.to_string());
            let expected = serde_json::to_string(&ChangelogCondition::And(vec![
                ChangelogCondition::table_name::equal(table.clone()),
                ChangelogCondition::source_site_id::not_equal(100),
            ]))
            .unwrap();
            assert_eq!(request.pull_filter.as_deref(), Some(expected.as_str()));
        }
    }

    #[actix_rt::test]
    async fn migration_seed_sync_request_v7_only_tables_skips_site_still_on_v6() {
        let seeded = migrate_with_kv(
            "migration_seed_sync_request_v7_only_tables_on_v6",
            r#"
            INSERT INTO key_value_store (id, value_string) VALUES ('SETTINGS_SYNC_VERSION', 'V5_V6');
            INSERT INTO key_value_store (id, value_int) VALUES ('SYNC_PULL_CURSOR_V6', 101);
            INSERT INTO key_value_store (id, value_int) VALUES ('SYNC_PUSH_CURSOR_V6', 51);
            "#,
        )
        .await;
        assert!(seeded.is_empty(), "the move to v7 queues these itself");
    }

    #[actix_rt::test]
    async fn migration_seed_sync_request_v7_only_tables_skips_fresh_v7_site() {
        let seeded = migrate_with_kv(
            "migration_seed_sync_request_v7_only_tables_fresh_v7",
            r#"
            INSERT INTO key_value_store (id, value_string) VALUES ('SETTINGS_SYNC_VERSION', 'V7');
            INSERT INTO key_value_store (id, value_int) VALUES ('SYNC_PULL_CURSOR_V7', 900);
            "#,
        )
        .await;
        assert!(seeded.is_empty(), "initial v7 sync already sent everything");
    }

    #[actix_rt::test]
    async fn migration_seed_sync_request_v7_only_tables_skips_fresh_install() {
        let seeded = migrate_with_kv("migration_seed_sync_request_v7_only_tables_fresh", "").await;
        assert!(seeded.is_empty());
    }
}
