// SQLite micro-benchmark for estimating migration and query times on a remote site.
// Mirrors the operations that were slow on large central servers (see server/performance.md),
// using the same SQLite build and pragmas as the server. Build and run with ./run.sh.
//
// Usage: bench <database path> <rows> [cache KiB]
// cache KiB sets PRAGMA cache_size; leave it out for SQLite's default (~2 MB), which is what the server uses.
// Prints one tab-separated line per step: step, rows, seconds, rows/s, MB/s (where it means something).

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <sys/stat.h>
#include "sqlite3.h"

static sqlite3 *db;
static const char *path;
static long cache_kib;

static double now(void) {
  struct timespec t;
  clock_gettime(CLOCK_MONOTONIC, &t);
  return t.tv_sec + t.tv_nsec / 1e9;
}

static void exec(const char *sql) {
  char *err = NULL;
  if (sqlite3_exec(db, sql, NULL, NULL, &err) != SQLITE_OK) {
    fprintf(stderr, "error: %s\n  in: %s\n", err, sql);
    exit(1);
  }
}

static double file_mb(void) {
  struct stat st;
  return stat(path, &st) == 0 ? st.st_size / 1048576.0 : 0;
}

// Pages in use, not the file's size: a dropped table's pages stay in the file (auto_vacuum is off)
// and the next table fills them first, so file growth undercounts it.
static long pragma_long(const char *sql);
static double used_mb(void) {
  return (pragma_long("PRAGMA page_count") - pragma_long("PRAGMA freelist_count")) * (double)pragma_long("PRAGMA page_size") / 1048576.0;
}

static void report(const char *step, long rows, double secs, double mb) {
  printf("%s\t%ld\t%.2f\t%.0f\t", step, rows, secs, rows > 0 && secs > 0 ? rows / secs : 0);
  if (mb > 0 && secs > 0) printf("%.1f", mb / secs);
  printf("\n");
  fflush(stdout);
}

// Deterministic 32 hex char id for row i, so lookups can find rows without storing ids.
static void make_id(long i, char *out) {
  unsigned long long h = (unsigned long long)i * 0x9E3779B97F4A7C15ULL + 0x632BE59BD9B4E019ULL;
  unsigned long long g = h ^ (h >> 29) ^ ((unsigned long long)i << 17);
  sprintf(out, "%016llx%016llx", h, g);
}

static void open_db(void) {
  if (sqlite3_open(path, &db) != SQLITE_OK) { fprintf(stderr, "cannot open %s\n", path); exit(1); }
  // Same as server/repository/src/database_settings.rs
  exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;");
  if (cache_kib > 0) {
    char sql[64]; snprintf(sql, sizeof sql, "PRAGMA cache_size = -%ld;", cache_kib);
    exec(sql);
  }
}

static void reopen(void) {
  exec("PRAGMA wal_checkpoint(TRUNCATE);");
  sqlite3_close(db);
  open_db();
}

static long pragma_long(const char *sql) {
  sqlite3_stmt *s;
  sqlite3_prepare_v2(db, sql, -1, &s, NULL);
  long n = sqlite3_step(s) == SQLITE_ROW ? sqlite3_column_int64(s, 0) : -1;
  sqlite3_finalize(s);
  return n;
}

static long count(const char *sql) {
  sqlite3_stmt *s;
  sqlite3_prepare_v2(db, sql, -1, &s, NULL);
  long n = sqlite3_step(s) == SQLITE_ROW ? sqlite3_column_int64(s, 0) : -1;
  sqlite3_finalize(s);
  return n;
}

int main(int argc, char **argv) {
  if (argc < 3) { fprintf(stderr, "usage: %s <db path> <rows> [cache KiB]\n", argv[0]); return 1; }
  path = argv[1];
  long n = atol(argv[2]);
  cache_kib = argc > 3 ? atol(argv[3]) : 0;
  remove(path);
  char wal[1024]; snprintf(wal, sizeof wal, "%s-wal", path); remove(wal);
  char shm[1024]; snprintf(shm, sizeof shm, "%s-shm", path); remove(shm);
  srand(42);
  open_db();
  printf("# sqlite %s, %ld rows, cache %s%ld KiB\n", sqlite3_libversion(), n, cache_kib ? "" : "default ", cache_kib ? cache_kib : 2000L);
  printf("step\trows\tseconds\trows_per_s\tMB_per_s\n");

  // A table shaped like requisition_line: text uuid primary key, two indexes, ~600 bytes a row.
  exec("CREATE TABLE line (id TEXT PRIMARY KEY NOT NULL, parent_id TEXT NOT NULL, item_id TEXT NOT NULL, "
       "store_id TEXT NOT NULL, qty REAL, amc REAL, forecast REAL, comment TEXT, pad TEXT);"
       "CREATE INDEX line_parent ON line (parent_id); CREATE INDEX line_item ON line (item_id);");
  char pad[401]; memset(pad, 'x', 400); pad[400] = 0;
  char id[33], parent[33], item[33];
  double t = now();
  exec("BEGIN");
  sqlite3_stmt *ins;
  sqlite3_prepare_v2(db, "INSERT INTO line VALUES (?, ?, ?, 'store', ?, ?, 0, 'comment', ?)", -1, &ins, NULL);
  for (long i = 0; i < n; i++) {
    make_id(i, id); make_id(n + i / 20, parent); make_id(2 * n + rand() % 5000, item);
    sqlite3_bind_text(ins, 1, id, -1, SQLITE_STATIC);
    sqlite3_bind_text(ins, 2, parent, -1, SQLITE_STATIC);
    sqlite3_bind_text(ins, 3, item, -1, SQLITE_STATIC);
    sqlite3_bind_double(ins, 4, rand() % 1000);
    sqlite3_bind_double(ins, 5, (i % 10 == 0) ? 0 : rand() % 500);
    sqlite3_bind_text(ins, 6, pad, -1, SQLITE_STATIC);
    sqlite3_step(ins); sqlite3_reset(ins);
  }
  sqlite3_finalize(ins);
  exec("COMMIT");
  reopen();
  double mb = used_mb();
  report("insert_rows_one_transaction", n, now() - t, mb);
  printf("# line table and indexes: %.0f MB, %.0f bytes a row\n", mb, mb * 1048576 / n);

  t = now();
  long c = count("SELECT count(*) FROM line WHERE comment LIKE '%zzz%'");
  report("full_scan_unindexed_filter", n, now() - t, mb);
  (void)c;

  long lookups = n < 100000 ? n : 100000;
  sqlite3_stmt *sel;
  sqlite3_prepare_v2(db, "SELECT qty FROM line WHERE id = ?", -1, &sel, NULL);
  t = now();
  for (long i = 0; i < lookups; i++) {
    make_id(((long)rand() * 7919L) % n, id);
    sqlite3_bind_text(sel, 1, id, -1, SQLITE_STATIC);
    sqlite3_step(sel); sqlite3_reset(sel);
  }
  sqlite3_finalize(sel);
  report("random_primary_key_lookups", lookups, now() - t, 0);

  t = now();
  c = count("SELECT count(*) FROM (SELECT parent_id, MAX(qty) FROM line GROUP BY parent_id)");
  report("group_by_indexed_column", n, now() - t, mb);

  t = now();
  exec("ALTER TABLE line ADD COLUMN extra REAL DEFAULT 0");
  report("add_column_with_default", n, now() - t, 0);

  t = now();
  exec("UPDATE line SET forecast = amc");
  reopen();
  report("update_every_row_no_where", n, now() - t, mb);

  t = now();
  exec("UPDATE line SET forecast = 1 WHERE amc = 0");
  reopen();
  report("update_10pct_rows_unindexed_where", n, now() - t, mb);

  t = now();
  exec("CREATE INDEX line_store_item ON line (store_id, item_id)");
  reopen();
  report("create_index_two_columns", n, now() - t, 0);

  // How SQLite migrations change a column type or drop a constraint: copy into a new table.
  t = now();
  exec("BEGIN;"
       "CREATE TABLE line_new (id TEXT PRIMARY KEY NOT NULL, parent_id TEXT NOT NULL, item_id TEXT NOT NULL, "
       "store_id TEXT NOT NULL, qty REAL, amc REAL, forecast REAL, comment TEXT, pad TEXT, extra REAL);"
       "INSERT INTO line_new SELECT * FROM line;"
       "DROP TABLE line; ALTER TABLE line_new RENAME TO line;"
       "CREATE INDEX line_parent ON line (parent_id); CREATE INDEX line_item ON line (item_id);"
       "CREATE INDEX line_store_item ON line (store_id, item_id);"
       "COMMIT;");
  reopen();
  report("rebuild_table_copy_and_reindex", n, now() - t, mb);

  // A table shaped like sync_buffer: integer cursor, ~1 KB JSON per record.
  exec("CREATE TABLE sb (cursor INTEGER PRIMARY KEY, record_id TEXT NOT NULL, table_name TEXT NOT NULL, data TEXT NOT NULL)");
  double before = used_mb();
  t = now();
  exec("BEGIN");
  sqlite3_prepare_v2(db, "INSERT INTO sb (record_id, table_name, data) VALUES (?, ?, ?)", -1, &ins, NULL);
  char json[1200];
  for (long i = 0; i < n; i++) {
    make_id(i % (n / 3 + 1), id);
    snprintf(json, sizeof json, "{\"ID\":\"%s\",\"inactive\":%s,\"name_ID\":\"%s\",\"store_ID\":\"store\",\"pad\":\"%s%s\"}",
             id, (i % 50 == 0) ? "true" : "false", id, pad, pad);
    sqlite3_bind_text(ins, 1, id, -1, SQLITE_STATIC);
    sqlite3_bind_text(ins, 2, (i % 4 == 0) ? "name_store_join" : "trans_line", -1, SQLITE_STATIC);
    sqlite3_bind_text(ins, 3, json, -1, SQLITE_STATIC);
    sqlite3_step(ins); sqlite3_reset(ins);
  }
  sqlite3_finalize(ins);
  exec("COMMIT");
  reopen();
  double sb_mb = used_mb() - before;
  report("insert_sync_buffer_rows", n, now() - t, sb_mb);
  printf("# sync_buffer table: %.0f MB, %.0f bytes a row, partly in pages freed by the rebuild\n", sb_mb, sb_mb * 1048576 / n);

  t = now();
  c = count("SELECT count(*) FROM sb WHERE table_name = 'name_store_join'");
  report("sync_buffer_by_table_name_no_index", n, now() - t, sb_mb);

  t = now();
  c = count("SELECT count(*) FROM sb WHERE json_extract(data, '$.inactive') = 1");
  report("sync_buffer_json_extract_every_row", n, now() - t, sb_mb);

  t = now();
  c = count("SELECT count(*) FROM (SELECT record_id, MAX(cursor) FROM sb WHERE table_name = 'name_store_join' GROUP BY record_id)");
  report("sync_buffer_latest_per_record_no_index", n / 4, now() - t, sb_mb);

  t = now();
  exec("CREATE INDEX sb_table_name ON sb (table_name)");
  reopen();
  report("sync_buffer_create_table_name_index", n, now() - t, 0);

  t = now();
  c = count("SELECT count(*) FROM sb WHERE table_name = 'name_store_join'");
  report("sync_buffer_by_table_name_with_index", n / 4, now() - t, 0);

  // Many small transactions, like integrating records or saving from the UI one at a time.
  long commits = 1000;
  t = now();
  for (long i = 0; i < commits; i++) {
    char sql[200];
    make_id(i, id);
    snprintf(sql, sizeof sql, "UPDATE line SET qty = qty + 1 WHERE id = '%s'", id);
    exec(sql);
  }
  report("single_row_commits", commits, now() - t, 0);

  printf("# total database file: %.0f MB\n", file_mb());
  sqlite3_close(db);
  return 0;
}
