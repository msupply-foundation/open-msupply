+++
title = "Replay Sync Buffer"
weight = 20
sort_by = "weight"
template = "docs/section.html"

[extra]
source = "code"
+++

# Replay Sync Buffer

The `reintegrate-buffer` cli command re-runs sync buffer translation + integration against the
`sync_buffer` already present in a database. It is useful for:

- re-processing already-pulled records after fixing a translator, and
- replaying a `sync_buffer` dump (e.g. captured from a production site) into a local database to
  reproduce or profile integration.

`NOTE` This is a Postgres-only, V5/V6 sync flow and is intended for development / diagnostics, not
production sites.

For the full cli argument list and up to date description please run the command with just `--help`.

### Which site's rows a run covers

A run covers one site's rows: those whose `source_site_id` is the `--source-site-id` you pass.
Other sites' rows are left as they are.

`--source-site-id` is the site the rows came from. On a remote site, and for central's own pull,
that's the legacy central server's site id, which this query returns:

```
SELECT value_int FROM key_value_store WHERE id = 'SETTINGS_SYNC_CENTRAL_SERVER_SITE_ID';
```

The default `1` is only right when that id is `1`. With a wrong id the reset matches no rows, and
the command doesn't warn you: it only integrates rows that were already waiting.

On central, run the command once for each site that has failures, with `--as-central` (unless the
config sets `server.override_is_central_server: true`). Without it the command translates the way a
remote site does, so central-only data (custom fields, merges, patient `name_store_join`s, `site`)
comes out wrong. This query lists the sites with failures, leaving out ignored rows as
`--errors-only` does:

```
SELECT source_site_id, count(*) FROM sync_buffer
WHERE sync_version = 'V5_V6' AND integration_error IS NOT NULL
  AND (integration_result != 'IGNORED'
       OR (integration_result IS NULL AND integration_error NOT LIKE 'Ignored:%'))
GROUP BY 1;
```

### Replay a dump

Restoring a `sync_buffer` dump and replaying it is three steps: create a database with the schema,
load the dump's data into it, then reintegrate.

**1. Create and migrate the database**

`initialise-database` drops any existing database, creates a fresh one, and applies all migrations
— giving an empty, fully-migrated schema (the `sync_buffer` table is empty at this point):

The database is selected from the configuration `.yaml` files (the `database.database_name` value),
or overridden with the `APP__DATABASE__DATABASE_NAME` environment variable, e.g.
`APP__DATABASE__DATABASE_NAME=my_replay`.

`NOTE` `initialise-database` **drops** the target database if it already exists — point it at a
throwaway replay database, not one you want to keep.

```
# In development
cargo run --bin remote_server_cli --features postgres -- \
  initialise-database

# In production
omSupply-cli initialise-database

# Override just the database name for a throwaway replay db
APP__DATABASE__DATABASE_NAME=my_replay cargo run --bin remote_server_cli --features postgres -- initialise-database

# Or point at a specific config file with --config-path (a global flag, so it goes
# *before* the subcommand). The file is the override layer; a base.yaml must sit in
# the same directory.
cargo run --bin remote_server_cli --features postgres -- --config-path configuration/my_replay.yaml initialise-database
```

`NOTE` `--config-path` drops the database named in that config — don't point it at a config for a
database you want to keep (e.g. a central server's).

**2. Load the dump's data**

The dump contains only `sync_buffer`, so load it data-only with `pg_restore`:

```
pg_restore --dbname=my_replay --data-only --no-owner sync_buffer_dump.dump
```

`NOTE` Do **not** pass `--table=sync_buffer*`. `sync_buffer` is partitioned, and the table glob
matches no data on a `--data-only` restore — omitting it loads the whole (sync_buffer-only) dump
correctly.

**3. Reintegrate**

Reset the buffer's integration state and re-run integration:

`NOTE` need to pass `APP__DATABASE__DATABASE_NAME=my_replay` before the command if you don't want it to pickup db name from yaml
```
# In development
cargo run --bin remote_server_cli --features postgres -- reintegrate-buffer --source-site-id <site id>

# In production
omSupply-cli reintegrate-buffer --source-site-id <site id>
```

### Re-run after fixing a translator

If the buffer is already in the database (e.g. on a site whose records failed to integrate), just
reintegrate — no restore needed:

`NOTE` On a live central server, turn on maintenance mode (Settings > Synchronisation) before
running it, even with `--use-transaction`, and pass `--as-central` (unless the config sets
`server.override_is_central_server: true`). Without maintenance mode the run can integrate a site's
push that has only partly arrived.

```
cargo run --bin remote_server_cli --features postgres -- reintegrate-buffer --source-site-id <site id>

# On central
omSupply-cli reintegrate-buffer --source-site-id <site id> --as-central --errors-only
```

If the fix shipped a database migration, add `--migrate` to apply pending migrations to the
existing database first. Unlike `initialise-database`, this migrates **in place** without dropping
the database, so the buffer and any integrated data are preserved:

```
cargo run --bin remote_server_cli --features postgres -- reintegrate-buffer --source-site-id <site id> --migrate
```

### Scope to specific tables

To re-process only certain tables (e.g. after fixing a single translator), pass `--tables` with a
comma-separated list of `sync_buffer.table_name` values:

```
cargo run --bin remote_server_cli --features postgres -- reintegrate-buffer --source-site-id <site id> --tables item,name
```

Scoping is done purely through the reset: only the listed tables of the `--source-site-id` site are
reset to pending. Rows that are still waiting to be integrated, in any table, are left waiting, so
this run integrates the ones from that site along with the reset rows.

`NOTE` This is a diagnostic shortcut — it does **not** retry records in other tables that failed
before, so a scoped run can fail or produce incomplete data if one of those is a dependency.

### Options

| Flag | Description |
| --- | --- |
| `--source-site-id` | Integrate the V5/V6 buffer rows for this source site (default `1`). See "Which site's rows a run covers" above for how to find it. |
| `--use-transaction` | Wrap integration in a transaction (outer batch, plus a nested transaction per write on Postgres) so the whole batch is atomic. Off by default for speed. Without it, a database that has synced must be in maintenance mode, otherwise the command refuses: processors, push and remote pulls could read a half-integrated batch. A replay database that has never synced is exempt. |
| `--migrate` | Run pending database migrations before reintegrating. |
| `--skip-buffer-reset` | Skip resetting the buffer's integration state — only retry rows that are still pending. |
| `-e`, `--errors-only` | Only retry records of the `--source-site-id` site that previously errored — the reset clears integration state for rows with an `integration_error` (excluding deliberately-ignored rows, which also carry an error message — from 2.x one starting `Ignored:` — and rows whose record has a newer V5/V6 version, from any site, that has already integrated, so the retry doesn't write an old version over it) and leaves successful rows untouched. Rows still waiting to be integrated are integrated as well. Errored rows are already integrated (not pending), so this needs a reset and therefore **conflicts with `--skip-buffer-reset`**. |
| `--tables` | Only reopen rows in these comma-separated `sync_buffer.table_name` values (e.g. `item,name`); rows still waiting in other tables are integrated as well. Defaults to all tables. |
| `--as-central` | Translate and integrate as the central server. Many translators branch on `CentralServerConfig::is_central_server()` (custom fields, categories, merges, patient `name_store_join`s, `site`, ...), so a buffer dumped from a central server must be replayed as central to reproduce what central produced. Also enabled by `server.override_is_central_server: true` in the config file, matching the server. Defaults to remote-site behaviour. The effective mode is logged at the start of the run. |

### Extra

- The reset (when not `--skip-buffer-reset`) drops null-data upsert rows and marks every row of
  the `--source-site-id` site's V5/V6 buffer pending again, so integration reprocesses that site's
  whole buffer. With `--tables` and/or `--errors-only` it re-opens only the matching rows of it.
  Other sites' rows and V7 rows are never touched, and rows still waiting are never marked
  integrated (the reset can still delete waiting null-data upserts).
- The integrator logs per-batch progress at `info` level as it works through the buffer.
- A typo'd `--tables` name simply matches no rows, so nothing is reset or integrated for it.
