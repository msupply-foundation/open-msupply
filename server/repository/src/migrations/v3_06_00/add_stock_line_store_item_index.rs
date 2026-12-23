use crate::migrations::*;

/// Finding one store's stock of an item filters `stock_line` by store and item. With only
/// the single-column indexes, Postgres reads every stock line of the item in every store and
/// then keeps the store's: on a central with 5 million stock lines, 39,000 rows read for 19
/// kept. Sorting a 1,470-line requisition by our stock on hand went from 0.5–0.8 s to 10 ms.
/// #3567
pub(crate) struct Migrate;

impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "add_stock_line_store_item_index"
    }

    fn migrate(&self, connection: &StorageConnection) -> anyhow::Result<()> {
        sql!(
            connection,
            r#"
                CREATE INDEX IF NOT EXISTS index_stock_line_store_id_item_link_id
                    ON stock_line (store_id, item_link_id);
            "#,
        )?;

        Ok(())
    }
}

#[cfg(test)]
mod test {
    use crate::migrations::*;
    use crate::test_db::*;
    use diesel::{prelude::*, sql_query, sql_types::Text};

    #[actix_rt::test]
    async fn migration_add_stock_line_store_item_index() {
        let previous_version = v3_05_01::V3_05_01.version();
        let version = v3_06_00::V3_06_00.version();

        let SetupResult { connection, .. } = setup_test(SetupOption {
            db_name: &format!("migration_{version}_add_stock_line_store_item_index"),
            version: Some(previous_version),
            ..Default::default()
        })
        .await;

        #[derive(QueryableByName)]
        struct NameRow {
            #[diesel(sql_type = Text)]
            name: String,
        }
        let index_lookup = if cfg!(feature = "postgres") {
            "SELECT indexname AS name FROM pg_indexes WHERE tablename = 'stock_line' AND indexname = $1"
        } else {
            "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'stock_line' AND name = $1"
        };
        let exists = || -> bool {
            sql_query(index_lookup)
                .bind::<Text, _>("index_stock_line_store_id_item_link_id")
                .get_result::<NameRow>(connection.lock().connection())
                .optional()
                .unwrap()
                .map(|r| r.name)
                .is_some()
        };

        assert!(
            !exists(),
            "index_stock_line_store_id_item_link_id should not exist before 3.6.0"
        );

        migrate(&connection, Some(version), MigrationConfig::default()).unwrap();

        assert!(
            exists(),
            "index_stock_line_store_id_item_link_id should exist after 3.6.0"
        );
    }
}
