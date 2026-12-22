-- Scale report for an open mSupply Postgres database.
-- Reads only statistics Postgres already keeps: takes a second or two and is safe on a live server.
-- Usage, see server/performance.md:
--   sudo -u postgres psql -d open-msupply-database < scale_report.sql > ~/scale_report.txt 2>&1
\timing on
\pset pager off
SELECT version();
SELECT name, setting, unit FROM pg_settings WHERE name IN ('shared_buffers','work_mem','maintenance_work_mem','effective_cache_size','max_parallel_workers_per_gather','random_page_cost','effective_io_concurrency');
SELECT pg_size_pretty(pg_database_size(current_database())) AS database_size;

-- Tables by size, partitions added up into their parent
WITH t AS (
  SELECT c.oid, COALESCE((SELECT i.inhparent::regclass::text FROM pg_inherits i WHERE i.inhrelid = c.oid), c.relname) AS tbl
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r'
)
SELECT tbl, count(*) AS partitions, sum(s.n_live_tup) AS live_rows,
       pg_size_pretty(sum(pg_relation_size(t.oid))) AS rows_size,
       pg_size_pretty(sum(pg_total_relation_size(t.oid) - pg_relation_size(t.oid) - pg_indexes_size(t.oid))) AS toast_size,
       pg_size_pretty(sum(pg_indexes_size(t.oid))) AS index_size,
       pg_size_pretty(sum(pg_total_relation_size(t.oid))) AS total,
       round(sum(pg_relation_size(t.oid)) / nullif(sum(s.n_live_tup), 0)) AS bytes_per_row
FROM t JOIN pg_stat_user_tables s ON s.relid = t.oid
GROUP BY tbl ORDER BY sum(pg_total_relation_size(t.oid)) DESC LIMIT 40;

-- Most common table_name values in sync_buffer and changelog, estimated from statistics
SELECT i.inhparent::regclass AS parent, v.table_name, round(sum(v.freq * c.reltuples)) AS approx_rows
FROM pg_inherits i
JOIN pg_class c ON c.oid = i.inhrelid
JOIN pg_stats s ON s.tablename = c.relname AND s.attname = 'table_name'
CROSS JOIN LATERAL unnest(s.most_common_vals::text::text[], s.most_common_freqs) AS v(table_name, freq)
WHERE i.inhparent IN ('sync_buffer'::regclass, 'changelog'::regclass)
GROUP BY 1, 2 ORDER BY 1, 3 DESC;
