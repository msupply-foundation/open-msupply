-- 09b-busy-stores.sql  READ ONLY.  Step 2 of setup/README.md.
--
-- Picks the stores on this site that are busiest in CIV's peak hours, from what users did in
-- them: prescriptions and outbound shipments created, inbound shipments received, internal orders
-- created, customer requisitions finalised, stocktakes created. Weekdays only. Ids and counts
-- only. Times are as stored (UTC; Côte d'Ivoire is UTC+0, so the same as CIV's log time).
--
--   sudo -u postgres env PGOPTIONS='-c default_transaction_read_only=on -c statement_timeout=120s -c lock_timeout=5s' \
--     psql -d open-msupply-database -f /tmp/k6sql/09b-busy-stores.sql
--
-- Optional: -v from_date=2026-11-21 -v to_date=2026-12-08 -v peak_hours=11,12 -v n_stores=46
--
-- Writes (as the postgres user, on the database host):
--   /tmp/k6-busy-stores.txt  the n_stores busiest store ids, busiest first, comma separated:
--                            the input to 09c, 09d and 09e
--   /tmp/k6-busy-stores.csv  the same stores with their counts

\set ON_ERROR_STOP on
\pset footer off
\if :{?from_date}  \else \set from_date  2026-11-21 \endif
\if :{?to_date}    \else \set to_date    2026-12-08 \endif
\if :{?peak_hours} \else \set peak_hours 11,12      \endif
\if :{?n_stores}   \else \set n_stores   46         \endif

BEGIN READ ONLY;

-- One row per user action in a store on this site, in the window. Reused by every query below.
\set events 'WITH site AS (SELECT value_int AS site_id FROM key_value_store WHERE id::text = ''SETTINGS_SYNC_SITE_ID''), st AS (SELECT s.id, s.store_mode::text AS store_mode FROM store s JOIN site ON s.site_id = site.site_id WHERE NOT s.is_disabled), win AS (SELECT ' :'from_date' '::date AS d0, (' :'to_date' '::date + 1)::timestamp AS d1), ev0 AS (SELECT i.store_id, ''prescription'' AS kind, i.created_datetime AS ts, i.user_id FROM invoice i, win WHERE i.created_datetime >= win.d0 AND i.created_datetime < win.d1 AND i.type::text = ''PRESCRIPTION'' UNION ALL SELECT i.store_id, ''outbound'', i.created_datetime, i.user_id FROM invoice i, win WHERE i.created_datetime >= win.d0 AND i.created_datetime < win.d1 AND i.type::text = ''OUTBOUND_SHIPMENT'' UNION ALL SELECT i.store_id, ''inbound_received'', i.received_datetime, i.user_id FROM invoice i, win WHERE i.received_datetime >= win.d0 AND i.received_datetime < win.d1 AND i.type::text = ''INBOUND_SHIPMENT'' UNION ALL SELECT r.store_id, ''internal_order'', r.created_datetime, r.user_id FROM requisition r, win WHERE r.created_datetime >= win.d0 AND r.created_datetime < win.d1 AND r.type::text = ''REQUEST'' UNION ALL SELECT r.store_id, ''customer_req_finalised'', r.finalised_datetime, r.user_id FROM requisition r, win WHERE r.finalised_datetime >= win.d0 AND r.finalised_datetime < win.d1 AND r.type::text = ''RESPONSE'' UNION ALL SELECT t.store_id, ''stocktake'', t.created_datetime, t.user_id FROM stocktake t, win WHERE t.created_datetime >= win.d0 AND t.created_datetime < win.d1), ev AS (SELECT ev0.*, st.store_mode, extract(hour FROM ev0.ts)::int AS hr, ev0.ts::date AS day, extract(isodow FROM ev0.ts)::int AS dow FROM ev0 JOIN st ON st.id = ev0.store_id WHERE coalesce(ev0.user_id, '''') NOT IN (''omsupply_system'', ''omsupply_plugin'')), peak AS (SELECT * FROM ev WHERE dow <= 5 AND hr = ANY (string_to_array(' :'peak_hours' ', '','')::int[]))'

\echo
\echo '1. Each weekday hour: stores and users active in it (median and max over the days in the window)'
\echo '   Compare with the logs: about 35 stores in the busiest hour, 46 at most.'
:events
, per_hour AS (
  SELECT day, hr, count(DISTINCT store_id) AS stores, count(DISTINCT user_id) AS users, count(*) AS actions
    FROM ev WHERE dow <= 5 GROUP BY day, hr
)
SELECT hr AS hour_utc,
       percentile_disc(0.5) WITHIN GROUP (ORDER BY stores)  AS median_stores,
       max(stores)                                          AS max_stores,
       percentile_disc(0.5) WITHIN GROUP (ORDER BY users)   AS median_users,
       max(users)                                           AS max_users,
       percentile_disc(0.5) WITHIN GROUP (ORDER BY actions) AS median_actions,
       max(actions)                                         AS max_actions
  FROM per_hour
 WHERE hr BETWEEN 6 AND 18
 GROUP BY hr ORDER BY hr;

\echo
\echo '2. Users active on a whole weekday (median and max), to size the accounts against "about 100 a day"'
:events
, per_day AS (SELECT day, count(DISTINCT user_id) AS users, count(DISTINCT store_id) AS stores FROM ev WHERE dow <= 5 GROUP BY day)
SELECT percentile_disc(0.5) WITHIN GROUP (ORDER BY users) AS median_users_a_day, max(users) AS max_users_a_day,
       percentile_disc(0.5) WITHIN GROUP (ORDER BY stores) AS median_stores_a_day, max(stores) AS max_stores_a_day
  FROM per_day;

\echo
\echo '3. The busiest stores in the peak hours (rank, id, mode, actions by kind, peak days active, real users with access)'
:events
, ranked AS (
  SELECT store_id, max(store_mode) AS store_mode,
         count(*) AS peak_actions,
         count(*) FILTER (WHERE kind = 'prescription')           AS prescriptions,
         count(*) FILTER (WHERE kind = 'outbound')               AS outbound,
         count(*) FILTER (WHERE kind = 'inbound_received')       AS inbound,
         count(*) FILTER (WHERE kind = 'internal_order')         AS internal_orders,
         count(*) FILTER (WHERE kind = 'customer_req_finalised') AS customer_reqs,
         count(*) FILTER (WHERE kind = 'stocktake')              AS stocktakes,
         count(DISTINCT day)                                     AS peak_days,
         count(DISTINCT user_id)                                 AS acting_users
    FROM peak GROUP BY store_id
)
SELECT row_number() OVER (ORDER BY peak_actions DESC, store_id) AS rank, r.*,
       (SELECT count(*) FROM user_store_join j JOIN user_account u ON u.id = j.user_id
         WHERE j.store_id = r.store_id AND u.is_active AND u.deleted_datetime IS NULL
           AND u.hashed_password <> '' AND u.id NOT LIKE 'k6u\_%') AS users_with_access
  FROM ranked r
 ORDER BY peak_actions DESC, store_id
 LIMIT greatest(:n_stores + 15, 60);

\echo
\echo '4. Writing the busiest' :n_stores 'store ids to /tmp/k6-busy-stores.txt and /tmp/k6-busy-stores.csv'
COPY (
  :events
  SELECT string_agg(store_id, ',' ORDER BY n DESC, store_id)
    FROM (SELECT store_id, count(*) AS n FROM peak GROUP BY store_id
           ORDER BY count(*) DESC, store_id LIMIT :n_stores) top
) TO STDOUT \g /tmp/k6-busy-stores.txt
COPY (
  :events
  SELECT row_number() OVER (ORDER BY count(*) DESC, store_id) AS rank, store_id,
         max(store_mode) AS store_mode, count(*) AS peak_actions,
         count(*) FILTER (WHERE kind = 'prescription') AS prescriptions
    FROM peak GROUP BY store_id ORDER BY count(*) DESC, store_id LIMIT :n_stores
) TO STDOUT WITH (FORMAT csv, HEADER) \g /tmp/k6-busy-stores.csv


COMMIT;
