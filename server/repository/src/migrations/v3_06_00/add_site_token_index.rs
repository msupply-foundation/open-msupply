use crate::migrations::*;

/// Every v7 sync request (site status, push, pull) finds its site by the sync token the
/// remote sends. Without this index each lookup reads the whole site table. Each syncing
/// site's row is also rewritten once a minute (last connection), so while a long-running
/// query keeps Postgres from clearing old row versions the table grows, and the scan with
/// it. #3479
pub(crate) struct Migrate;

impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "add_site_token_index"
    }

    fn migrate(&self, connection: &StorageConnection) -> anyhow::Result<()> {
        sql!(
            connection,
            r#"
                CREATE INDEX IF NOT EXISTS index_site_token ON site (token);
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
    async fn migration_add_site_token_index() {
        let previous_version = v3_05_01::V3_05_01.version();
        let version = v3_06_00::V3_06_00.version();

        let SetupResult { connection, .. } = setup_test(SetupOption {
            db_name: &format!("migration_{version}_add_site_token_index"),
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
            "SELECT indexname AS name FROM pg_indexes WHERE tablename = 'site' AND indexname = $1"
        } else {
            "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'site' AND name = $1"
        };
        let exists = || -> bool {
            sql_query(index_lookup)
                .bind::<Text, _>("index_site_token")
                .get_result::<NameRow>(connection.lock().connection())
                .optional()
                .unwrap()
                .map(|r| r.name)
                .is_some()
        };

        assert!(!exists(), "index_site_token should not exist before 3.6.0");

        migrate(&connection, Some(version), MigrationConfig::default()).unwrap();

        assert!(exists(), "index_site_token should exist after 3.6.0");
    }
}
