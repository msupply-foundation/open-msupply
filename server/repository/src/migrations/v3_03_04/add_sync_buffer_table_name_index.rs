use crate::migrations::*;

/// Migrations that filter `sync_buffer` by `table_name` otherwise read the whole archive,
/// so this runs first in 3.3.4, before every later migration that does. On Postgres an
/// index on the partitioned parent puts one on each partition.
pub(crate) struct Migrate;

impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "add_sync_buffer_table_name_index"
    }

    fn migrate(&self, connection: &StorageConnection) -> anyhow::Result<()> {
        // IF NOT EXISTS because later versions carry a copy of this migration, which runs
        // on databases that already have the index.
        sql!(
            connection,
            r#"
            CREATE INDEX IF NOT EXISTS index_sync_buffer_table_name ON sync_buffer (table_name);
            "#
        )?;

        if cfg!(feature = "postgres") {
            // Postgres never gathers statistics for a partitioned parent by itself, so it
            // guesses badly at queries that group `sync_buffer` by `record_id` (#3367).
            // The statistics stay until the next ANALYZE. SQLite sites never run ANALYZE.
            sql!(
                connection,
                r#"
                ANALYZE sync_buffer;
                "#
            )?;
        }

        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use crate::{
        migrations::{v3_03_01::V3_03_01, v3_03_04::V3_03_04, *},
        test_db::*,
    };
    #[cfg(feature = "postgres")]
    use diesel::sql_types::Bool;
    use diesel::{connection::SimpleConnection, prelude::*, sql_types::Text};

    #[derive(QueryableByName)]
    struct PlanRow {
        #[cfg(feature = "postgres")]
        #[diesel(sql_type = Text, column_name = "QUERY PLAN")]
        line: String,
        #[cfg(not(feature = "postgres"))]
        #[diesel(sql_type = Text, column_name = detail)]
        line: String,
    }

    #[cfg(feature = "postgres")]
    #[derive(QueryableByName)]
    struct BoolRow {
        #[diesel(sql_type = Bool)]
        value: bool,
    }

    #[actix_rt::test]
    async fn filtering_sync_buffer_by_table_name_uses_the_index() {
        let SetupResult { connection, .. } = setup_test(SetupOption {
            db_name: &format!(
                "migration_{}_add_sync_buffer_table_name_index",
                V3_03_04.version()
            ),
            version: Some(V3_03_01.version()),
            ..Default::default()
        })
        .await;
        migrate(
            &connection,
            Some(V3_03_04.version()),
            MigrationConfig::default(),
        )
        .unwrap();

        let run = |statement: &str| {
            connection
                .lock()
                .connection()
                .batch_execute(statement)
                .unwrap()
        };
        run(
            "INSERT INTO sync_buffer (record_id, received_datetime, table_name, action, data, source_site_id, is_integrated) VALUES \
             ('a', '2026-01-01 00:00:00', 'item', 'UPSERT', '{}', 1, TRUE), \
             ('b', '2026-01-01 00:00:00', 'item', 'UPSERT', '{}', 1, FALSE);",
        );

        let query = "SELECT record_id FROM sync_buffer WHERE table_name = 'item'";
        let explain = if cfg!(feature = "postgres") {
            // Scanning two rows is cheaper than an index lookup, so stop the planner
            // choosing that
            run("SET enable_seqscan = off;");
            format!("EXPLAIN {query}")
        } else {
            format!("EXPLAIN QUERY PLAN {query}")
        };
        let plan: Vec<String> = diesel::sql_query(explain)
            .load::<PlanRow>(connection.lock().connection())
            .unwrap()
            .into_iter()
            .map(|r| r.line)
            .collect();

        // Postgres names each partition's copy of the index after the partition
        let expected = if cfg!(feature = "postgres") {
            vec![
                "sync_buffer_pending_table_name_idx",
                "sync_buffer_archive_table_name_idx",
            ]
        } else {
            vec!["USING INDEX index_sync_buffer_table_name"]
        };
        for index in expected {
            assert!(
                plan.iter().any(|line| line.contains(index)),
                "{} is not in the plan: {:#?}",
                index,
                plan
            );
        }
    }

    #[cfg(feature = "postgres")]
    #[actix_rt::test]
    async fn gathers_statistics() {
        let SetupResult { connection, .. } = setup_test(SetupOption {
            db_name: &format!(
                "migration_{}_add_sync_buffer_table_name_index_statistics",
                V3_03_04.version()
            ),
            version: Some(V3_03_01.version()),
            ..Default::default()
        })
        .await;

        let check = |query: &str| -> bool {
            diesel::sql_query(query)
                .get_result::<BoolRow>(connection.lock().connection())
                .unwrap()
                .value
        };

        connection
            .lock()
            .connection()
            .batch_execute(
                "INSERT INTO sync_buffer (record_id, received_datetime, table_name, action, data, source_site_id, is_integrated) VALUES \
                 ('a', '2026-01-01 00:00:00', 'item', 'UPSERT', '{}', 1, TRUE), \
                 ('b', '2026-01-01 00:00:00', 'item', 'UPSERT', '{}', 1, FALSE);",
            )
            .unwrap();

        migrate(
            &connection,
            Some(V3_03_04.version()),
            MigrationConfig::default(),
        )
        .unwrap();

        assert!(
            check(
                "SELECT EXISTS (SELECT 1 FROM pg_stats \
                    WHERE tablename = 'sync_buffer' AND attname = 'record_id' AND inherited) AS value"
            ),
            "sync_buffer has no statistics for record_id"
        );
    }
}
