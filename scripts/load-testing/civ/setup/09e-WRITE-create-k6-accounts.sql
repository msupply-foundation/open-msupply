-- 09e-WRITE-create-k6-accounts.sql   *** WRITES TO THE DATABASE ***   Step 5 of setup/README.md.
--
-- Creates the k6 test accounts on a copy of CIV central with sync not running. DRY RUN BY DEFAULT:
-- everything happens in one transaction that ends in ROLLBACK, so a plain run changes nothing
-- and prints what it would have made. Add -v commit=yes to keep it.
--
--   sudo -u postgres env PGOPTIONS='-c statement_timeout=300s -c lock_timeout=5s' \
--     psql -d open-msupply-database -f /tmp/k6sql/09e-WRITE-create-k6-accounts.sql
--
-- The password: psql asks for it (it shows as you type), or pass -v password="$K6_PASSWORD".
-- It is never stored: only its bcrypt hash is, made here with pgcrypto's crypt(). If pgcrypto
-- isn't installed, the script installs it in a schema of its own and drops it again inside the
-- same transaction, so nothing of it is left either way. Or pass a ready-made hash: -v hash='$2b$12$...'.
--
-- Inputs (all optional except the password):
--   stores           busy store ids, busiest first   default: /tmp/k6-busy-stores.txt from 09b
--   n_accounts       how many accounts               default 1000
--   stores_per_user  stores each account can use      default 1 (09c section 2 gives the real median)
--   extra_perms      permissions added in every store, comma separated, e.g.
--                    REQUISITION_QUERY,REQUISITION_MUTATE   default none (09c section 5 says what's missing)
--   bcrypt_cost      default 12 (the server's own); use the cost most real accounts have (09a section 4)
--   max_user_stores  as in 09c: wider accounts are left out of "typical"   default 50
--   commit           yes to keep the accounts        default no (ROLLBACK)
--
-- What it writes (and nothing else; ids all start with k6, which is how 09f finds them):
--   user_account     n_accounts rows: username k6_user_0001 ..., id 'k6u_' || md5('k6-test-user:' || username)
--                    (James's create-test-user.sql made ids the same way, so his drop script also works)
--   user_store_join  one per account and store, ids 'k6usj_...'. Account n's home (default) store is
--                    store ((n-1) mod S) + 1 in the given order, so any first N accounts spread
--                    evenly over the busiest stores; extra stores are the next ones in the list.
--   user_permission  in each of its stores, that store's most common permission set among real
--                    accounts (09c section 5), plus extra_perms, minus SERVER_ADMIN. Ids 'k6p_...'.
--                    Context-bound rows (DOCUMENT_QUERY@context) are copied too.
-- No changelog rows: nothing is queued for sync, so these accounts stay on this database.
--
-- Then it writes /tmp/k6-accounts.csv (username, user id, home store, all stores) for k6.

\set ON_ERROR_STOP on
\pset footer off
\if :{?stores}          \else \set stores `cat /tmp/k6-busy-stores.txt 2>/dev/null` \endif
\if :{?n_accounts}      \else \set n_accounts 1000     \endif
\if :{?stores_per_user} \else \set stores_per_user 1   \endif
\if :{?extra_perms}     \else \set extra_perms ''      \endif
\if :{?bcrypt_cost}     \else \set bcrypt_cost 12      \endif
\if :{?max_user_stores} \else \set max_user_stores 50  \endif
\if :{?hash}            \else \set hash ''             \endif
\if :{?commit}          \else \set commit no           \endif

SELECT (:'stores' = '') AS no_stores \gset
\if :no_stores
  \echo 'No stores: run 09b first, or pass -v stores=ID1,ID2,...'
  \quit
\endif

SELECT (:'hash' = '') AS need_password \gset
\if :need_password
  \if :{?password}
  \else
    \prompt 'Password for every k6 account (shows as you type): ' password
  \endif
\else
  \set password ''
\endif

\if :commit
  \echo '*** COMMIT MODE: the accounts will be kept ***'
\else
  \echo '*** DRY RUN: everything below is rolled back at the end. Add -v commit=yes to keep it. ***'
\endif

BEGIN;

-- psql variables aren't expanded inside DO blocks, so hand them over as transaction settings.
SELECT 1 AS k6_settings_ok
  FROM (SELECT set_config('k6.stores',          :'stores',          true),
               set_config('k6.n_accounts',      :'n_accounts',      true),
               set_config('k6.stores_per_user', :'stores_per_user', true),
               set_config('k6.extra_perms',     :'extra_perms',     true),
               set_config('k6.bcrypt_cost',     :'bcrypt_cost',     true),
               set_config('k6.max_user_stores', :'max_user_stores', true),
               set_config('k6.hash',            :'hash',            true),
               set_config('k6.password',        :'password',        true)) x
\gset
\unset password

CREATE TEMP TABLE k6_store (ord int PRIMARY KEY, store_id text NOT NULL UNIQUE) ON COMMIT DROP;
CREATE TEMP TABLE k6_set (store_id text, permission text, context_id text, from_typical bool) ON COMMIT DROP;
CREATE TEMP TABLE k6_account (n int PRIMARY KEY, id text UNIQUE, username text UNIQUE) ON COMMIT DROP;
CREATE TEMP TABLE k6_account_store (user_id text, store_id text, is_default bool, PRIMARY KEY (user_id, store_id)) ON COMMIT DROP;
CREATE TEMP TABLE k6_hash (hash text) ON COMMIT DROP;

DO $do$
DECLARE
  v_site       int;
  v_n          int  := current_setting('k6.n_accounts')::int;
  v_k          int  := current_setting('k6.stores_per_user')::int;
  v_cost       int  := current_setting('k6.bcrypt_cost')::int;
  v_hash       text := trim(current_setting('k6.hash'));
  v_pw         text := current_setting('k6.password');
  v_s          int;
  v_bad        text;
  v_schema     text;
  v_own_ext    bool := false;
  v_extra      text[];
BEGIN
  -- Stores: as given, in order, without repeats.
  INSERT INTO k6_store (ord, store_id)
  SELECT row_number() OVER (ORDER BY min(ord)), trim(x)
    FROM unnest(string_to_array(current_setting('k6.stores'), ',')) WITH ORDINALITY AS t(x, ord)
   WHERE trim(x) <> '' GROUP BY trim(x);
  SELECT count(*) INTO v_s FROM k6_store;

  SELECT string_agg(store_id, ', ') INTO v_bad FROM k6_store k WHERE NOT EXISTS (SELECT 1 FROM store s WHERE s.id = k.store_id);
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'store ids not found: %', v_bad; END IF;

  -- Login needs a store on this site (find_user_active_on_this_site), so every store must be one.
  SELECT value_int INTO v_site FROM key_value_store WHERE id::text = 'SETTINGS_SYNC_SITE_ID';
  IF v_site IS NULL THEN RAISE EXCEPTION 'SETTINGS_SYNC_SITE_ID is not set: nobody can log in to this server'; END IF;
  SELECT string_agg(k.store_id, ', ') INTO v_bad FROM k6_store k JOIN store s ON s.id = k.store_id
   WHERE s.site_id <> v_site OR s.is_disabled;
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'stores not on this site (%) or disabled: %', v_site, v_bad; END IF;

  IF v_n < 1 OR v_n > 9999 THEN RAISE EXCEPTION 'n_accounts must be 1 to 9999'; END IF;
  IF v_k < 1 OR v_k > v_s THEN RAISE EXCEPTION 'stores_per_user must be 1 to the number of stores (%)', v_s; END IF;

  -- Accounts and their stores.
  INSERT INTO k6_account (n, id, username)
  SELECT g, 'k6u_' || md5('k6-test-user:' || lower('k6_user_' || lpad(g::text, 4, '0'))), 'k6_user_' || lpad(g::text, 4, '0')
    FROM generate_series(1, v_n) g;

  -- A real account with one of these names (any case, trimmed) would make login ambiguous.
  SELECT string_agg(u.username, ', ') INTO v_bad FROM user_account u JOIN k6_account a
      ON lower(trim(u.username)) = lower(a.username) AND u.id <> a.id;
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'usernames already taken by other accounts: %', v_bad; END IF;

  INSERT INTO k6_account_store (user_id, store_id, is_default)
  SELECT a.id, ks.store_id, j = 0
    FROM k6_account a, generate_series(0, v_k - 1) j
    JOIN k6_store ks ON true
   WHERE ks.ord = ((a.n - 1 + j) % v_s) + 1;

  -- The typical set in each store: the most common set among real accounts there (ties: the
  -- larger set), as 09c section 5 shows it. A store with no real accounts gets the most common
  -- set over all the given stores.
  WITH wide AS (SELECT user_id FROM user_store_join GROUP BY user_id
                 HAVING count(DISTINCT store_id) > current_setting('k6.max_user_stores')::int),
       real_user AS (SELECT u.id FROM user_account u
                      WHERE u.is_active AND u.deleted_datetime IS NULL AND u.hashed_password <> ''
                        AND u.id NOT IN ('omsupply_system', 'omsupply_plugin') AND u.id NOT LIKE 'k6u\_%'
                        AND u.id NOT IN (SELECT user_id FROM wide)),
       pair AS (SELECT DISTINCT j.user_id, j.store_id FROM user_store_join j
                  JOIN k6_store ks ON ks.store_id = j.store_id JOIN real_user r ON r.id = j.user_id),
       sets AS (SELECT p.user_id, p.store_id, count(up.*) AS n_rows,
                       string_agg(up.permission || coalesce('@' || up.context_id, ''), ',' ORDER BY up.permission, up.context_id) AS perm_set
                  FROM pair p JOIN user_permission up ON up.user_id = p.user_id AND up.store_id = p.store_id
                 GROUP BY p.user_id, p.store_id),
       store_mode AS (SELECT DISTINCT ON (store_id) store_id, perm_set FROM
                        (SELECT store_id, perm_set, count(*) AS c, max(n_rows) AS r FROM sets GROUP BY store_id, perm_set) x
                      ORDER BY store_id, c DESC, r DESC, perm_set),
       global_mode AS (SELECT perm_set FROM sets GROUP BY perm_set ORDER BY count(*) DESC, max(n_rows) DESC, perm_set LIMIT 1),
       chosen AS (SELECT ks.store_id, coalesce(sm.perm_set, (SELECT perm_set FROM global_mode)) AS perm_set
                    FROM k6_store ks LEFT JOIN store_mode sm ON sm.store_id = ks.store_id)
  INSERT INTO k6_set (store_id, permission, context_id, from_typical)
  SELECT c.store_id, split_part(e, '@', 1), nullif(split_part(e, '@', 2), ''), true
    FROM chosen c, unnest(string_to_array(c.perm_set, ',')) e
   WHERE c.perm_set IS NOT NULL;

  IF NOT EXISTS (SELECT 1 FROM k6_set) THEN
    RAISE EXCEPTION 'no real account holds permissions in these stores: nothing to copy';
  END IF;

  -- Never copy server administration.
  DELETE FROM k6_set WHERE permission = 'SERVER_ADMIN';

  -- STORE_ACCESS everywhere, plus the extras.
  v_extra := array_remove(string_to_array(upper(replace(current_setting('k6.extra_perms'), ' ', '')), ','), '');
  INSERT INTO k6_set (store_id, permission, context_id, from_typical)
  SELECT ks.store_id, p, NULL, false
    FROM k6_store ks, unnest(ARRAY['STORE_ACCESS'] || coalesce(v_extra, '{}')) p
   WHERE NOT EXISTS (SELECT 1 FROM k6_set s WHERE s.store_id = ks.store_id AND s.permission = p AND s.context_id IS NULL);

  -- An extra permission no account anywhere holds is most likely a typo.
  SELECT string_agg(DISTINCT p, ', ') INTO v_bad FROM unnest(coalesce(v_extra, '{}')) p
   WHERE NOT EXISTS (SELECT 1 FROM user_permission up WHERE up.permission = p);
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'extra_perms not held by any account here (typo?): %', v_bad;
  END IF;

  -- The password hash: bcrypt, as the server's verify (bcrypt 0.19: $2a$/$2b$/$2x$/$2y$) accepts.
  IF v_hash <> '' THEN
    IF v_hash !~ '^\$2[abxy]\$[0-9]{2}\$[./A-Za-z0-9]{53}$' THEN
      RAISE EXCEPTION 'hash is not a bcrypt hash';
    END IF;
  ELSE
    IF length(v_pw) < 12 THEN RAISE EXCEPTION 'use a password of at least 12 characters'; END IF;
    IF v_cost < 4 OR v_cost > 15 THEN RAISE EXCEPTION 'bcrypt_cost must be 4 to 15'; END IF;
    SELECT extnamespace::regnamespace::text INTO v_schema FROM pg_extension WHERE extname = 'pgcrypto';
    IF v_schema IS NULL THEN
      CREATE SCHEMA k6_pgcrypto_tmp;
      CREATE EXTENSION pgcrypto SCHEMA k6_pgcrypto_tmp;
      v_schema := 'k6_pgcrypto_tmp';
      v_own_ext := true;
    END IF;
    EXECUTE format('SELECT %1$I.crypt($1, %1$I.gen_salt(''bf'', $2))', v_schema) INTO v_hash USING v_pw, v_cost;
    IF v_own_ext THEN
      DROP EXTENSION pgcrypto;
      DROP SCHEMA k6_pgcrypto_tmp;
    END IF;
  END IF;
  INSERT INTO k6_hash VALUES (v_hash);
END
$do$;

-- Clear the password from the session settings now the hash is made.
SELECT 1 AS k6_password_cleared FROM (SELECT set_config('k6.password', '', true)) x \gset

-- Re-runs replace what an earlier run made for the same accounts.
DELETE FROM user_permission p USING k6_account a WHERE p.user_id = a.id AND p.id LIKE 'k6p\_%';
DELETE FROM user_store_join j USING k6_account a WHERE j.user_id = a.id AND j.id LIKE 'k6usj\_%';

-- Language: the one most real accounts in these stores have (CIV works in French).
INSERT INTO user_account (id, username, hashed_password, email, language, first_name, last_name,
                          phone_number, job_title, last_successful_sync, is_active, deleted_datetime)
SELECT a.id, a.username, (SELECT hash FROM k6_hash), NULL,
       (SELECT u.language FROM user_account u JOIN user_store_join j ON j.user_id = u.id
          JOIN k6_store ks ON ks.store_id = j.store_id
         WHERE u.is_active AND u.id NOT LIKE 'k6u\_%'
         GROUP BY u.language ORDER BY count(*) DESC LIMIT 1),
       'k6', 'load test ' || lpad(a.n::text, 4, '0'), NULL, 'k6 load test account', now(), true, NULL
  FROM k6_account a
ON CONFLICT (id) DO UPDATE
   SET username = EXCLUDED.username, hashed_password = EXCLUDED.hashed_password,
       language = EXCLUDED.language, is_active = true, deleted_datetime = NULL;

INSERT INTO user_store_join (id, user_id, store_id, is_default)
SELECT 'k6usj_' || md5(s.user_id || ':' || s.store_id), s.user_id, s.store_id, s.is_default
  FROM k6_account_store s;

INSERT INTO user_permission (id, user_id, store_id, permission, context_id)
SELECT 'k6p_' || md5(s.user_id || ':' || s.store_id || ':' || p.permission || ':' || coalesce(p.context_id, '')),
       s.user_id, s.store_id, p.permission, p.context_id
  FROM k6_account_store s JOIN k6_set p ON p.store_id = s.store_id;

\echo
\echo 'Made (in this transaction):'
SELECT (SELECT count(*) FROM user_account u JOIN k6_account a ON a.id = u.id)      AS accounts,
       (SELECT count(*) FROM user_store_join j JOIN k6_account a ON a.id = j.user_id) AS store_joins,
       (SELECT count(*) FROM user_permission p JOIN k6_account a ON a.id = p.user_id) AS permission_rows,
       (SELECT min(username) FROM k6_account) AS first_username,
       (SELECT max(username) FROM k6_account) AS last_username,
       (SELECT substr(hash, 1, 7) FROM k6_hash) AS hash_prefix,
       (SELECT language::text FROM user_account WHERE id = (SELECT min(id) FROM k6_account)) AS language;

\echo
\echo 'Per store: accounts with it as home, accounts that can use it, permission rows each, what was added'
SELECT ks.ord, ks.store_id,
       (SELECT count(*) FROM k6_account_store s WHERE s.store_id = ks.store_id AND s.is_default) AS home_accounts,
       (SELECT count(*) FROM k6_account_store s WHERE s.store_id = ks.store_id) AS accounts,
       (SELECT count(*) FROM k6_set p WHERE p.store_id = ks.store_id) AS rows_each,
       (SELECT count(*) FROM k6_set p WHERE p.store_id = ks.store_id AND p.context_id IS NOT NULL) AS context_rows,
       (SELECT string_agg(p.permission, ',' ORDER BY p.permission) FROM k6_set p
         WHERE p.store_id = ks.store_id AND NOT p.from_typical) AS added
  FROM k6_store ks ORDER BY ks.ord;

\echo
\echo 'Every account can log in: an active row with a hash, and a store on this site (should be 0)'
SELECT count(*) AS accounts_that_cannot_log_in
  FROM k6_account a
 WHERE NOT EXISTS (SELECT 1 FROM user_account u JOIN user_store_join j ON j.user_id = u.id
                     JOIN store s ON s.id = j.store_id
                    WHERE u.id = a.id AND u.is_active AND u.deleted_datetime IS NULL AND u.hashed_password <> ''
                      AND s.site_id = (SELECT value_int FROM key_value_store WHERE id::text = 'SETTINGS_SYNC_SITE_ID'))
    OR NOT EXISTS (SELECT 1 FROM user_permission p WHERE p.user_id = a.id AND p.permission = 'STORE_ACCESS');

COPY (
  SELECT a.username, a.id AS user_id,
         (SELECT store_id FROM k6_account_store s WHERE s.user_id = a.id AND s.is_default) AS home_store_id,
         (SELECT string_agg(store_id, ' ' ORDER BY NOT is_default, store_id) FROM k6_account_store s WHERE s.user_id = a.id) AS store_ids
    FROM k6_account a ORDER BY a.n
) TO STDOUT WITH (FORMAT csv, HEADER) \g /tmp/k6-accounts.csv
\echo 'Wrote /tmp/k6-accounts.csv'

\if :commit
  COMMIT;
  \echo '*** COMMITTED: the accounts exist now. ***'
\else
  ROLLBACK;
  \echo '*** DRY RUN: rolled back, nothing changed. Run again with -v commit=yes to keep it. ***'
\endif
