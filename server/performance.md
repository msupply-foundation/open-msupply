# Scale and performance

How big production databases get, how fast the machines they run on are, and how to use those numbers to estimate how long a migration or query will take **before** it ships. Read this when you write or review a migration, or a query over a large table (`sync_buffer`, `changelog`, `requisition_line`, `invoice_line`, `stocktake_line`, `name_store_join`).

Test data is thousands of times smaller than production. A migration that runs in a second in tests can take hours in production, and the site can't be used or sync while it runs. In December 2026, the upgrade of our largest central server from 3.3 to 3.5.0 was on course to take about 10 hours, and our first estimates were wrong by hours because we didn't have the numbers below.

For who uses the system and how many sites and stores they have, see [`usage_and_scale.md`](../usage_and_scale.md).

## The two targets

Check a change against both. They fail in different ways.

| | Large central server | Remote site |
|---|---|---|
| Runs on | Linux, Postgres | Android tablet (Samsung Galaxy Tab A8 is common), SQLite |
| Holds | every store's data, all of `sync_buffer` and `changelog` | its own stores' data |
| Largest known | 367 GB database, 212M `sync_buffer` rows | 1.7M rows of store data, up to 1.3M `requisition_line` rows |
| Slowest operation | random reads (470/s off a cloud disk) | writes into large indexes with UUID keys (6,000–11,000 rows/s) |
| What's slow | the sheer size: a full read of `sync_buffer` is ~200 GB | 3–4 GB of RAM, a CPU 5–16 times slower than a dev laptop, one writer at a time |
| If a migration is slow | every site that syncs with it waits | that site can't be used; users may think the app has hung and restart the tablet |

## Estimating a migration

1. **List the tables it reads and writes**, and look up their sizes for each target below. If a table isn't listed, collect it ([Collecting numbers](#collecting-numbers)).
2. **Work out how it reads each table**, and use that target's rate:
   - Whole table in order: size ÷ sequential read rate.
   - One row at a time (a nested loop, or a lookup per row): rows ÷ random lookup rate.
   - Rewrites every row (`UPDATE` without a selective `WHERE`, a column type change, a default that isn't constant, a SQLite table rebuild): rows ÷ rewrite rate.
3. **Multiply by the number of passes.** Each statement that filters `sync_buffer` by `table_name` is one full read of it on a database without a `table_name` index. The fragment `add_sync_buffer_table_name_index` adds one, in 3.3.4, 3.4.3 and 3.5.1; count on it only for sites that have it in `migration_fragment_log`. Two such statements in one fragment are two full reads.
4. **Check the plan.** On Postgres, run `EXPLAIN` on a database of production size, because the plan depends on the table's size. Without one, say so, and assume rows are read one at a time wherever the query looks them up by a join or a subquery. On SQLite, run `EXPLAIN QUERY PLAN` on any database: SQLite sites never run `ANALYZE`, so the plan doesn't depend on size.
5. **Add up the fragments in the release.** A release has dozens. The 3.4.0 → 3.5.0 upgrade had about 10 that each read the whole `sync_buffer`.

If the total is more than a few minutes on either target, change the migration, or agree with the team how the upgrade will be run.

General rules, for both targets:

- **An `UPDATE` with no `WHERE` on a large table needs a reason.** Update only the rows that change, or make the new column nullable and read it with `COALESCE`.
- **Grouping or joining over all of a table's history in `sync_buffer` needs a reason.** Find the few rows you need first, then check them.
- **Think about which sites the migration does anything on.** A fragment for remote sites that also runs on central still costs central the full read, and the other way round.
- **Each fragment runs in its own transaction.** A stopped upgrade rolls back only the fragment that was running, and starts again from it.

## Large central server: Postgres on Linux

### Largest known

Measured 18 December 2026 with [`scripts/scale_report.sql`](scripts/scale_report.sql), after the upgrade to 3.5.0.

- **Server:** Postgres 18.4, 8 cores, 24 GB RAM, cloud disk.
- **Postgres settings:** `shared_buffers` 8 GB, `effective_cache_size` 18 GB, `work_mem` 16 MB, `maintenance_work_mem` 1.5 GB, `random_page_cost` 1.1, 4 parallel workers per query.
- **Database size:** 367 GB.

#### Tables

"Rows" is the table's own data, without TOAST or indexes. The database holds about 3,300 stores, 2.1M names and 5,600 items.

| Table | Rows | Rows size | Indexes | Total | Bytes per row |
|---|---|---|---|---|---|
| `sync_buffer` | 212M | 197 GB | 14 GB | 211 GB | ~1,000 |
| `changelog` | 190M | 39 GB | 15 GB | 54 GB | 222 |
| `requisition_line` | 79M | 45 GB | 9.8 GB | 54 GB | 610 |
| `stocktake_line` | 34M | 8.2 GB | 4.1 GB | 12 GB | 260 |
| `system_log` | 21M | 6.5 GB | 1.2 GB | 7.7 GB | 331 |
| `invoice_line` | 16M | 5.3 GB | 2.8 GB | 8.1 GB | 369 |
| `indicator_value` | 13M | 2.9 GB | 1.5 GB | 4.3 GB | 243 |
| `item_store_join` | 8.5M | 1.3 GB | 1.7 GB | 3.0 GB | 169 |
| `invoice` | 6.3M | 2.3 GB | 1.7 GB | 4.0 GB | 400 |
| `name_store_join` | 5.3M | 756 MB | 798 MB | 1.5 GB | 150 |
| `stock_line` | 5.2M | 1.2 GB | 1.0 GB | 2.3 GB | 254 |
| `name` | 2.1M | 786 MB | 516 MB | 1.3 GB | 384 |
| `name_link` | 2.1M | 212 MB | 315 MB | 527 MB | 104 |
| `user_permission` | 1.9M | 285 MB | 185 MB | 471 MB | 157 |
| `requisition` | 825k | 340 MB | 181 MB | 521 MB | 432 |
| `stocktake` | 504k | 140 MB | 104 MB | 243 MB | 291 |
| `activity_log` | 498k | 128 MB | 68 MB | 196 MB | 269 |

`sync_buffer` has 2 partitions: `sync_buffer_archive` (integrated, ~210M rows) and `sync_buffer_pending` (~1.8M rows). `changelog` has 156 partitions by cursor range.

#### `sync_buffer` and `changelog` by table

Estimated from Postgres's statistics, so approximate. `sync_buffer` uses the legacy mSupply table names for V5/V6 records, and holds every version of a record it has received, so it can have more rows than the OMS table.

| Records | In `sync_buffer` | In `changelog` |
|---|---|---|
| Requisition lines | 84M (`requisition_line`) | 78M |
| Stocktake lines | 39M (`Stock_take_lines`) + 1.9M (`stocktake_line`, V7) | 35M |
| Invoice lines | 17M (`trans_line`) + 210k (`invoice_line`, V7) | 16M |
| Indicator values | 13M | 13M |
| Stock lines | 10M (`item_line`) | 5.8M |
| User stores | 9.7M (`user_store`) | — |
| Item store joins | 9.3M | 8.6M |
| Invoices | 7.8M (`transact`) | 6.5M |
| Names | 5.6M | 2.9M |
| Name store joins | 5.3M | 6.5M |
| Users | 1.9M (`user`) | 990k (`user_account`) |
| Requisitions | 1.4M | 990k |

#### Things that aren't obvious from the schema

- **`sync_buffer.data` is stored in the row, not out of line.** `sync_buffer` had 197 GB of rows and only 181 MB stored separately (TOAST). So any query that has to look at every `sync_buffer` row reads about 200 GB, even if it selects only `table_name`.
- **`sync_buffer` keeps every record ever received.** It only grows. A migration that reads it by `table_name` reads the whole archive unless there's an index on `table_name` (the fragment `add_sync_buffer_table_name_index`, from 3.3.4).
- **`sync_buffer_pending` isn't a backlog.** On that server, 1.5M of its 1.8M rows were `log` records, and most of the rest were other tables OMS has no translator for. They stay pending for good.
- **Requisition lines are the largest OMS table**, larger than invoice lines and stocktake lines put together. A migration that touches every requisition line rewrites 45 GB.

### How fast it is

| What | Rate on that server | Example |
|---|---|---|
| Reading a table in order (sequential scan) | ~320 MB/s | the whole `sync_buffer` archive in 10–13 minutes |
| Reading rows one at a time by key (random reads) | ~470 rows/s, ~4 MB/s | 5M primary key lookups ≈ 3 hours |
| Reading scattered rows through an index (bitmap heap scan) | ~25 MB/s | slower than reading the whole table in order |
| `UPDATE` with no `WHERE` on a large table | ~9,500 rows/s | 78M `requisition_line` rows in 2h16m |
| `CREATE INDEX CONCURRENTLY` on the `sync_buffer` archive | ~21 min, plus waits | gave a 1.4 GB index on `table_name` |
| `ADD COLUMN` that's nullable or has a constant default | instant | no rewrite |

Random reads are about 80 times slower than reading in order. Most of the surprises came from a plan that read rows one at a time.

### Postgres pitfalls

- **Postgres has no statistics on a partitioned parent** (`sync_buffer`, `changelog`). Autovacuum analyses the partitions but not the parent, so a `GROUP BY` over the parent is estimated at 200 groups, which leads to nested loops with a random read per group. Run `ANALYZE sync_buffer` at the start of the fragment, or write the query so it doesn't join back to `sync_buffer` (for example `DISTINCT ON (record_id) … ORDER BY record_id, cursor DESC` reads the fields it needs in one pass).
- In `EXPLAIN`, look for `Nested Loop` over `sync_buffer`, `changelog` or another large table; `rows=200` on a `GROUP BY` over a partitioned table; `Seq Scan` on `sync_buffer_archive` where you expected an index.
- **`CREATE INDEX CONCURRENTLY`** has to be run on each partition, and won't finish while a migration's transaction is open.
- **A rewrite leaves work for autovacuum.** After the `requisition_line` rewrite, autovacuum was cleaning up 78M old row copies while the next fragments ran, competing with them for the disk.

### Slow patterns and what to do instead

Each of these was a migration in the 3.4.0 and 3.5.0 upgrade of the largest central server (details in open-msupply-internal#3367). The time is what it took, or would have taken, on that server.

| Pattern | Cost on the largest central | Instead |
|---|---|---|
| `UPDATE` with no `WHERE` on a large table | 2h16m for 78M `requisition_line` rows | Update only the rows that need a value. Make the new column nullable and read it with `COALESCE`, or give it a constant default. |
| Filtering `sync_buffer` by `table_name` without an index | 12–19 min a statement, ~10 in one upgrade | Count on the `table_name` index only on sites that have it. Combine the statements so the table is read once. |
| `GROUP BY` or a join over a partitioned table (`sync_buffer`, `changelog`) | ~3h a statement: Postgres planned for 200 groups, got 5M, and read each one from disk | `ANALYZE` the parent first, or use `DISTINCT ON (record_id) … ORDER BY record_id, cursor DESC` so it's one pass with no join back. |
| Grouping a table's whole history to find a few rows | 15–50 min to group 10M rows and find none | Find the candidate rows first with a selective filter, then check only those. |
| Finding the latest version of every record to requeue a few | 15–30 min over 4.2M rows to requeue 42k | Same: narrow first, and check whether the migration has anything to do on this kind of site before doing the work. |

## Remote site: SQLite on an Android tablet

### Largest known

Measured 22 December 2026 with [`scripts/largest_sites_report.sql`](scripts/largest_sites_report.sql) on our largest central server: the eight remote sites with the most rows. Each has one store. The central server's own site (330 stores hosted on central) and the legacy mSupply central server's site are left out: neither is a tablet.

The largest of each table, which may be at different sites:

| Table | Largest at one site | Typical at the largest sites |
|---|---|---|
| `requisition_line` | 1.26M | 560k–1.26M |
| `name_store_join`, and the names they join | 604k | under 100, except at 2 sites that see ~600k names each |
| `stocktake_line` | 449k | 30k–450k |
| `indicator_value` | 151k | 29k–151k |
| `invoice_line` | 60k | 19k–60k |
| `invoice` | 13k | 5k–13k |
| `requisition` | 11k | 4k–11k |
| `stock_line` | 6.2k | 1.6k–6.2k |
| `item_store_join` | 4.1k | 2.7k–4.1k |
| `stocktake` | 800 | 200–800 |

- **The largest site holds 1.7M rows** across its store tables. The next seven hold 0.9–1.3M.
- **Requisition lines are most of it,** as on central: about 100 lines per requisition.
- **A few sites see hundreds of thousands of names** (patients, through `name_store_join`), with almost no stock data. Size a change to names or `name_store_join` against those, not the sites with the most invoices.
- **Data not split by store** is small: 13k `master_list_line` rows, and at most the 2M rows in `name_link` (each site gets only the names it can see).
- **No temperature logs, patient documents or vaccinations** are on this central server, so these sites show none. A client that uses cold chain or programs will have more, so collect from its central server before relying on these numbers for those tables.
- **`sync_buffer` and `changelog` aren't counted.** A site's `sync_buffer` holds at least one row for each record it received when it was set up, so expect roughly as many rows as above, at about 1 KB each: 2 GB or so for the largest site. That's more than the tablet can keep in RAM.

What that means on a Tab A8 for the largest site, using the rates below:

| Migration | Time |
|---|---|
| `UPDATE` every `requisition_line` row | ~13 s |
| Rebuilding `requisition_line` (SQLite's way to change a column) | ~2 min, ~1 min with a 64 MB cache |
| `CREATE INDEX` on `requisition_line` | ~5 s |
| Reading `sync_buffer` by `table_name` with no index (~2 GB, not in RAM) | ~45 s a statement, at ~45 MB/s |

So a single change to `requisition_line` is fine on a tablet, but ten fragments that each read `sync_buffer` without an index, as the 3.4.0–3.5.0 upgrade had, would take about 8 minutes. The `sync_buffer` figure is an estimate from the size above, not a measured run.

### How fast it is

Measured 18 and 22 December 2026 on a Samsung Galaxy Tab A8 (SM-X200: UNISOC T618, 3.4 GB RAM, Android 14) with [`scripts/sqlite_bench/`](scripts/sqlite_bench/). The tables are 1M rows: a requisition line-shaped table of 691 MB, and a `sync_buffer`-shaped one of about 1 GB, so 1.7 GB of database in all.

| What | Rate on the tablet | 1M rows took | Compared to an M-series Mac |
|---|---|---|---|
| Storage, reading in order | 120 MB/s | | |
| Storage, random 4 KB reads | ~2,900/s | | |
| Full scan, table cached in RAM | 270–450 MB/s | 1.5–2.5 s for 691 MB | 1.5–2.4× slower |
| Full scan, table read from storage | 40–55 MB/s | 18–24 s for 1 GB | (the Mac had it cached) |
| Random primary key lookups | ~60,000/s | | 5× slower |
| `UPDATE` every row, no `WHERE` | ~100,000 rows/s | 10 s | 5× slower |
| `UPDATE` 10% of rows, `WHERE` on an unindexed column | | 9 s | 10× slower |
| `ADD COLUMN` with a default | instant | 0.2 s | |
| `CREATE INDEX` on two columns | ~250,000 rows/s | 4 s | 7× slower |
| Rebuilding a table (copy into a new table, rebuild 3 indexes) | ~11,000 rows/s | 90 s | 16× slower |
| Inserting rows with UUID primary keys and 2 indexes, one transaction | ~5,800 rows/s | 173 s | 14× slower |
| Inserting rows with an integer key (`sync_buffer`) | ~45,000 rows/s | 22 s | 7× slower |
| `json_extract` on every row of a cached 1 GB table | ~340,000 rows/s | 3 s | 6× slower |
| Single-row transactions | ~600/s, 1.6 ms each | | 16× slower |

What this means:

- **Reads are fine while the data fits in RAM, and slow once it doesn't.** The tablet has 3.4 GB, shared with Android and the app. The `sync_buffer`-shaped table came out of storage at 40–55 MB/s, though the storage can do 120 MB/s reading in order: SQLite reads a page at a time, and the table was partly in pages freed by an earlier table rebuild, so it was scattered through the file, as a tablet's `sync_buffer` likely is after a few upgrades. Two runs were measured, and the tablet may still have held some of it in RAM, so treat the range as rough.
- **Writing into large indexes with random keys is the slow part.** Our primary keys are UUIDs, so each insert lands on a random page of the index. With SQLite's default page cache of about 2 MB (the server doesn't set `cache_size`), almost every one misses. That's why inserts and table rebuilds run at 6,000–11,000 rows/s, about as slow as the central server's `UPDATE`.
- **A bigger page cache halves the slow writes.** Run again with `PRAGMA cache_size` at 64 MB on 22 December 2026, the same tablet took 67 s for the UUID insert (was 173 s) and 47 s for the table rebuild (was 90 s). Every other step was within 10% of the default. The cache size applies to each connection and the server's pool holds up to 10, so setting it for all of them could cost up to 640 MB on a 3.4 GB tablet. Setting it on the connection that runs migrations and sync integration would get the gain without that. Not changed in the server yet.
- **A dev laptop is 5–16 times faster.** A migration that takes 10 seconds on your laptop, with a remote site's data, can take 2–3 minutes on a tablet.

### SQLite pitfalls

- **One writer at a time.** While a fragment runs, nothing else can write: not sync, not the UI.
- **`ALTER TABLE` can only add, rename or drop columns.** Changing a column's type or constraints means copying the whole table into a new one and rebuilding its indexes. That costs a full rewrite, even when Postgres would do the same change instantly.
- **No `CONCURRENTLY`, no parallel workers.** An index build or a scan uses one core and blocks writes until it's done.
- **`EXPLAIN QUERY PLAN`** shows `SCAN <table>` for a full read and `SEARCH <table> USING INDEX` for a lookup. A `SCAN` of a large table inside a loop is the SQLite form of the nested loop problem.

## Collecting numbers

When you add numbers, say when they were measured and describe the server or device (largest central of a client, largest remote site, Galaxy Tab A8, and so on) rather than naming the client or host.

### Table sizes on a central server

Copy [`scripts/scale_report.sql`](scripts/scale_report.sql) to the server and run it. It only reads statistics Postgres already keeps, so it takes a second or two and is safe on a live server. It reports the Postgres settings, every table's rows and sizes (partitions added up into their parent, with TOAST, index size and bytes per row), and estimated counts per `table_name` in `sync_buffer` and `changelog`.

```bash
sudo -u postgres psql -d open-msupply-database < scale_report.sql > ~/scale_report.txt 2>&1; cat ~/scale_report.txt
```

The disk's sequential read rate, read straight from disk rather than from the cache. Pick any file of a few GB on the database's disk:

```bash
sudo dd if=<a large file on the database disk> of=/dev/null bs=1M count=4096 iflag=direct
```

### The largest sites on a central server

[`scripts/largest_sites_report.sql`](scripts/largest_sites_report.sql) counts, for each site, the rows its stores hold in every table with a `store_id` column. It finds those tables when it runs, so tables added later (temperature logs, vaccinations) are counted without editing it. It also counts line tables through their parent, and the names and patient documents a site's stores can see. It prints:

1. For each table, the site with the most rows, and the count at the site with the most invoices. The largest site isn't the same for every table: a cold chain site can have few invoices and millions of temperature logs. For a target size, take the largest of each table.
2. The ten sites with the most rows across all those tables.
3. Tables not split by site (items, master lists and other data sent to every site), with their whole size. A site holds at most that many.

It's read-only, but it reads every store table once: 15 minutes on the largest central server, most of it on the three line tables. It prints a line as it finishes each table. To count only some sites, name them with `-v sites=…`; it then also prints every table's count for each of them. That took 4 minutes for 8 sites: tables with an index on `store_id` are quick, but the rest, and the line tables, are still read in full.

```bash
sudo -u postgres psql -d open-msupply-database < largest_sites_report.sql > ~/largest_sites_report.txt 2>&1; cat ~/largest_sites_report.txt
```

### SQLite speed on a device

[`scripts/sqlite_bench/`](scripts/sqlite_bench/) builds a small benchmark with the SQLite the server ships with and the same pragmas (WAL, `synchronous = NORMAL`). It times the operations above on a table shaped like `requisition_line` and one shaped like `sync_buffer`: inserts, a full scan, random lookups, an `UPDATE` with no `WHERE`, adding a column, building an index, rebuilding a table, `json_extract` over every row, and single-row commits.

```bash
server/scripts/sqlite_bench/run.sh android 1000000   # device on adb, with USB debugging allowed; needs the Android NDK
server/scripts/sqlite_bench/run.sh local 1000000     # this machine, to compare
```

`CACHE_KIB=65536` sets SQLite's page cache to 64 MB (the server leaves the ~2 MB default) and `SKIP_IO=1` skips the Android storage test, to compare cache sizes.

The 1M row run needs about 4 GB free on the device and takes about 6 minutes on a Tab A8. It runs in `/data/local/tmp`, which is on the same storage as the app's data, and deletes its files afterwards.
