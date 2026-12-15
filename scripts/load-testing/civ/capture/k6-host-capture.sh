#!/usr/bin/env bash
#
# k6-host-capture.sh - the load generator's own load, so a step isn't blamed on the server when the
# k6 machine was the limit. Run it beside k6 on the same machine; Ctrl-C after k6 finishes.
#
#   ./capture/k6-host-capture.sh [out.csv]
#
# Every 5 s: epoch, the machine's CPU idle %, k6's CPU % and memory (MB), and TCP connections
# established. If k6 sits above ~80% of a core per core it may use, or idle drops under ~20%, the
# step's latencies include the generator: give k6 a bigger machine before trusting that step. Works
# on Linux and macOS.

set -u
OUT=${1:-k6-host-$(date -u +%Y%m%dT%H%M%SZ).csv}
INTERVAL=${INTERVAL:-5}
echo "epoch,cpu_idle_pct,k6_cpu_pct,k6_rss_mb,tcp_established" > "$OUT"
trap 'echo; echo "Saved $OUT"; exit 0' INT TERM
echo "Recording into $OUT every ${INTERVAL}s. Ctrl-C to stop."
while :; do
  if [ "$(uname)" = Darwin ]; then
    idle=$(top -l 2 -n 0 -s 1 | awk '/CPU usage/ {v=$7} END {sub("%","",v); print v}')
    est=$(netstat -an -p tcp 2>/dev/null | grep -c ESTABLISHED)
  else
    idle=$(vmstat 1 2 | tail -1 | awk '{print $15}')
    est=$(ss -tan state established 2>/dev/null | tail -n +2 | wc -l | tr -d ' ')
  fi
  k6=$(ps -axo pid=,comm=,%cpu=,rss= | awk '$2 ~ /(^|\/)k6$/ {c+=$3; r+=$4} END {printf "%.1f,%.0f", c, r/1024}')
  echo "$(date +%s),$idle,$k6,$est" >> "$OUT"
  sleep "$INTERVAL"
done
