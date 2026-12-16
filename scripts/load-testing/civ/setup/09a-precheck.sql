-- 09a-precheck.sql  READ ONLY.  Step 1 of setup/README.md.
--
-- Checks what the test accounts depend on. Prints counts and settings only: no names.
--
--   sudo -u postgres env PGOPTIONS='-c default_transaction_read_only=on -c statement_timeout=120s -c lock_timeout=5s' \
--     psql -d open-msupply-database -f /tmp/k6sql/09a-precheck.sql

\set ON_ERROR_STOP on
\pset footer off
BEGIN READ ONLY;

\echo
\echo '1. Settings login depends on (site id: a test account needs a store on this site)'
SELECT id::text AS key,
       coalesce(value_int::text, value_bool::text,
                CASE WHEN value_string IS NULL THEN NULL ELSE '(set)' END) AS value
  FROM key_value_store
 WHERE id::text IN ('SETTINGS_SYNC_SITE_ID', 'SETTINGS_SYNC_CENTRAL_SERVER_SITE_ID',
                    'SETTINGS_SYNC_IS_DISABLED', 'SETTINGS_SYNC_IS_PAUSED',
                    'SETTINGS_SYNC_VERSION', 'SETTINGS_SYNC_URL',
                    'IS_STANDALONE_CENTRAL', 'SETTINGS_MAINTENANCE_MODE_IS_ON')
 ORDER BY 1;

\echo
\echo '2. Test accounts already here (from James''s k6_dispenser or an earlier run of 09e)'
SELECT count(*) AS k6_accounts,
       count(*) FILTER (WHERE username ILIKE 'k6%') AS named_k6
  FROM user_account
 WHERE id LIKE 'k6u\_%' OR username ILIKE 'k6%';

\echo
\echo '3. Usernames 09e would take that a real account already has (should be 0)'
SELECT count(*) AS clashes
  FROM user_account
 WHERE lower(trim(username)) LIKE 'k6\_user\_%' AND id NOT LIKE 'k6u\_%';

\echo
\echo '4. Password hashes of real accounts: bcrypt cost, so the test accounts cost the same to log in'
SELECT substr(hashed_password, 1, 7) AS hash_prefix, count(*) AS accounts
  FROM user_account
 WHERE is_active AND deleted_datetime IS NULL AND hashed_password <> ''
 GROUP BY 1 ORDER BY 2 DESC LIMIT 5;

\echo
\echo '5. pgcrypto (09e uses its crypt() to make the bcrypt hash; it adds and drops it in its own transaction if missing)'
SELECT name, default_version, installed_version
  FROM pg_available_extensions WHERE name = 'pgcrypto';

\echo
\echo '6. Permission rows per real account (all stores)'
WITH per_user AS (
  SELECT p.user_id, count(*) AS permission_rows, count(DISTINCT p.store_id) AS stores
    FROM user_permission p
    JOIN user_account u ON u.id = p.user_id
   WHERE u.is_active AND u.deleted_datetime IS NULL AND u.hashed_password <> ''
   GROUP BY p.user_id
)
SELECT count(*) AS accounts_with_permissions,
       percentile_disc(0.5) WITHIN GROUP (ORDER BY permission_rows) AS median_rows,
       percentile_disc(0.9) WITHIN GROUP (ORDER BY permission_rows) AS p90_rows,
       max(permission_rows) AS max_rows,
       percentile_disc(0.5) WITHIN GROUP (ORDER BY stores) AS median_stores,
       percentile_disc(0.9) WITHIN GROUP (ORDER BY stores) AS p90_stores,
       max(stores) AS max_stores
  FROM per_user;

\echo
\echo '7. Newest records, to confirm the copy ends on 8 Dec'
SELECT (SELECT max(created_datetime) FROM invoice)     AS newest_invoice,
       (SELECT max(created_datetime) FROM requisition) AS newest_requisition,
       (SELECT max(created_datetime) FROM stocktake)   AS newest_stocktake;

COMMIT;
