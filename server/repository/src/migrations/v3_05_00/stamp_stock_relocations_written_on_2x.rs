// Stamps the site's id on the stock relocation changelog rows it wrote on 2.x, so the
// catch-up push that runs once the site is on sync v7 sends them to central (#1192).
//
// 2.x wrote these rows with no source_site_id, and the v7 push only sends rows whose
// source_site_id is this site. Stock relocations were pushed over v6 on 2.x, but their
// lines didn't integrate on central: they point at stock lines and locations central
// doesn't have yet. From 3.0 central has no v6 translator, so none of them integrate.
// So all of them are stamped, including those already pushed, not only the ones ahead
// of the push cursor.
//
// The push comes from `service::sync_v7::catch_up` and `seed_sync_push_request_v7_only_tables`,
// which only run once central has the site's stores.
//
// Only runs on sites with a v6 push cursor: every 2.x remote has one, central and
// sites set up fresh on v7 don't. Rows 3.x wrote already have a source_site_id.

use crate::{StorageConnection, migrations::*};

pub(crate) struct Migrate;

impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "stamp_stock_relocations_written_on_2x"
    }

    fn migrate(&self, connection: &StorageConnection) -> anyhow::Result<()> {
        // Inline table names and keys: on Postgres `changelog.table_name` and
        // `key_value_store.id` are enums. With no site id, no store matches, so nothing
        // is stamped.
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
        migrations::{v3_04_01::V3_04_01, v3_05_00::V3_05_00, *},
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
            Some(V3_05_00.version()),
            MigrationConfig::default(),
        )
        .unwrap();
    }

    const SEEDED: &[&str] = &[
        "relocation_2x",
        "line_2x",
        "relocation_received",
        "relocation_other_site",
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
                ("invoice_2x", None),
            ])
        );
    }
}
