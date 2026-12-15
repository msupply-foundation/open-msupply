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
        if cfg!(feature = "postgres") {
            // A `CREATE INDEX CONCURRENTLY` run by hand on a partition that didn't finish
            // leaves an invalid index. `CREATE INDEX` on the parent would attach it rather
            // than build a working one, so drop it first.
            sql!(
                connection,
                r#"
                DO $$
                DECLARE
                    broken_index regclass;
                BEGIN
                    FOR broken_index IN
                        SELECT i.indexrelid::regclass
                        FROM pg_index i
                        JOIN pg_attribute a
                            ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
                        WHERE i.indrelid IN (
                                'sync_buffer_pending'::regclass,
                                'sync_buffer_archive'::regclass
                            )
                            AND NOT i.indisvalid
                            AND i.indnatts = 1
                            AND i.indpred IS NULL
                            AND a.attname = 'table_name'
                    LOOP
                        EXECUTE format('DROP INDEX %s', broken_index);
                    END LOOP;
                END
                $$;
                "#
            )?;
        }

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
    async fn replaces_a_broken_hand_made_index_and_gathers_statistics() {
        let SetupResult { connection, .. } = setup_test(SetupOption {
            db_name: &format!(
                "migration_{}_add_sync_buffer_table_name_index_broken",
                V3_03_04.version()
            ),
            version: Some(V3_03_01.version()),
            ..Default::default()
        })
        .await;

        let run = |statement: &str| {
            connection
                .lock()
                .connection()
                .batch_execute(statement)
                .unwrap()
        };
        let check = |query: &str| -> bool {
            diesel::sql_query(query)
                .get_result::<BoolRow>(connection.lock().connection())
                .unwrap()
                .value
        };

        run(
            "INSERT INTO sync_buffer (record_id, received_datetime, table_name, action, data, source_site_id, is_integrated) VALUES \
             ('a', '2026-01-01 00:00:00', 'item', 'UPSERT', '{}', 1, TRUE), \
             ('b', '2026-01-01 00:00:00', 'item', 'UPSERT', '{}', 1, FALSE);",
        );
        // The state a hand-run `CREATE INDEX CONCURRENTLY` leaves when it doesn't finish
        run(
            "CREATE INDEX hand_made_table_name_idx ON sync_buffer_archive (table_name); \
             UPDATE pg_index SET indisvalid = FALSE, indisready = FALSE \
                WHERE indexrelid = 'hand_made_table_name_idx'::regclass;",
        );

        migrate(
            &connection,
            Some(V3_03_04.version()),
            MigrationConfig::default(),
        )
        .unwrap();

        assert!(
            check(
                "SELECT NOT EXISTS (SELECT 1 FROM pg_index \
                    WHERE indrelid = 'sync_buffer_archive'::regclass AND NOT indisvalid) AS value"
            ),
            "an invalid index is left on sync_buffer_archive"
        );
        assert!(
            check(
                "SELECT indisvalid AS value FROM pg_index \
                    WHERE indexrelid = 'index_sync_buffer_table_name'::regclass"
            ),
            "index_sync_buffer_table_name is not valid"
        );
        assert!(
            check(
                "SELECT EXISTS (SELECT 1 FROM pg_stats \
                    WHERE tablename = 'sync_buffer' AND attname = 'record_id' AND inherited) AS value"
            ),
            "sync_buffer has no statistics for record_id"
        );
    }
}
