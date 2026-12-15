#!/usr/bin/env bash
#
# server-capture.sh - what the server did during a CIV load-test run, for the parts of the failure
# point k6 can't see. Run it by hand ON THE SERVER before k6 starts; Ctrl-C after k6 finishes.
# Read-only: it reads system counters, `docker stats`/`docker logs`, and pg_stat_activity /
# pg_stat_statements (SELECT and COPY TO STDOUT only).
#
# Every INTERVAL seconds it records, one CSV row each, column 1 = UTC epoch second:
#   host.csv    CPU user/system/idle/iowait/steal %, load average, memory used/available MB
#   docker.csv  the app container's CPU % and memory (OMS_CONTAINER)
#   pg.csv      Postgres client connections: total, active, idle, idle in transaction, waiting
#               (active with a wait event), waiting on Lock / LWLock / IO / Client, max_connections,
#               and the longest-running active query in seconds
# and continuously:
#   pool.log    the app's "DB pool" warnings with their epoch: "DB pool exhausted: N/M connections in
#               use" (no idle connection when a request asked) and "DB pool: waited N ms for
#               connection" (repository/src/db_diesel/mod.rs) - the failure point's first criterion
#   pool_per_minute.csv  (at stop) those warnings counted per minute (epoch of the minute) and kind
# With RUN_START set (the "RUN START" time k6 prints), a pg_stat_statements snapshot at each step
# boundary: pgss-x<m>-start.csv, and pgss-end.csv at stop. Compare two with pgss-diff.mjs.
#
# Usage (variables after sudo: sudo drops exported ones):
#   sudo OMS_CONTAINER=omsupply-server PSQL_CMD='sudo -u postgres psql' \
#        PG_URL='dbname=open-msupply-database' \
#        RUN_START=2026-12-16T01:00:00Z STEPS=1,2,3,5,7,10,14,20 STEP_MINUTES=10 \
#        ./server-capture.sh [outdir]
#
# James's monitor/server-monitor.sh (one folder up) samples more (per-process, disk, every query
# snapshot) every second; run it instead or as well if you want that detail.

set -u

INTERVAL=${INTERVAL:-5}
OMS_CONTAINER=${OMS_CONTAINER:-}
PSQL_CMD=${PSQL_CMD:-psql}
PG_URL=${PG_URL:-}
RUN_START=${RUN_START:-}
STEPS=${STEPS:-1,2,3,5,7,10,14,20}
STEP_MINUTES=${STEP_MINUTES:-10}
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${1:-civ-capture-$(date -u +%Y%m%dT%H%M%SZ)}
mkdir -p "$OUT"
OUT=$(cd "$OUT" && pwd)
PIDS=()

psql_q() { # psql_q <sql>: one unaligned row, fields separated by commas
  [ -n "$PG_URL" ] || return 1
  PGCONNECT_TIMEOUT=5 $PSQL_CMD "$PG_URL" -X -A -t -F, -c "$1" 2>/dev/null
}

pgss_snapshot() { # pgss_snapshot <label>
  [ -n "$PG_URL" ] || return 0
  # Through stdin, so the postgres user needn't read this folder; the file is written by psql here.
  # outfile=- : psql writes the CSV to its own output, which it can always do as another user.
  $PSQL_CMD "$PG_URL" -X -q -v outfile=- < "$HERE/pgss-snapshot.sql" > "$OUT/pgss-$1.csv" 2>> "$OUT/errors.log"
  if [ "$(wc -l < "$OUT/pgss-$1.csv")" -lt 2 ]; then
    echo "pgss snapshot $1 is empty: see $OUT/errors.log (is pg_stat_statements installed?)" >&2
  fi
}

echo "epoch,cpu_us,cpu_sy,cpu_id,cpu_wa,cpu_st,load1,mem_used_mb,mem_available_mb" > "$OUT/host.csv"
(
  while :; do
    v=$(vmstat 1 2 | tail -1)
    us=$(echo "$v" | awk '{print $13}'); sy=$(echo "$v" | awk '{print $14}'); id=$(echo "$v" | awk '{print $15}')
    wa=$(echo "$v" | awk '{print $16}'); st=$(echo "$v" | awk '{print $17}')
    load=$(cut -d' ' -f1 /proc/loadavg)
    mem=$(free -m | awk '/^Mem:/ {print $3","$7}')
    echo "$(date +%s),$us,$sy,$id,$wa,$st,$load,$mem" >> "$OUT/host.csv"
    sleep $((INTERVAL > 1 ? INTERVAL - 1 : 0))
  done
) & PIDS+=($!)

if [ -n "$OMS_CONTAINER" ]; then
  echo "epoch,cpu_pct,mem_usage" > "$OUT/docker.csv"
  (
    while :; do
      s=$(docker stats --no-stream --format '{{.CPUPerc}},{{.MemUsage}}' "$OMS_CONTAINER" 2>/dev/null | tr -d '%')
      [ -n "$s" ] && echo "$(date +%s),$s" >> "$OUT/docker.csv"
      sleep "$INTERVAL"
    done
  ) & PIDS+=($!)
  # The pool warnings, stamped with the epoch they were read at (docker adds its own time too).
  (
    docker logs -f --timestamps --since "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$OMS_CONTAINER" 2>&1 \
      | grep --line-buffered 'DB pool' \
      | while IFS= read -r line; do echo "$(date +%s) $line"; done >> "$OUT/pool.log"
  ) & PIDS+=($!)
fi

if [ -n "$PG_URL" ]; then
  echo "epoch,connections,active,idle,idle_in_txn,waiting,wait_lock,wait_lwlock,wait_io,wait_client,max_connections,longest_active_s" > "$OUT/pg.csv"
  SQL="SELECT count(*), count(*) FILTER (WHERE state='active'), count(*) FILTER (WHERE state='idle'),
    count(*) FILTER (WHERE state LIKE 'idle in transaction%'),
    count(*) FILTER (WHERE state='active' AND wait_event_type IS NOT NULL),
    count(*) FILTER (WHERE wait_event_type='Lock'), count(*) FILTER (WHERE wait_event_type='LWLock'),
    count(*) FILTER (WHERE wait_event_type='IO'), count(*) FILTER (WHERE wait_event_type='Client'),
    current_setting('max_connections'),
    coalesce(round(max(extract(epoch FROM clock_timestamp()-query_start)) FILTER (WHERE state='active'))::int, 0)
    FROM pg_stat_activity WHERE backend_type='client backend' AND pid <> pg_backend_pid()"
  (
    while :; do
      r=$(psql_q "$SQL")
      [ -n "$r" ] && echo "$(date +%s),$r" >> "$OUT/pg.csv"
      sleep "$INTERVAL"
    done
  ) & PIDS+=($!)
  pgss_snapshot start
fi

if [ -n "$RUN_START" ] && [ -n "$PG_URL" ]; then
  t0=$(date -d "$RUN_START" +%s)
  (
    i=0
    for m in ${STEPS//,/ }; do
      at=$((t0 + i * STEP_MINUTES * 60))
      now=$(date +%s)
      [ "$at" -gt "$now" ] && sleep $((at - now))
      [ "$at" -ge "$((now - 30))" ] && pgss_snapshot "x$m-start"
      i=$((i + 1))
    done
  ) & PIDS+=($!)
fi

stop() {
  trap - INT TERM
  for p in "${PIDS[@]}"; do kill "$p" 2>/dev/null; done
  pkill -P $$ 2>/dev/null
  [ -n "$PG_URL" ] && pgss_snapshot end
  if [ -f "$OUT/pool.log" ]; then
    {
      echo "minute_epoch,exhausted,waited,failed"
      awk '{ m=int($1/60)*60;
             k = /failed to get connection/ ? "f" : (/waited/ ? "w" : (/exhausted/ ? "e" : ""));
             if (k != "") { c[m","k]++; seen[m]=1 } }
           END { for (m in seen) print m "," c[m",e"]+0 "," c[m",w"]+0 "," c[m",f"]+0 }' "$OUT/pool.log" | sort
    } > "$OUT/pool_per_minute.csv"
  fi
  tar -czf "$OUT.tar.gz" -C "$(dirname "$OUT")" "$(basename "$OUT")"
  echo
  echo "Saved $OUT and $OUT.tar.gz"
  echo "Fetch it: scp $(whoami)@$(hostname -f 2>/dev/null || hostname):$OUT.tar.gz ."
  exit 0
}
trap stop INT TERM

echo "Capturing into $OUT every ${INTERVAL}s (container: ${OMS_CONTAINER:-none}, postgres: $([ -n "$PG_URL" ] && echo yes || echo no), step snapshots: $([ -n "$RUN_START" ] && echo yes || echo no)). Ctrl-C to stop."
while :; do sleep 1; done
