// Seeds sync_request rows on remote sites that have already moved from sync v6 to v7,
// so the rows of v7-only tables they missed in the move get sent.
//
// The move carries the v6 cursors over to v7, so v7 starts where v6 left off. Tables
// that only travel over v7 were never sent over v6, so their rows behind those cursors
// were never sent at all: central's rows (e.g. custom fields) never reached the site,
// and the site's own rows written while on v6 (e.g. stock relocations) never reached
// central (rare: only if legacy central refused the move for a while). From 3.5.0 the move queues the same catch-up itself (see
// `service::sync_v7::catch_up`); this covers the sites that moved before that.
//
// Only rows at or behind the cursors the site moved at are re-sent: everything after
// them went through the normal v7 sync. The v6 cursors are still in key_value_store,
// since nothing writes them once a site is on v7.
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
        let Some(v6_pull) = cursor(connection, "SYNC_PULL_CURSOR_V6")?.filter(|c| *c > 0) else {
            return Ok(());
        };
        let v6_push = cursor(connection, "SYNC_PUSH_CURSOR_V6")?.unwrap_or(0);

        // The cursors v7 started from on the move: v6 cursors sit one past the last row
        // seen (`adjust_v6_cursor` in the service crate).
        let pulled_up_to = (v6_pull - 1) as i64;
        let pushed_up_to = (v6_push.max(1) - 1) as i64;
        let up_to = |table: ChangelogTableName, cursor: i64| {
            ChangelogCondition::And(vec![
                ChangelogCondition::table_name::equal(table),
                ChangelogCondition::cursor::lower_than_or_equal(cursor),
            ])
        };

        for table in CENTRAL_ONLY_V7_TABLES {
            seed_sync_request(
                connection,
                table.clone(),
                Some(up_to(table.clone(), pulled_up_to)),
                None,
            )?;
        }
        for table in SITE_AUTHORED_V7_TABLES {
            seed_sync_request(
                connection,
                table.clone(),
                Some(up_to(table.clone(), pulled_up_to)),
                Some(up_to(table.clone(), pushed_up_to)),
            )?;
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
const CENTRAL_ONLY_V7_TABLES: [ChangelogTableName; 3] = [
    ChangelogTableName::CustomField,
    ChangelogTableName::CustomFieldOption,
    ChangelogTableName::CustomFieldScope,
];

/// Sites write these too, so they are pushed as well as pulled.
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

fn cursor(connection: &StorageConnection, key: &'static str) -> anyhow::Result<Option<i32>> {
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

    fn up_to(table: ChangelogTableName, cursor: i64) -> String {
        serde_json::to_string(&ChangelogCondition::And(vec![
            ChangelogCondition::table_name::equal(table),
            ChangelogCondition::cursor::lower_than_or_equal(cursor),
        ]))
        .unwrap()
    }

    #[actix_rt::test]
    async fn migration_seed_sync_request_v7_only_tables_on_site_that_moved() {
        let seeded = migrate_with_kv(
            "migration_seed_sync_request_v7_only_tables_moved",
            r#"
            INSERT INTO key_value_store (id, value_string) VALUES ('SETTINGS_SYNC_VERSION', 'V7');
            INSERT INTO key_value_store (id, value_int) VALUES ('SYNC_PULL_CURSOR_V6', 101);
            INSERT INTO key_value_store (id, value_int) VALUES ('SYNC_PUSH_CURSOR_V6', 51);
            INSERT INTO key_value_store (id, value_int) VALUES ('SYNC_PULL_CURSOR_V7', 900);
            INSERT INTO key_value_store (id, value_int) VALUES ('SYNC_PUSH_CURSOR_V7', 800);
            "#,
        )
        .await;

        assert_eq!(seeded.len(), 10);

        // Central's custom fields: pulled up to the cursor the site moved at, not pushed
        let custom_field = find(&seeded, "custom_field");
        assert_eq!(
            custom_field.pull_filter.as_deref(),
            Some(up_to(ChangelogTableName::CustomField, 100).as_str())
        );
        assert_eq!(custom_field.push_filter, None);

        // Site-authored rows: pushed up to the site's own cursor at the move too
        let relocation = find(&seeded, "stock_relocation");
        assert_eq!(
            relocation.pull_filter.as_deref(),
            Some(up_to(ChangelogTableName::StockRelocation, 100).as_str())
        );
        assert_eq!(
            relocation.push_filter.as_deref(),
            Some(up_to(ChangelogTableName::StockRelocation, 50).as_str())
        );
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
