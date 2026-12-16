-- 09d-per-vu-data.sql  READ ONLY.  Step 4 of setup/README.md.
--
-- Picks the records the k6 virtual users work on. Ids and counts only. Summaries go to the
-- screen; the full lists go to CSV files for k6 (they hold ids only):
--
--   /tmp/k6-requisitions.csv  editable customer requisitions (status NEW) and internal orders
--                             (status DRAFT) in this site's stores, with line counts and a size bucket
--   /tmp/k6-items.csv         per busy store, items with stock to issue: the item, its first-to-expire
--                             stock line, packs available, how often the store issued it
--   /tmp/k6-patients.csv      per busy store, patients it dispensed to in the window (name ids)
--   /tmp/k6-stocktakes.csv    open stocktakes (NEW, not locked) in the busy stores, with line counts
--
--   sudo -u postgres env PGOPTIONS='-c default_transaction_read_only=on -c statement_timeout=120s -c lock_timeout=5s' \
--     psql -d open-msupply-database -f /tmp/k6sql/09d-per-vu-data.sql
--
-- Reads the store ids from /tmp/k6-busy-stores.txt (written by 09b), or -v stores=ID1,ID2,...
-- Optional: -v from_date=2026-11-21 -v to_date=2026-12-08   window for "issued" and "dispensed to"
--           -v items_per_store=100 -v patients_per_store=50 -v min_packs=10

\set ON_ERROR_STOP on
\pset footer off
\if :{?stores}             \else \set stores `cat /tmp/k6-busy-stores.txt 2>/dev/null` \endif
\if :{?from_date}          \else \set from_date 2026-11-21   \endif
\if :{?to_date}            \else \set to_date   2026-12-08   \endif
\if :{?items_per_store}    \else \set items_per_store 100    \endif
\if :{?patients_per_store} \else \set patients_per_store 50  \endif
\if :{?min_packs}          \else \set min_packs 10           \endif

SELECT (:'stores' = '') AS no_stores \gset
\if :no_stores
  \echo 'No stores: run 09b first, or pass -v stores=ID1,ID2,...'
  \quit
\endif

BEGIN READ ONLY;

\set base 'WITH busy AS (SELECT DISTINCT trim(x) AS store_id FROM unnest(string_to_array(' :'stores' ', '','')) x WHERE trim(x) <> ''''), site AS (SELECT value_int AS site_id FROM key_value_store WHERE id::text = ''SETTINGS_SYNC_SITE_ID''), st AS (SELECT s.id FROM store s JOIN site ON s.site_id = site.site_id WHERE NOT s.is_disabled), win AS (SELECT ' :'from_date' '::date::timestamp AS d0, (' :'to_date' '::date + 1)::timestamp AS d1)'

-- Requisitions a user can edit (server/service/src/requisition_line/*/update.rs in v3.5.0):
-- a customer requisition (RESPONSE) while NEW, unless it is a program one whose approval is
-- pending or denied; an internal order (REQUEST) while DRAFT; and in both, the other party's
-- store is not disabled.
\set reqs :base ', cand AS (SELECT r.id, r.store_id, CASE WHEN r.type::text = ''RESPONSE'' THEN ''customer_requisition'' ELSE ''internal_order'' END AS kind, r.program_id IS NOT NULL AS is_program, r.linked_requisition_id IS NOT NULL AS from_transfer, r.created_datetime::date AS created FROM requisition r JOIN st ON st.id = r.store_id WHERE ((r.type::text = ''RESPONSE'' AND r.status::text = ''NEW'' AND NOT (r.program_id IS NOT NULL AND coalesce(r.approval_status::text, '''') IN (''PENDING'', ''DENIED'', ''DENIED_BY_ANOTHER''))) OR (r.type::text = ''REQUEST'' AND r.status::text = ''DRAFT'')) AND NOT EXISTS (SELECT 1 FROM name_link rnl JOIN name_link snl ON snl.name_id = rnl.name_id JOIN store os ON os.name_link_id = snl.id WHERE rnl.id = r.name_link_id AND os.is_disabled)), sized AS (SELECT c.*, (SELECT count(*) FROM requisition_line l WHERE l.requisition_id = c.id) AS lines, EXISTS (SELECT 1 FROM invoice i WHERE i.requisition_id = c.id) AS has_shipment, c.store_id IN (SELECT store_id FROM busy) AS in_busy_store FROM cand c), req AS (SELECT sized.*, CASE WHEN lines BETWEEN 40 AND 70 THEN ''~50'' WHEN lines BETWEEN 1100 AND 1500 THEN ''~1300'' WHEN lines >= 1800 THEN ''~2000'' ELSE ''other'' END AS bucket FROM sized)'

\echo
\echo '1. Editable requisitions on this site by kind and size (lines: ~50 = 40-70, ~1300 = 1100-1500, ~2000 = 1800+)'
:reqs
SELECT kind, bucket, count(*) AS requisitions,
       count(*) FILTER (WHERE in_busy_store) AS in_busy_stores,
       count(*) FILTER (WHERE NOT has_shipment) AS without_shipment,
       count(DISTINCT store_id) AS stores,
       min(lines) AS min_lines, max(lines) AS max_lines
  FROM req GROUP BY kind, bucket ORDER BY kind, bucket;

\echo
\echo '2. The best candidates in each size: busy store first, then no shipment yet, then newest'
:reqs
, ranked AS (SELECT req.*, row_number() OVER (PARTITION BY kind, bucket
                ORDER BY in_busy_store DESC, has_shipment, created DESC, id) AS rn
               FROM req WHERE bucket <> 'other')
SELECT kind, bucket, id AS requisition_id, store_id, lines, in_busy_store, has_shipment,
       is_program, from_transfer, created
  FROM ranked WHERE rn <= 6 ORDER BY kind, bucket, rn;

COPY (
  :reqs
  SELECT kind, bucket, id AS requisition_id, store_id, lines, in_busy_store, has_shipment,
         is_program, from_transfer, created
    FROM req ORDER BY kind, bucket, in_busy_store DESC, has_shipment, created DESC, id
) TO STDOUT WITH (FORMAT csv, HEADER) \g /tmp/k6-requisitions.csv

-- Items with stock: stock lines with at least min_packs available, not on hold, active item, and
-- not expiring within 30 days of today. Ranked by how often the store issued the item
-- (prescriptions and outbound shipments) in the window.
\set items :base ', pop AS (SELECT i.store_id, il.item_id, count(*) AS issued FROM invoice i JOIN busy ON busy.store_id = i.store_id JOIN win ON i.created_datetime >= win.d0 AND i.created_datetime < win.d1 JOIN invoice_line l ON l.invoice_id = i.id JOIN item_link il ON il.id = l.item_link_id WHERE i.type::text IN (''PRESCRIPTION'', ''OUTBOUND_SHIPMENT'') GROUP BY i.store_id, il.item_id), stock AS (SELECT sl.store_id, il.item_id, sl.id AS stock_line_id, sl.available_number_of_packs AS line_packs, row_number() OVER (PARTITION BY sl.store_id, il.item_id ORDER BY sl.expiry_date NULLS LAST, sl.id) AS fefo, sum(sl.available_number_of_packs) OVER (PARTITION BY sl.store_id, il.item_id) AS item_packs, count(*) OVER (PARTITION BY sl.store_id, il.item_id) AS item_lines FROM stock_line sl JOIN busy ON busy.store_id = sl.store_id JOIN item_link il ON il.id = sl.item_link_id JOIN item it ON it.id = il.item_id WHERE sl.available_number_of_packs >= ' :min_packs ' AND NOT sl.on_hold AND it.is_active AND (sl.expiry_date IS NULL OR sl.expiry_date > current_date + 30)), items AS (SELECT s.store_id, s.item_id, s.stock_line_id, s.line_packs, s.item_packs, s.item_lines, coalesce(p.issued, 0) AS issued, row_number() OVER (PARTITION BY s.store_id ORDER BY coalesce(p.issued, 0) DESC, s.item_packs DESC, s.item_id) AS rank FROM stock s LEFT JOIN pop p ON p.store_id = s.store_id AND p.item_id = s.item_id WHERE s.fefo = 1)'

\echo
\echo '3. Items with stock in each busy store (items = items with a usable stock line; issued = items issued in the window)'
:items
SELECT b.store_id,
       count(i.item_id) AS items_with_stock,
       count(i.item_id) FILTER (WHERE i.issued > 0) AS issued_items_with_stock,
       coalesce(sum(i.item_lines), 0) AS usable_stock_lines,
       (SELECT count(DISTINCT p.item_id) FROM pop p WHERE p.store_id = b.store_id) AS items_issued_in_window
  FROM busy b LEFT JOIN items i ON i.store_id = b.store_id
 GROUP BY b.store_id ORDER BY count(i.item_id) DESC, b.store_id;

COPY (
  :items
  SELECT store_id, rank, item_id, stock_line_id, line_packs, item_packs, issued
    FROM items WHERE rank <= :items_per_store ORDER BY store_id, rank
) TO STDOUT WITH (FORMAT csv, HEADER) \g /tmp/k6-items.csv

-- Patients: those each store dispensed to in the window, most prescriptions first.
\set patients :base ', pp AS (SELECT i.store_id, nl.name_id AS patient_id, count(*) AS prescriptions, max(i.created_datetime) AS last_dispensed FROM invoice i JOIN busy ON busy.store_id = i.store_id JOIN win ON i.created_datetime >= win.d0 AND i.created_datetime < win.d1 JOIN name_link nl ON nl.id = i.name_link_id JOIN name n ON n.id = nl.name_id WHERE i.type::text = ''PRESCRIPTION'' AND n.type::text = ''PATIENT'' AND NOT n.is_deceased AND n.deleted_datetime IS NULL GROUP BY i.store_id, nl.name_id), ranked AS (SELECT pp.*, row_number() OVER (PARTITION BY store_id ORDER BY prescriptions DESC, last_dispensed DESC, patient_id) AS rank FROM pp)'

\echo
\echo '4. Patients per busy store that dispenses (patients dispensed to in the window; stores with none are left out)'
:patients
SELECT store_id, count(*) AS patients, sum(prescriptions) AS prescriptions,
       percentile_disc(0.5) WITHIN GROUP (ORDER BY prescriptions) AS median_per_patient
  FROM ranked GROUP BY store_id ORDER BY count(*) DESC, store_id;

COPY (
  :patients
  SELECT store_id, rank, patient_id, prescriptions FROM ranked
   WHERE rank <= :patients_per_store ORDER BY store_id, rank
) TO STDOUT WITH (FORMAT csv, HEADER) \g /tmp/k6-patients.csv

-- Stocktakes: what a new one in each store would hold, how big real ones were, and open ones.
\set stocktakes :base ', usable AS (SELECT sl.store_id, count(*) AS stock_lines, count(DISTINCT sl.item_link_id) AS item_links FROM stock_line sl JOIN busy ON busy.store_id = sl.store_id WHERE sl.total_number_of_packs > 0 GROUP BY sl.store_id), recent AS (SELECT t.store_id, t.id, (SELECT count(*) FROM stocktake_line l WHERE l.stocktake_id = t.id) AS lines FROM stocktake t JOIN busy ON busy.store_id = t.store_id JOIN win ON t.created_datetime >= win.d0 AND t.created_datetime < win.d1), open AS (SELECT t.store_id, t.id, (SELECT count(*) FROM stocktake_line l WHERE l.stocktake_id = t.id) AS lines, t.created_datetime::date AS created FROM stocktake t JOIN busy ON busy.store_id = t.store_id WHERE t.status::text = ''NEW'' AND NOT t.is_locked)'

\echo
\echo '5. Stocktakes per busy store: stock lines in stock now (a stocktake of all stock), real ones in the window, open ones'
:stocktakes
SELECT b.store_id,
       coalesce(u.stock_lines, 0) AS stock_lines_in_stock,
       (SELECT count(*) FROM recent r WHERE r.store_id = b.store_id) AS created_in_window,
       (SELECT percentile_disc(0.5) WITHIN GROUP (ORDER BY lines) FROM recent r WHERE r.store_id = b.store_id) AS median_lines,
       (SELECT max(lines) FROM recent r WHERE r.store_id = b.store_id) AS max_lines,
       (SELECT count(*) FROM open o WHERE o.store_id = b.store_id) AS open_now,
       (SELECT max(lines) FROM open o WHERE o.store_id = b.store_id) AS open_max_lines
  FROM busy b LEFT JOIN usable u ON u.store_id = b.store_id
 ORDER BY coalesce(u.stock_lines, 0) DESC, b.store_id;

COPY (
  :stocktakes
  SELECT store_id, id AS stocktake_id, lines, created FROM open ORDER BY store_id, created DESC, id
) TO STDOUT WITH (FORMAT csv, HEADER) \g /tmp/k6-stocktakes.csv

\echo
\echo 'Written: /tmp/k6-requisitions.csv /tmp/k6-items.csv /tmp/k6-patients.csv /tmp/k6-stocktakes.csv'
COMMIT;
