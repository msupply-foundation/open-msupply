use crate::{StorageConnection, migrations::*};
use diesel::{
    dsl::sql,
    prelude::*,
    sql_types::{Bool, Integer, Nullable},
};

pub(crate) struct Migrate;

impl MigrationFragment for Migrate {
    fn identifier(&self) -> &'static str {
        "reintegrate_user_store_for_tender_permissions"
    }

    /// Integrate legacy mSupply's (4D's) `user_store` records again on central, so every
    /// user's permissions are rebuilt with the tender permissions that
    /// `TENDER_PERMISSIONS_FROM_4D` (service `apis::tender_permission_map`) gives from their
    /// 4D permissions. Without this, a user gets them only when 4D next sends their record,
    /// which is when someone changes that user's permissions in 4D.
    ///
    /// The records are still in the sync buffer, so this moves the newest row of each one
    /// back to pending and the next v5/v6 sync integrates it with this version's translator,
    /// as `v3_04_00::requeue_plugin_rows_for_upgraded_sites` does. Only the newest row per
    /// record, so an older row never overwrites a newer one. A record whose newest row is a
    /// delete is left alone: the translator has no delete translation, so it would only fail
    /// again. A newest row that is still pending is integrated by the next sync anyway.
    ///
    /// A row that failed before is retried, and its error cleared. 4D is the source of truth
    /// for permissions, so a record that now integrates gives the user what 4D gives them,
    /// whichever permissions those are. Most failures are `can_login = false` records for a
    /// join central never had, which the translator integrates by deleting only the user's
    /// permissions in the store (#1523).
    ///
    /// Central only. 4D sends central every change to a user's permissions, so its records
    /// are current. A remote site was sent its records when it was set up and isn't kept
    /// current after that, so integrating them again would set users back to their
    /// permissions at setup; tenders don't run on remote sites anyway. Remotes are found as
    /// `v3_04_00::relog_central_records_for_legacy_central` finds them: a site that has
    /// pushed over v6 or v7, or one upgrading from before 2.0, when OMS central didn't exist
    /// yet. A standalone central has no 4D, so it is skipped too. V7 sites receive central's
    /// rebuilt permissions through sync.
    fn migrate_with_config(
        &self,
        connection: &StorageConnection,
        config: &MigrationConfig,
    ) -> anyhow::Result<()> {
        let started_before_v2 = config
            .starting_database_version
            .as_ref()
            .is_some_and(|version| *version < Version::from_str("2.0.0"));
        if started_before_v2
            || has_pushed_over_v6_or_v7(connection)?
            || is_standalone_central(connection)?
        {
            return Ok(());
        }

        sql!(
            connection,
            r#"
                UPDATE sync_buffer
                    SET is_integrated = FALSE,
                        integration_started_datetime = NULL,
                        integration_datetime = NULL,
                        integration_result = NULL,
                        integration_error = NULL
                    WHERE is_integrated = TRUE
                        AND action <> 'DELETE'
                        AND cursor IN (
                            SELECT MAX(cursor) FROM sync_buffer
                                WHERE table_name = 'user_store'
                                    AND sync_version = 'V5_V6'
                                GROUP BY record_id
                        );
            "#
        )?;

        Ok(())
    }
}

/// Whether a v6 or v7 push cursor has ever been written. Only the remote sync clients write
/// them, at first initialisation and on every push; the central server never runs those
/// clients, so it never has either key.
fn has_pushed_over_v6_or_v7(connection: &StorageConnection) -> anyhow::Result<bool> {
    // Inline key literals: on Postgres `id` is the `key_type` enum.
    let cursor_key: Option<i32> = diesel::select(sql::<Nullable<Integer>>(
        "(SELECT 1 FROM key_value_store \
            WHERE id IN ('SYNC_PUSH_CURSOR_V6', 'SYNC_PUSH_CURSOR_V7') LIMIT 1)",
    ))
    .get_result(connection.lock().connection())?;
    Ok(cursor_key.is_some())
}

/// A standalone central has no v6 or v7 push cursor, so the cursor check doesn't skip it.
fn is_standalone_central(connection: &StorageConnection) -> anyhow::Result<bool> {
    let is_standalone_central: Option<bool> = diesel::select(sql::<Nullable<Bool>>(
        "(SELECT value_bool FROM key_value_store WHERE id = 'IS_STANDALONE_CENTRAL')",
    ))
    .get_result(connection.lock().connection())?;
    Ok(is_standalone_central.unwrap_or(false))
}

#[cfg(test)]
mod tests {
    use crate::{
        migrations::{v3_04_01::V3_04_01, v3_05_00::V3_05_00, *},
        test_db::*,
    };
    use diesel::{connection::SimpleConnection, prelude::*};

    table! {
        sync_buffer (cursor) {
            cursor -> Integer,
            is_integrated -> Bool,
            integration_error -> Nullable<Text>,
        }
    }

    fn seed(connection: &StorageConnection, sql: &str) {
        connection.lock().connection().batch_execute(sql).unwrap();
    }

    /// A database at 3.4.1 with what a central has buffered from 4D by the time it upgrades.
    async fn setup(db_name: &str) -> StorageConnection {
        let SetupResult { connection, .. } = setup_test(SetupOption {
            db_name,
            version: Some(V3_04_01.version()),
            ..Default::default()
        })
        .await;
        let row = |cursor: i32, table: &str, record: &str, action: &str, version: &str, done| {
            let integrated = if done { "TRUE" } else { "FALSE" };
            let (datetime, error) = if done {
                ("'2026-01-01 00:00:01'", "'an earlier failure'")
            } else {
                ("NULL", "NULL")
            };
            format!(
                "INSERT INTO sync_buffer (cursor, record_id, received_datetime, integration_datetime, integration_error, table_name, action, data, sync_version, source_site_id, is_integrated) \
                 VALUES ({cursor}, '{record}', '2026-01-01 00:00:00', {datetime}, {error}, '{table}', '{action}', '{{}}', '{version}', 1, {integrated});"
            )
        };
        seed(
            &connection,
            &[
                // 1, 2: two versions of a user's record; only the newer comes back
                row(1, "user_store", "edited", "UPSERT", "V5_V6", true),
                row(2, "user_store", "edited", "UPSERT", "V5_V6", true),
                // 3: sent once
                row(3, "user_store", "sent_once", "UPSERT", "V5_V6", true),
                // 4, 5: deleted in 4D, so its newest row is a delete
                row(4, "user_store", "deleted", "UPSERT", "V5_V6", true),
                row(5, "user_store", "deleted", "DELETE", "V5_V6", true),
                // 6, 7: its newest row is still pending
                row(6, "user_store", "pending", "UPSERT", "V5_V6", true),
                row(7, "user_store", "pending", "UPSERT", "V5_V6", false),
                // 8: another table
                row(8, "store", "store", "UPSERT", "V5_V6", true),
                // 9: another transport
                row(9, "user_store", "from_v7", "UPSERT", "V7", true),
            ]
            .concat(),
        );
        connection
    }

    fn pending(connection: &StorageConnection) -> Vec<i32> {
        sync_buffer::table
            .filter(sync_buffer::is_integrated.eq(false))
            .select(sync_buffer::cursor)
            .order(sync_buffer::cursor)
            .load(connection.lock().connection())
            .unwrap()
    }

    /// A central installed on 3.x has `SETTINGS_SYNC_VERSION = 'V7'` stored and no push
    /// cursor; it is still central.
    #[actix_rt::test]
    async fn requeues_the_newest_row_of_each_record_on_central() {
        let connection =
            setup("migration_reintegrate_user_store_for_tender_permissions_central").await;
        seed(
            &connection,
            "INSERT INTO key_value_store (id, value_string) VALUES ('SETTINGS_SYNC_VERSION', 'V7') \
             ON CONFLICT (id) DO UPDATE SET value_string = 'V7';",
        );

        migrate(
            &connection,
            Some(V3_05_00.version()),
            MigrationConfig::default(),
        )
        .unwrap();

        assert_eq!(pending(&connection), vec![2, 3, 7]);
        let errors: Vec<Option<String>> = sync_buffer::table
            .filter(sync_buffer::cursor.eq_any([2, 3]))
            .select(sync_buffer::integration_error)
            .load(connection.lock().connection())
            .unwrap();
        assert_eq!(errors, vec![None, None]);
    }

    #[actix_rt::test]
    async fn leaves_remotes_alone() {
        for cursor_key in ["SYNC_PUSH_CURSOR_V6", "SYNC_PUSH_CURSOR_V7"] {
            let connection = setup(&format!(
                "migration_reintegrate_user_store_for_tender_permissions_{cursor_key}"
            ))
            .await;
            seed(
                &connection,
                &format!(
                    "INSERT INTO key_value_store (id, value_int) VALUES ('{cursor_key}', 10);"
                ),
            );

            migrate(
                &connection,
                Some(V3_05_00.version()),
                MigrationConfig::default(),
            )
            .unwrap();

            assert_eq!(pending(&connection), vec![7], "{cursor_key}");
        }
    }

    #[actix_rt::test]
    async fn leaves_a_standalone_central_alone() {
        let connection =
            setup("migration_reintegrate_user_store_for_tender_permissions_standalone").await;
        seed(
            &connection,
            "INSERT INTO key_value_store (id, value_bool) VALUES ('IS_STANDALONE_CENTRAL', TRUE);",
        );

        migrate(
            &connection,
            Some(V3_05_00.version()),
            MigrationConfig::default(),
        )
        .unwrap();

        assert_eq!(pending(&connection), vec![7]);
    }

    /// A database upgrading from before 2.0 can only be a remote: OMS central arrived with
    /// v6 in 2.0.
    #[actix_rt::test]
    async fn leaves_a_database_upgrading_from_before_2_0_alone() {
        let connection =
            setup("migration_reintegrate_user_store_for_tender_permissions_before_2_0").await;

        super::Migrate
            .migrate_with_config(
                &connection,
                &MigrationConfig {
                    starting_database_version: Some(Version::from_str("1.7.0")),
                    ..Default::default()
                },
            )
            .unwrap();

        assert_eq!(pending(&connection), vec![7]);
    }
}
