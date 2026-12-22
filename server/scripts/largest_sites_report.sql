-- The largest sites on a central server, by the data their stores hold: a target size for a remote site (SQLite, often an Android tablet).
-- Run on central. Read-only (temp tables only). It reads each store table once; progress is printed as NOTICE lines.
-- Usage, see server/performance.md:
--   sudo -u postgres psql -d open-msupply-database < largest_sites_report.sql > ~/largest_sites_report.txt 2>&1
-- About 15 minutes on the largest central server. To count only some sites and get a table of every count
-- for each of them, name them (4 minutes for 8 sites: tables without a store_id index are still read in full):
--   sudo -u postgres psql -d open-msupply-database -v sites=<site id>,<site id> < largest_sites_report.sql > ~/sites.txt 2>&1
--
-- Tables are found at run time, not listed by hand, so new tables (temperature logs, vaccinations, ...) are counted too:
--   * every table with a store_id column, counted per site;
--   * line tables with no store_id, counted through their parent (invoice_line through invoice, ...);
--   * patient names and documents, counted through name_store_join;
--   * everything else is listed with its whole-table size: data a site may receive whatever its stores hold
--     (items, master lists, ...), so a site holds at most that many.
-- sync_buffer and changelog are left out: a site's own copies are roughly the sum of what it holds.
\timing on
\pset pager off

\if :{?sites}
CREATE TEMP TABLE site_store AS
SELECT id AS store_id, site_id FROM store WHERE site_id = ANY (string_to_array(:'sites', ',')::int[]);
\else
CREATE TEMP TABLE site_store AS
SELECT id AS store_id, site_id FROM store WHERE site_id IS NOT NULL;
\endif
ANALYZE site_store;

CREATE TEMP TABLE site_counts (table_name text, site_id int, n bigint);

DO $$
DECLARE
  t text;
  started timestamptz;
  via text[];
BEGIN
  -- Tables with a store_id column. Partitions and views are skipped; a partitioned parent counts all its partitions.
  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace ns ON ns.oid = c.relnamespace AND ns.nspname = 'public'
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'store_id' AND NOT a.attisdropped
    WHERE c.relkind IN ('r', 'p') AND NOT c.relispartition
      AND c.relname NOT IN ('store', 'sync_buffer', 'changelog')
      AND c.relname NOT LIKE 'tmp\_%'
    ORDER BY c.relname
  LOOP
    started := clock_timestamp();
    EXECUTE format(
      'INSERT INTO site_counts SELECT %L, s.site_id, count(*) FROM %I x JOIN site_store s ON s.store_id = x.store_id GROUP BY 2',
      t, t);
    RAISE NOTICE '% done in %', t, clock_timestamp() - started;
  END LOOP;

  -- Line tables with no store_id, through their parent: {line table, column, parent table}.
  FOREACH via SLICE 1 IN ARRAY ARRAY[
    ['invoice_line', 'invoice_id', 'invoice'],
    ['requisition_line', 'requisition_id', 'requisition'],
    ['stocktake_line', 'stocktake_id', 'stocktake'],
    ['rnr_form_line', 'rnr_form_id', 'rnr_form'],
    ['stock_relocation_line', 'stock_relocation_id', 'stock_relocation']
  ] LOOP
    IF EXISTS (SELECT 1 FROM site_counts WHERE table_name = via[1]) THEN
      CONTINUE; -- it has its own store_id
    END IF;
    BEGIN
      started := clock_timestamp();
      EXECUTE format(
        'INSERT INTO site_counts SELECT %L, s.site_id, count(*) FROM %I l JOIN %I p ON p.id = l.%I JOIN site_store s ON s.store_id = p.store_id GROUP BY 2',
        via[1], via[1], via[3], via[2]);
      RAISE NOTICE '% (through %) done in %', via[1], via[3], clock_timestamp() - started;
    EXCEPTION WHEN undefined_table OR undefined_column THEN
      RAISE NOTICE '% skipped: %', via[1], SQLERRM;
    END;
  END LOOP;

  -- Names (patients, customers, suppliers) a site's stores can see, and the documents they own (patient records).
  BEGIN
    started := clock_timestamp();
    INSERT INTO site_counts
    SELECT 'name (through name_store_join)', s.site_id, count(DISTINCT j.name_link_id)
    FROM name_store_join j JOIN site_store s ON s.store_id = j.store_id GROUP BY 2;
    INSERT INTO site_counts
    SELECT 'document (owned by those names)', v.site_id, count(*)
    FROM (SELECT DISTINCT s.site_id, j.name_link_id FROM name_store_join j JOIN site_store s ON s.store_id = j.store_id) v
    JOIN document d ON d.owner_name_link_id = v.name_link_id
    GROUP BY 1, 2;
    RAISE NOTICE 'names and documents done in %', clock_timestamp() - started;
  EXCEPTION WHEN undefined_table OR undefined_column THEN
    RAISE NOTICE 'names and documents skipped: %', SQLERRM;
  END;
END $$;

-- 1. For each table, the site with the most rows, and how many the site with the most invoices has.
--    Different tables can have different largest sites: for a target size, take the largest of each table.
WITH most_invoices AS (
  SELECT site_id FROM site_counts WHERE table_name = 'invoice' ORDER BY n DESC LIMIT 1
), ranked AS (
  SELECT table_name, site_id, n,
         row_number() OVER (PARTITION BY table_name ORDER BY n DESC) AS rank,
         sum(n) OVER (PARTITION BY table_name) AS all_sites,
         count(*) OVER (PARTITION BY table_name) AS sites
  FROM site_counts
)
SELECT r.table_name, r.site_id AS largest_site, r.n AS rows_at_largest_site,
       (SELECT c.n FROM site_counts c
        WHERE c.table_name = r.table_name AND c.site_id = (SELECT site_id FROM most_invoices)) AS rows_at_site_with_most_invoices,
       r.sites AS sites_with_rows, r.all_sites AS rows_all_sites
FROM ranked r
WHERE r.rank = 1
ORDER BY r.n DESC;

-- 2. The ten sites with the most rows across all the tables above.
SELECT site_id, sum(n) AS rows_all_tables,
       max(n) FILTER (WHERE table_name = 'invoice') AS invoices,
       max(n) FILTER (WHERE table_name = 'temperature_log') AS temperature_logs,
       (SELECT count(*) FROM site_store ss WHERE ss.site_id = c.site_id) AS stores
FROM site_counts c
GROUP BY site_id
ORDER BY rows_all_tables DESC
LIMIT 10;

-- 3. Tables not split by site, over 10,000 rows (estimated). A site can receive up to this many,
--    depending on its master lists and what it can see.
SELECT c.relname AS table_name, c.reltuples::bigint AS rows_estimate,
       pg_size_pretty(pg_total_relation_size(c.oid)) AS total_size
FROM pg_class c
JOIN pg_namespace ns ON ns.oid = c.relnamespace AND ns.nspname = 'public'
WHERE c.relkind IN ('r', 'p') AND NOT c.relispartition
  AND c.relname NOT IN ('sync_buffer', 'changelog')
  AND c.relname NOT LIKE 'tmp\_%'
  AND c.relname NOT IN (SELECT split_part(table_name, ' ', 1) FROM site_counts)
  AND c.reltuples > 10000
ORDER BY c.reltuples DESC;

\if :{?sites}
-- 4. Every count, one row per table and a column per site.
SELECT table_name, site_id, n FROM site_counts ORDER BY table_name, site_id \crosstabview table_name site_id n
\endif
