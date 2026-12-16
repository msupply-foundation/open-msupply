-- 09f-WRITE-drop-k6-accounts.sql   *** WRITES TO THE DATABASE ***   Cleanup for 09e.
--
-- Removes the k6 test accounts 09e made: every user_account whose id starts 'k6u_' and whose username
-- starts 'k6_user_', with its store joins and permission rows. James's k6_dispenser uses the same id
-- scheme but a different username, so it is left alone.
-- DRY RUN BY DEFAULT: ends in ROLLBACK unless -v commit=yes.
--
--   sudo -u postgres env PGOPTIONS='-c statement_timeout=600s -c lock_timeout=5s' \
--     psql -d open-msupply-database -f /tmp/k6sql/09f-WRITE-drop-k6-accounts.sql
--
-- It does not remove what the load test did as these accounts (prescriptions, shipments,
-- stocktakes, requisition edits, activity log): nothing in the database ties those to the
-- account row, so they stay, still carrying the account ids. It counts them. Restoring the
-- 3.5.0 dump is the way back from those. A logged-in k6 session keeps working until it next
-- asks for a store (its permission rows are gone) and ends within the hour.

\set ON_ERROR_STOP on
\pset footer off
\if :{?commit} \else \set commit no \endif

\if :commit
  \echo '*** COMMIT MODE: the accounts will be deleted ***'
\else
  \echo '*** DRY RUN: rolled back at the end. Add -v commit=yes to delete for real. ***'
\endif

BEGIN;

CREATE TEMP TABLE k6_gone ON COMMIT DROP AS
SELECT id, username FROM user_account WHERE id LIKE 'k6u\_%' AND username LIKE 'k6\_user\_%';

\echo
\echo 'Accounts to remove, and what they did (left in place)'
SELECT (SELECT count(*) FROM k6_gone) AS accounts,
       (SELECT min(username) FROM k6_gone) AS first_username,
       (SELECT max(username) FROM k6_gone) AS last_username,
       (SELECT count(*) FROM invoice     WHERE user_id IN (SELECT id FROM k6_gone)) AS invoices,
       (SELECT count(*) FROM requisition WHERE user_id IN (SELECT id FROM k6_gone)) AS requisitions,
       (SELECT count(*) FROM stocktake   WHERE user_id IN (SELECT id FROM k6_gone)) AS stocktakes;

DELETE FROM user_permission WHERE user_id IN (SELECT id FROM k6_gone);
DELETE FROM user_store_join WHERE user_id IN (SELECT id FROM k6_gone);
-- Fails, and so rolls everything back, if a row elsewhere references the account by foreign
-- key (only tenders do in 3.5.0, and the load test makes none).
DELETE FROM user_account    WHERE id IN (SELECT id FROM k6_gone);

\echo
\echo 'Left after the delete (all should be 0)'
SELECT (SELECT count(*) FROM user_account    WHERE id IN (SELECT id FROM k6_gone)) AS accounts,
       (SELECT count(*) FROM user_store_join WHERE user_id IN (SELECT id FROM k6_gone)) AS store_joins,
       (SELECT count(*) FROM user_permission WHERE user_id IN (SELECT id FROM k6_gone)) AS permission_rows;

\if :commit
  COMMIT;
  \echo '*** COMMITTED: the accounts are gone. ***'
\else
  ROLLBACK;
  \echo '*** DRY RUN: rolled back, nothing changed. ***'
\endif
