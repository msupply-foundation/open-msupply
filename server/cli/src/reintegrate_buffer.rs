use anyhow::anyhow;
use log::info;
use repository::{
    KeyType, KeyValueStoreRepository, StorageConnection, StorageConnectionManager,
    SyncBufferRepository, SyncVersion, get_storage_connection_manager,
    migrations::{MigrationConfig, migrate},
};
use service::{
    settings::Settings,
    sync::{
        CentralServerConfig, maintenance_mode::is_maintenance_mode,
        seed_central_mapping_custom_fields, sync_status::logger::SyncLogger,
        synchroniser::integrate_and_translate_sync_buffer,
    },
};

/// Re-runs sync buffer translation + integration against the `sync_buffer` already in the database.
///
/// Optionally migrates the database first, resets the buffer's integration state, then translates
/// and integrates every pending row. Scoping is done entirely through the reset: `tables` and/or
/// `errors_only` narrow which already-integrated rows are reset to pending, and integration
/// processes those plus any rows still waiting — so the production integration path is untouched. The
/// integrator logs per-batch progress at `info` level.
///
/// Central-server mode is enabled by `as_central` (the `--as-central` flag) or by
/// `server.override_is_central_server` in the config file — the same setting the server honours
/// at startup. Either flips the process-global [`CentralServerConfig`] to central before anything
/// is translated. Translators consult it directly, and nothing in this process ever syncs (which
/// is what would otherwise overwrite it from site info), so the setting holds for the whole run.
/// Without either the CLI translates as a remote site — the historical behaviour.
#[allow(clippy::too_many_arguments)]
pub fn reintegrate_buffer(
    settings: &Settings,
    source_site_id: i32,
    use_transaction: bool,
    should_migrate: bool,
    skip_buffer_reset: bool,
    errors_only: bool,
    tables: Option<Vec<String>>,
    as_central: bool,
) -> anyhow::Result<()> {
    if as_central {
        info!("Central server mode requested via --as-central");
        CentralServerConfig::set_is_central_server_on_startup();
    } else if settings.server.override_is_central_server {
        info!("Central server mode requested via server.override_is_central_server in config");
        CentralServerConfig::set_is_central_server_on_startup();
    }
    info!(
        "Reintegrating as {}",
        if CentralServerConfig::is_central_server() {
            "central server"
        } else {
            "remote site"
        }
    );

    let connection_manager = get_storage_connection_manager(&settings.database);

    if should_migrate {
        info!("Applying database migrations");
        if let Some(init_sql) = &settings.database.startup_sql() {
            connection_manager.execute(init_sql).unwrap();
        }
        let migration_config = MigrationConfig {
            changelog_partition: settings
                .changelog_partition
                .clone()
                .unwrap_or_default()
                .to_migration_config(),
            starting_database_version: None,
        };
        migrate(
            &connection_manager.connection().unwrap(),
            None,
            migration_config,
        )
        .expect("Failed to run DB migrations");
        info!("Finished applying database migrations");
    }

    let connection = connection_manager.connection()?;

    if !use_transaction {
        check_no_transaction_allowed(&connection)?;
    }

    // The server seeds these right after it learns it is central and before it integrates
    // anything (see `SynchroniserV5V6::sync`). The category translators emit
    // `custom_field_option` rows whose `custom_field_id` is one of the mapping keys, so on a
    // fresh replay database (initialise-database + pg_restore of the buffer) every category row
    // would fail the foreign key without this. The seeder is idempotent and change-aware, so
    // on a real central that has already synced this is a no-op.
    if CentralServerConfig::is_central_server() {
        info!("Seeding central mapping custom fields");
        seed_central_mapping_custom_fields(&connection)?;
    }

    if !skip_buffer_reset {
        reset_sync_buffer(
            &connection_manager,
            source_site_id,
            errors_only,
            tables.as_deref(),
        )?;
    } else {
        info!("Skipping sync buffer reset")
    }

    let total_pending = SyncBufferRepository::new(&connection).count_pending(
        source_site_id,
        SyncVersion::V5V6,
        None,
        None,
    )?;
    info!("Starting reintegration for source_site_id: {source_site_id} pending: {total_pending}");

    // The integrator logs per-batch progress at `info` level as it goes.
    let start = std::time::Instant::now();
    let mut logger = SyncLogger::start(&connection)
        .map_err(|e| anyhow!("failed to start sync logger: {e:?}"))?;
    let (upserts, deletes, merges) = integrate_and_translate_sync_buffer(
        &connection,
        Some(&mut logger),
        source_site_id,
        use_transaction,
    )?;

    info!("Reintegration complete in {:?}", start.elapsed());
    info!("Upsert results: {upserts:#?}");
    info!("Delete results: {deletes:#?}");
    info!("Merge results: {merges:#?}");

    Ok(())
}

/// Integrating without the outer transaction lets changelog readers (processors, push, remote
/// pulls) advance through a half-integrated batch, so on a live database it is only allowed in
/// maintenance mode, which pauses all of them (#840). A database that has never synced (a replay
/// database built with `initialise-database` plus a restored buffer) has no readers, so it is
/// allowed there too.
fn check_no_transaction_allowed(connection: &StorageConnection) -> anyhow::Result<()> {
    if is_maintenance_mode(connection)? {
        info!("Maintenance mode is on, integrating without the outer transaction");
        return Ok(());
    }

    let has_synced = KeyValueStoreRepository::new(connection)
        .get_i32(KeyType::SettingsSyncCentralServerSiteId)?
        .is_some();
    if !has_synced {
        info!("Database has never synced, integrating without the outer transaction");
        return Ok(());
    }

    Err(anyhow!(
        "Refusing to integrate without the outer transaction: this database has synced and \
         maintenance mode is off, so processors, push and remote pulls could read a \
         half-integrated batch. Turn on maintenance mode in Settings > Synchronisation, or pass \
         --use-transaction"
    ))
}

/// Resets `source_site_id`'s V5/V6 buffer rows, the only rows this run integrates, optionally
/// narrowed by `tables` and/or `errors_only`. Other sites' rows are left as they are.
///
/// Rows that are still waiting are never marked integrated, so integration picks them up along
/// with the reopened ones.
fn reset_sync_buffer(
    connection_manager: &StorageConnectionManager,
    source_site_id: i32,
    errors_only: bool,
    tables: Option<&[String]>,
) -> anyhow::Result<()> {
    let mut clauses = vec![
        format!("source_site_id = {source_site_id}"),
        format!("sync_version = '{}'", SyncVersion::V5V6),
    ];
    if let Some(tables) = tables {
        let list = tables
            .iter()
            .map(|table| format!("'{table}'"))
            .collect::<Vec<_>>()
            .join(", ");
        clauses.push(format!("table_name IN ({list})"));
    }
    if errors_only {
        // Ignored rows also carry an integration_error (the ignore message), so exclude IGNORED to
        // retry genuine errors only. Rows from before 3.0 have no integration_result, and 2.x
        // marked its ignored rows with an "Ignored: " error prefix instead.
        // A failed row with a newer V5/V6 version of the same record already integrated, from any
        // site, is skipped so the retry can't write old data over it (or bring back a deleted record).
        clauses.push(
            "integration_error IS NOT NULL \
             AND (integration_result != 'IGNORED' \
                 OR (integration_result IS NULL AND integration_error NOT LIKE 'Ignored:%')) \
             AND NOT EXISTS (SELECT 1 FROM sync_buffer newer \
                 WHERE newer.cursor > sync_buffer.cursor \
                 AND newer.table_name = sync_buffer.table_name \
                 AND newer.record_id = sync_buffer.record_id \
                 AND newer.sync_version = sync_buffer.sync_version \
                 AND newer.is_integrated AND newer.integration_error IS NULL)"
                .into(),
        );
    }

    let target = clauses.join(" AND ");
    info!("Resetting sync buffer integration state for rows where: {target}");
    reset_buffer(connection_manager, &target)
}

/// Resets the rows matching `target` (a SQL boolean predicate) to pending, so integration
/// reprocesses them. Drops null-data upserts in the target set (they cannot translate).
fn reset_buffer(connection_manager: &StorageConnectionManager, target: &str) -> anyhow::Result<()> {
    let sql = format!(
        "DELETE FROM sync_buffer WHERE action = 'UPSERT' AND data = 'null' AND ({target}); \
         UPDATE sync_buffer SET integration_datetime = NULL, integration_error = NULL, \
         integration_result = NULL, integration_started_datetime = NULL, \
         is_integrated = false WHERE {target};"
    );
    connection_manager.execute(&sql)?;
    Ok(())
}

#[cfg(test)]
mod test {
    use super::reset_sync_buffer;
    use repository::{
        SyncAction, SyncBufferRepository, SyncBufferRow, SyncBufferRowInsert, SyncRecordData,
        SyncVersion, mock::MockDataInserts, test_db::setup_all,
    };

    fn row(id: &str, table: &str, site: i32, version: SyncVersion) -> SyncBufferRowInsert {
        SyncBufferRowInsert {
            record_id: id.to_string(),
            table_name: table.to_string(),
            action: SyncAction::Upsert,
            data: SyncRecordData(serde_json::json!({})),
            source_site_id: site,
            sync_version: version,
            ..Default::default()
        }
    }

    fn find<'a>(rows: &'a [SyncBufferRow], id: &str) -> &'a SyncBufferRow {
        rows.iter().find(|r| r.record_id == id).unwrap()
    }

    fn is_failed(row: &SyncBufferRow) -> bool {
        row.is_integrated && row.integration_error.is_some()
    }

    fn is_waiting(row: &SyncBufferRow) -> bool {
        !row.is_integrated && row.integration_error.is_none()
    }

    #[actix_rt::test]
    async fn reset_leaves_waiting_rows_and_other_sites_alone() {
        let (_, connection, connection_manager, _) = setup_all(
            "reset_leaves_waiting_rows_and_other_sites_alone",
            MockDataInserts::none(),
        )
        .await;
        let repo = SyncBufferRepository::new(&connection);
        let v5 = SyncVersion::V5V6;
        repo.insert_many(&[
            row("waiting", "item", 1, v5),
            row("waiting_other_table", "name", 1, v5),
            row("failed", "item", 1, v5),
            row("failed_other_table", "name", 1, v5),
            row("integrated", "item", 1, v5),
            row("waiting_other_site", "item", 2, v5),
            row("failed_other_site", "item", 2, v5),
            row("failed_v7", "item", 1, SyncVersion::V7),
            row("failed_before_3_0", "item", 1, v5),
            row("ignored", "item", 1, v5),
            row("ignored_before_3_0", "item", 1, v5),
        ])
        .unwrap();
        connection_manager
            .execute(
                "UPDATE sync_buffer SET is_integrated = true, integration_error = 'boom', \
                 integration_result = 'ERROR' WHERE record_id LIKE 'failed%'; \
                 UPDATE sync_buffer SET integration_result = NULL \
                 WHERE record_id = 'failed_before_3_0'; \
                 UPDATE sync_buffer SET is_integrated = true, integration_error = 'skipped', \
                 integration_result = 'IGNORED' WHERE record_id = 'ignored'; \
                 UPDATE sync_buffer SET is_integrated = true, \
                 integration_error = 'Ignored: not for this site' \
                 WHERE record_id = 'ignored_before_3_0'; \
                 UPDATE sync_buffer SET is_integrated = true WHERE record_id = 'integrated';",
            )
            .unwrap();

        // --errors-only
        reset_sync_buffer(&connection_manager, 1, true, None).unwrap();
        let rows = repo.get_all().unwrap();
        assert!(is_waiting(find(&rows, "waiting")));
        assert!(is_waiting(find(&rows, "waiting_other_table")));
        assert!(is_waiting(find(&rows, "waiting_other_site")));
        assert!(is_waiting(find(&rows, "failed")));
        assert!(is_waiting(find(&rows, "failed_other_table")));
        assert!(is_waiting(find(&rows, "failed_before_3_0")));
        assert!(is_failed(find(&rows, "ignored")));
        assert!(is_failed(find(&rows, "ignored_before_3_0")));
        assert!(find(&rows, "integrated").is_integrated);
        assert!(is_failed(find(&rows, "failed_other_site")));
        assert!(is_failed(find(&rows, "failed_v7")));

        // --tables item, after the retried rows fail again
        connection_manager
            .execute(
                "UPDATE sync_buffer SET is_integrated = true, integration_error = 'boom', \
                 integration_result = 'ERROR' WHERE record_id LIKE 'failed%';",
            )
            .unwrap();
        reset_sync_buffer(&connection_manager, 1, false, Some(&["item".to_string()])).unwrap();
        let rows = repo.get_all().unwrap();
        assert!(is_waiting(find(&rows, "waiting")));
        assert!(is_waiting(find(&rows, "waiting_other_table")));
        assert!(is_waiting(find(&rows, "waiting_other_site")));
        assert!(is_waiting(find(&rows, "failed")));
        assert!(is_waiting(find(&rows, "failed_before_3_0")));
        assert!(is_waiting(find(&rows, "integrated")));
        assert!(is_waiting(find(&rows, "ignored")));
        assert!(is_failed(find(&rows, "failed_other_table")));
        assert!(is_failed(find(&rows, "failed_other_site")));
        assert!(is_failed(find(&rows, "failed_v7")));

        // No filters: the whole of site 1's V5/V6 buffer, nothing else
        connection_manager
            .execute(
                "UPDATE sync_buffer SET is_integrated = true, integration_error = 'skipped', \
                 integration_result = 'IGNORED' WHERE record_id = 'ignored'; \
                 UPDATE sync_buffer SET is_integrated = true WHERE record_id = 'integrated';",
            )
            .unwrap();
        reset_sync_buffer(&connection_manager, 1, false, None).unwrap();
        let rows = repo.get_all().unwrap();
        assert!(is_waiting(find(&rows, "integrated")));
        assert!(is_waiting(find(&rows, "failed_other_table")));
        assert!(is_waiting(find(&rows, "ignored")));
        assert!(is_waiting(find(&rows, "waiting_other_site")));
        assert!(is_failed(find(&rows, "failed_other_site")));
        assert!(is_failed(find(&rows, "failed_v7")));
    }

    #[actix_rt::test]
    async fn errors_only_skips_failed_rows_with_a_newer_integrated_version() {
        let (_, connection, connection_manager, _) = setup_all(
            "errors_only_skips_failed_rows_with_a_newer_integrated_version",
            MockDataInserts::none(),
        )
        .await;
        let repo = SyncBufferRepository::new(&connection);
        let v5 = SyncVersion::V5V6;
        repo.insert_many(&[
            row("superseded", "item", 1, v5),
            SyncBufferRowInsert {
                action: SyncAction::Delete,
                ..row("superseded", "item", 1, v5)
            },
            // A newer version that failed too doesn't stop the retry
            row("newer_also_failed", "item", 1, v5),
            row("newer_also_failed", "item", 1, v5),
            // A newer version from another site is the same record
            row("newer_from_other_site", "item", 1, v5),
            row("newer_from_other_site", "item", 2, v5),
            // A newer row in another table is a different record
            row("newer_other_table", "item", 1, v5),
            row("newer_other_table", "name", 1, v5),
            // An older integrated version doesn't stop the newer one's retry
            row("older_integrated", "item", 1, v5),
            row("older_integrated", "item", 1, v5),
        ])
        .unwrap();
        let rows = repo.get_all().unwrap();
        let cursor = |id: &str, n: usize| {
            rows.iter()
                .filter(|r| r.record_id == id)
                .nth(n)
                .unwrap()
                .cursor
        };
        let superseded = cursor("superseded", 0);
        let newer_failed_old = cursor("newer_also_failed", 0);
        let newer_failed_new = cursor("newer_also_failed", 1);
        let other_site = cursor("newer_from_other_site", 0);
        let other_table = cursor("newer_other_table", 0);
        let older_ok = cursor("older_integrated", 0);
        let newer_failed = cursor("older_integrated", 1);
        connection_manager
            .execute(&format!(
                "UPDATE sync_buffer SET is_integrated = true; \
                 UPDATE sync_buffer SET integration_error = 'boom', integration_result = 'ERROR' \
                 WHERE cursor IN ({superseded}, {newer_failed_old}, {newer_failed_new}, \
                 {other_site}, {other_table}, {newer_failed});"
            ))
            .unwrap();

        reset_sync_buffer(&connection_manager, 1, true, None).unwrap();
        let rows = repo.get_all().unwrap();
        let by_cursor = |c: i32| rows.iter().find(|r| r.cursor == c).unwrap();
        assert!(is_failed(by_cursor(superseded)));
        assert!(is_waiting(by_cursor(newer_failed_old)));
        assert!(is_waiting(by_cursor(newer_failed_new)));
        assert!(is_failed(by_cursor(other_site)));
        assert!(is_waiting(by_cursor(other_table)));
        assert!(by_cursor(older_ok).is_integrated);
        assert!(is_waiting(by_cursor(newer_failed)));
    }
}
