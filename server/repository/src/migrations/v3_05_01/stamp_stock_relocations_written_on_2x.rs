// Stamps the site's id on its stock relocation changelog rows from 2.x, which have none,
// so the push after the switch to v7 sends them (#1192). All of them, since lines pushed
// over v6 never integrated on central. Only on sites with a v6 push cursor (2.x remotes).

use crate::{StorageConnection, migrations::*};

pub(crate) struct Migrate;

impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "stamp_stock_relocations_written_on_2x"
    }

    fn migrate(&self, connection: &StorageConnection) -> anyhow::Result<()> {
        // Inline names: on Postgres these columns are enums. No site id stamps nothing.
        sql!(
            connection,
            r#"
                UPDATE changelog
                SET source_site_id = (SELECT value_int FROM key_value_store WHERE id = 'SETTINGS_SYNC_SITE_ID')
                WHERE table_name IN ('stock_relocation', 'stock_relocation_line')
                    AND source_site_id IS NULL
                    AND is_sync_update = FALSE
                    AND store_id IN (
                        SELECT id FROM store
                        WHERE site_id = (SELECT value_int FROM key_value_store WHERE id = 'SETTINGS_SYNC_SITE_ID')
                    )
                    AND EXISTS (SELECT 1 FROM key_value_store WHERE id = 'SYNC_PUSH_CURSOR_V6');
            "#
        )?;

        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use crate::{
        migrations::{v3_04_01::V3_04_01, v3_05_01::V3_05_01, *},
        test_db::*,
    };
    use diesel::{connection::SimpleConnection, prelude::*};

    table! {
        changelog (cursor) {
            cursor -> BigInt,
            record_id -> Text,
            source_site_id -> Nullable<Integer>,
        }
    }

    const SITE_ID: i32 = 5;
    const OTHER_SITE_ID: i32 = 6;

    /// A remote that wrote stock relocations on 2.x, next to rows that must be left alone.
    async fn setup(db_name: &str, key_values: &str) -> StorageConnection {
        let SetupResult { connection, .. } = setup_test(SetupOption {
            db_name,
            version: Some(V3_04_01.version()),
            ..Default::default()
        })
        .await;
        connection
            .lock()
            .connection()
            .batch_execute(&format!(
                "DELETE FROM key_value_store WHERE id IN ('SETTINGS_SYNC_SITE_ID', 'SYNC_PUSH_CURSOR_V6');
                 INSERT INTO name (id, type, is_customer, is_supplier, code, name) VALUES
                    ('store_a_name', 'FACILITY', FALSE, FALSE, 'STA', 'Store A'),
                    ('store_b_name', 'FACILITY', FALSE, FALSE, 'STB', 'Store B');
                 INSERT INTO name_link (id, name_id) VALUES
                    ('store_a_name', 'store_a_name'),
                    ('store_b_name', 'store_b_name');
                 INSERT INTO store (id, name_link_id, code, site_id) VALUES
                    ('store_a', 'store_a_name', 'STORE_A', {SITE_ID}),
                    ('store_b', 'store_b_name', 'STORE_B', {OTHER_SITE_ID});
                 INSERT INTO changelog (table_name, record_id, row_action, store_id, is_sync_update, source_site_id) VALUES
                    ('stock_relocation', 'relocation_2x', 'UPSERT', 'store_a', FALSE, NULL),
                    ('stock_relocation_line', 'line_2x', 'UPSERT', 'store_a', FALSE, NULL),
                    -- Received through sync
                    ('stock_relocation', 'relocation_received', 'UPSERT', 'store_a', TRUE, NULL),
                    -- Another site's store
                    ('stock_relocation', 'relocation_other_site', 'UPSERT', 'store_b', FALSE, NULL),
                    -- Already has a site id
                    ('stock_relocation', 'relocation_stamped', 'UPSERT', 'store_a', FALSE, {OTHER_SITE_ID}),
                    -- Not a stock relocation
                    ('invoice', 'invoice_2x', 'UPSERT', 'store_a', FALSE, NULL);
                 {key_values}"
            ))
            .unwrap();
        connection
    }

    fn run(connection: &StorageConnection) {
        migrate(
            connection,
            Some(V3_05_01.version()),
            MigrationConfig::default(),
        )
        .unwrap();
    }

    const SEEDED: &[&str] = &[
        "relocation_2x",
        "line_2x",
        "relocation_received",
        "relocation_other_site",
        "relocation_stamped",
        "invoice_2x",
    ];

    fn stamps(connection: &StorageConnection) -> Vec<(String, Option<i32>)> {
        changelog::table
            .filter(changelog::record_id.eq_any(SEEDED))
            .order(changelog::cursor)
            .select((changelog::record_id, changelog::source_site_id))
            .load(connection.lock().connection())
            .unwrap()
    }

    fn expected(stamped: &[(&str, Option<i32>)]) -> Vec<(String, Option<i32>)> {
        stamped
            .iter()
            .map(|(record_id, site_id)| (record_id.to_string(), *site_id))
            .collect()
    }

    #[actix_rt::test]
    async fn migration_stamp_stock_relocations_written_on_2x() {
        let connection = setup(
            "migration_stamp_stock_relocations_2x",
            &format!(
                "INSERT INTO key_value_store (id, value_int) VALUES
                    ('SETTINGS_SYNC_SITE_ID', {SITE_ID}),
                    ('SYNC_PUSH_CURSOR_V6', 1);"
            ),
        )
        .await;

        run(&connection);

        assert_eq!(
            stamps(&connection),
            expected(&[
                ("relocation_2x", Some(SITE_ID)),
                ("line_2x", Some(SITE_ID)),
                ("relocation_received", None),
                ("relocation_other_site", None),
                ("relocation_stamped", Some(OTHER_SITE_ID)),
                ("invoice_2x", None),
            ])
        );
    }

    #[actix_rt::test]
    async fn migration_stamp_stock_relocations_skips_site_without_v6_push_cursor() {
        // Central, or a site set up fresh on v7
        let connection = setup(
            "migration_stamp_stock_relocations_no_v6",
            &format!(
                "INSERT INTO key_value_store (id, value_int) VALUES
                    ('SETTINGS_SYNC_SITE_ID', {SITE_ID});"
            ),
        )
        .await;

        run(&connection);

        assert_eq!(
            stamps(&connection),
            expected(&[
                ("relocation_2x", None),
                ("line_2x", None),
                ("relocation_received", None),
                ("relocation_other_site", None),
                ("relocation_stamped", Some(OTHER_SITE_ID)),
                ("invoice_2x", None),
            ])
        );
    }

    /// The push only sends rows with the site's own id, so the 2.x rows reach central
    /// only because the stamp runs before the push migration's requests are used.
    #[actix_rt::test]
    async fn migration_stamped_stock_relocations_are_pushed() {
        use crate::{ChangelogCondition, ChangelogFilter, ChangelogRepository, CursorAndLimit};
        use diesel::{sql_query, sql_types::Text};

        #[derive(QueryableByName)]
        struct Seeded {
            #[diesel(sql_type = Text)]
            push_filter: String,
        }

        // A site that switched to v7 before this migration
        let connection = setup(
            "migration_stamped_stock_relocations_pushed",
            &format!(
                "DELETE FROM key_value_store WHERE id IN ('SETTINGS_SYNC_VERSION', 'SYNC_PULL_CURSOR_V6');
                 INSERT INTO key_value_store (id, value_string) VALUES ('SETTINGS_SYNC_VERSION', 'V7');
                 INSERT INTO key_value_store (id, value_int) VALUES
                    ('SETTINGS_SYNC_SITE_ID', {SITE_ID}),
                    ('SYNC_PULL_CURSOR_V6', 101),
                    ('SYNC_PUSH_CURSOR_V6', 51);"
            ),
        )
        .await;

        // To the current version: ChangelogRepository reads the current schema
        migrate(&connection, None, MigrationConfig::default()).unwrap();

        let requested =
            sql_query("SELECT push_filter FROM sync_request WHERE push_filter IS NOT NULL")
                .load::<Seeded>(connection.lock().connection())
                .unwrap()
                .into_iter()
                .map(|seeded| serde_json::from_str(&seeded.push_filter).unwrap())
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
            vec!["line_2x".to_string(), "relocation_2x".to_string()]
        );
    }
}
