-- !!! THIS WRITES: it clears pg_stat_statements for EVERY database and user on this server. !!!
--
-- For the person running the test to run by hand, as a superuser, and only if they want the
-- counters to start from zero. The test doesn't need it: pgss-snapshot.sql before and after each
-- step, compared with pgss-diff.mjs, gives each step's share without resetting anything, and others
-- may rely on the counters (James's monitor records differences for the same reason).
--
--   sudo -u postgres psql -d open-msupply-database -f pgss-reset.sql
SELECT pg_stat_statements_reset();
