-- 09c-typical-permissions.sql  READ ONLY.  Step 3 of setup/README.md.
--
-- What a typical user of the busy stores can do there: the permission sets real accounts hold in
-- those stores, most common first. Counts and permission names only: no usernames or user ids.
-- A "set" is everything one account holds in one store; context-bound rows show as
-- PERMISSION@context_id (context ids are program contexts, not people).
--
--   sudo -u postgres env PGOPTIONS='-c default_transaction_read_only=on -c statement_timeout=120s -c lock_timeout=5s' \
--     psql -d open-msupply-database -f /tmp/k6sql/09c-typical-permissions.sql
--
-- Reads the store ids from /tmp/k6-busy-stores.txt (written by 09b), or -v stores=ID1,ID2,...
-- Optional: -v max_user_stores=50   accounts with access to more stores than this are left out,
--                                   as support and admin accounts are (09e uses the same rule)

\set ON_ERROR_STOP on
\pset footer off
\if :{?stores}          \else \set stores `cat /tmp/k6-busy-stores.txt 2>/dev/null` \endif
\if :{?max_user_stores} \else \set max_user_stores 50 \endif

SELECT (:'stores' = '') AS no_stores \gset
\if :no_stores
  \echo 'No stores: run 09b first, or pass -v stores=ID1,ID2,...'
  \quit
\endif

BEGIN READ ONLY;

-- Real accounts: active, can log in, not the server's own, not test accounts, and not wide.
\set sets 'WITH s AS (SELECT DISTINCT trim(x) AS store_id FROM unnest(string_to_array(' :'stores' ', '','')) x WHERE trim(x) <> ''''), wide AS (SELECT user_id FROM user_store_join GROUP BY user_id HAVING count(DISTINCT store_id) > ' :max_user_stores '), real_user AS (SELECT u.id FROM user_account u WHERE u.is_active AND u.deleted_datetime IS NULL AND u.hashed_password <> '''' AND u.id NOT IN (''omsupply_system'', ''omsupply_plugin'') AND u.id NOT LIKE ''k6u\\_%'' AND u.id NOT IN (SELECT user_id FROM wide)), pair AS (SELECT DISTINCT j.user_id, j.store_id FROM user_store_join j JOIN s ON s.store_id = j.store_id JOIN real_user r ON r.id = j.user_id), sets AS (SELECT p.user_id, p.store_id, count(up.*) AS n_rows, count(up.context_id) AS n_context_rows, coalesce(string_agg(up.permission || coalesce(''@'' || up.context_id, ''''), '','' ORDER BY up.permission, up.context_id), ''(none)'') AS perm_set FROM pair p LEFT JOIN user_permission up ON up.user_id = p.user_id AND up.store_id = p.store_id GROUP BY p.user_id, p.store_id)'

\echo
\echo '1. Accounts in the busy stores: how many, how many stores each, and how many are left out as wide'
:sets
, per_user AS (SELECT user_id, count(*) AS busy_stores FROM sets GROUP BY user_id)
SELECT (SELECT count(*) FROM s) AS busy_stores_given,
       (SELECT count(DISTINCT store_id) FROM sets) AS busy_stores_with_users,
       (SELECT count(*) FROM per_user) AS accounts,
       (SELECT count(DISTINCT j.user_id) FROM user_store_join j JOIN s USING (store_id) WHERE j.user_id IN (SELECT user_id FROM wide)) AS wide_accounts_left_out,
       (SELECT percentile_disc(0.5) WITHIN GROUP (ORDER BY busy_stores) FROM per_user) AS median_busy_stores_per_account,
       (SELECT max(busy_stores) FROM per_user) AS max_busy_stores_per_account;

\echo
\echo '2. All stores per account, for those accounts (09e -v stores_per_user: the median is a fair choice)'
:sets
, acc AS (SELECT DISTINCT user_id FROM sets),
  per_user AS (SELECT j.user_id, count(DISTINCT j.store_id) AS stores,
                      (SELECT count(*) FROM user_permission p WHERE p.user_id = j.user_id) AS permission_rows
                 FROM user_store_join j JOIN acc USING (user_id) GROUP BY j.user_id)
SELECT percentile_disc(0.5) WITHIN GROUP (ORDER BY stores) AS median_stores,
       percentile_disc(0.9) WITHIN GROUP (ORDER BY stores) AS p90_stores,
       percentile_disc(0.5) WITHIN GROUP (ORDER BY permission_rows) AS median_permission_rows,
       percentile_disc(0.9) WITHIN GROUP (ORDER BY permission_rows) AS p90_permission_rows,
       max(permission_rows) AS max_permission_rows
  FROM per_user;

\echo
\echo '3. The 10 most common permission sets (one account in one store), with what the k6 journeys need'
:sets
, ranked AS (SELECT perm_set, count(*) AS account_stores, count(DISTINCT user_id) AS accounts,
                    count(DISTINCT store_id) AS stores, max(n_rows) AS n_rows, max(n_context_rows) AS n_context_rows
               FROM sets GROUP BY perm_set)
SELECT row_number() OVER (ORDER BY account_stores DESC, n_rows DESC, perm_set) AS rank,
       account_stores, accounts, stores, n_rows, n_context_rows,
       (',' || perm_set || ',') LIKE '%,PRESCRIPTION_MUTATE,%'                AS dispense,
       (',' || perm_set || ',') LIKE '%,PATIENT_QUERY,%'                      AS patients,
       (',' || perm_set || ',') LIKE '%,REQUISITION_MUTATE,%'                 AS requisitions,
       (',' || perm_set || ',') LIKE '%,OUTBOUND_SHIPMENT_MUTATE,%'           AS outbound,
       (',' || perm_set || ',') LIKE '%,INBOUND_SHIPMENT_MUTATE,%'            AS inbound,
       (',' || perm_set || ',') LIKE '%,STOCKTAKE_MUTATE,%'                   AS stocktakes,
       (',' || perm_set || ',') LIKE '%,REPORT,%'                             AS reports
  FROM ranked
 ORDER BY account_stores DESC, n_rows DESC, perm_set
 LIMIT 10;

\echo
\echo '4. The same 10 sets in full (rank, then the permissions)'
:sets
, ranked AS (SELECT perm_set, count(*) AS account_stores, max(n_rows) AS n_rows FROM sets GROUP BY perm_set)
SELECT row_number() OVER (ORDER BY account_stores DESC, n_rows DESC, perm_set) AS rank, perm_set
  FROM ranked
 ORDER BY account_stores DESC, n_rows DESC, perm_set
 LIMIT 10;

\echo
\echo '5. What 09e would give in each busy store: that store''s most common set (ties: the larger set)'
\echo '   share = accounts holding exactly that set / accounts in the store'
:sets
, per_store AS (SELECT store_id, perm_set, max(n_rows) AS n_rows, count(*) AS holders,
                       sum(count(*)) OVER (PARTITION BY store_id) AS store_accounts,
                       row_number() OVER (PARTITION BY store_id ORDER BY count(*) DESC, max(n_rows) DESC, perm_set) AS rn
                  FROM sets GROUP BY store_id, perm_set),
  journey(perm) AS (VALUES ('PRESCRIPTION_MUTATE'), ('PATIENT_QUERY'), ('REQUISITION_MUTATE'),
                           ('OUTBOUND_SHIPMENT_MUTATE'), ('INBOUND_SHIPMENT_MUTATE'), ('STOCKTAKE_MUTATE'), ('REPORT'))
SELECT s.store_id, coalesce(ps.store_accounts, 0) AS accounts, ps.n_rows AS set_rows,
       round(100.0 * ps.holders / nullif(ps.store_accounts, 0)) AS share_pct,
       (SELECT string_agg(j.perm, ',') FROM journey j
         WHERE ps.perm_set IS NULL OR (',' || ps.perm_set || ',') NOT LIKE '%,' || j.perm || ',%') AS journey_perms_missing
  FROM s LEFT JOIN per_store ps ON ps.store_id = s.store_id AND ps.rn = 1
 ORDER BY coalesce(ps.store_accounts, 0) DESC, s.store_id;

\echo
\echo '6. Permissions held by most accounts in the busy stores (share of account-store pairs)'
:sets
, exploded AS (SELECT store_id, user_id, unnest(string_to_array(perm_set, ',')) AS perm FROM sets)
SELECT perm, count(*) AS account_stores,
       round(100.0 * count(*) / (SELECT count(*) FROM sets)) AS pct
  FROM exploded GROUP BY perm ORDER BY count(*) DESC, perm LIMIT 40;

COMMIT;
