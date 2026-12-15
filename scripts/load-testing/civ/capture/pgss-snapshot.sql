-- pg_stat_statements snapshot, READ-ONLY. Take one before and one after each step (or let
-- server-capture.sh take them at the step boundaries), then compare two with pgss-diff.mjs.
-- Nothing is reset or written in the database: the run's share is the difference between snapshots.
--
--   psql "$PG_URL" -v outfile=pgss-x1-start.csv -f pgss-snapshot.sql
--   sudo -u postgres psql -d open-msupply-database -v outfile=/tmp/pgss-x1-start.csv -f pgss-snapshot.sql
--
-- The file is written by psql on the machine running psql (\o), not by the server. Query text needs
-- superuser or the pg_read_all_stats role; without it the text reads <insufficient privilege> and
-- the numbers still compare by queryid.
\set ON_ERROR_STOP on
\if :{?outfile}
\else
  \echo 'Give an output file: -v outfile=pgss-<label>.csv'
  \quit
\endif
-- outfile=- writes to psql's own output (server-capture.sh: psql may run as another user, who can't
-- reopen the caller's pipe as /dev/stdout).
SELECT :'outfile' = '-' AS to_stdout \gset
BEGIN READ ONLY;
\if :to_stdout
\else
  \o :outfile
\endif
COPY (
  SELECT
    extract(epoch FROM clock_timestamp())::bigint AS epoch,
    (SELECT extract(epoch FROM stats_reset)::bigint FROM pg_stat_statements_info) AS stats_reset_epoch,
    s.queryid,
    sum(s.calls) AS calls,
    round(sum(s.total_exec_time)::numeric, 1) AS total_exec_ms,
    sum(s.rows) AS rows,
    sum(s.shared_blks_hit) AS shared_blks_hit,
    sum(s.shared_blks_read) AS shared_blks_read,
    sum(s.temp_blks_written) AS temp_blks_written,
    left(min(s.query), 2000) AS query
  FROM pg_stat_statements s
  JOIN pg_database d ON d.oid = s.dbid
  WHERE d.datname = current_database()
  GROUP BY s.queryid
) TO STDOUT WITH (FORMAT csv, HEADER);
\if :to_stdout
\else
  \o
  \echo 'wrote' :outfile
\endif
COMMIT;
