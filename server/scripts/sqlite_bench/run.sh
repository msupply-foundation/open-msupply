#!/usr/bin/env bash
# Builds bench.c with the SQLite the server ships with, and runs it on this machine or an Android device over adb.
# On Android it also runs iobench.c: the storage's own read speed, bypassing the page cache.
#   ./run.sh local [rows]     run on this machine
#   ./run.sh android [rows]   build for arm64 Android with the NDK, push to the device and run there
# rows defaults to 1000000: ~1.7 GB of database, plus a 2 GB file for the storage test on Android.
# CACHE_KIB=65536 ./run.sh ...  sets SQLite's page cache (PRAGMA cache_size) to 64 MB; the server leaves the ~2 MB default.
# SKIP_IO=1 skips the Android storage test.
set -euo pipefail
cd "$(dirname "$0")"
target=${1:-local}
rows=${2:-1000000}

# The bundled SQLite of the libsqlite3-sys version in server/Cargo.lock
ver=$(awk '/^name = "libsqlite3-sys"/{getline; print $3}' ../../Cargo.lock | tr -d '"' | head -1)
src=$(ls -d "${CARGO_HOME:-$HOME/.cargo}"/registry/src/*/libsqlite3-sys-"$ver"/sqlite3 2>/dev/null | head -1 || true)
[ -f "$src/sqlite3.c" ] || { echo "SQLite source for libsqlite3-sys $ver not found: run a server build first"; exit 1; }
flags=(-O2 -DSQLITE_THREADSAFE=1 -DSQLITE_ENABLE_FTS5 -DSQLITE_DQS=0 -I"$src" bench.c "$src/sqlite3.c")
out=$(mktemp -d)

if [ "$target" = android ]; then
  sdk=${ANDROID_HOME:-$HOME/Library/Android/sdk}
  ndk=$(ls -d "$sdk"/ndk/* | sort -V | tail -1)
  cc=$(ls "$ndk"/toolchains/llvm/prebuilt/*/bin/aarch64-linux-android29-clang | head -1)
  adb=${ADB:-$sdk/platform-tools/adb}
  "$cc" "${flags[@]}" -o "$out/bench" -lm -ldl
  "$cc" -O2 iobench.c -o "$out/iobench"
  "$adb" push "$out/bench" /data/local/tmp/oms_sqlite_bench >/dev/null
  "$adb" push "$out/iobench" /data/local/tmp/oms_iobench >/dev/null
  "$adb" shell chmod 755 /data/local/tmp/oms_sqlite_bench /data/local/tmp/oms_iobench
  echo "# $("$adb" shell getprop ro.product.model) Android $("$adb" shell getprop ro.build.version.release), $("$adb" shell cat /proc/meminfo | head -1)"
  "$adb" shell /data/local/tmp/oms_sqlite_bench /data/local/tmp/oms_bench.sqlite "$rows" "${CACHE_KIB:-0}"
  if [ -z "${SKIP_IO:-}" ]; then
    echo "# storage, 2 GB file, page cache bypassed"
    "$adb" shell 'cd /data/local/tmp && dd if=/dev/urandom of=oms_iotest bs=1048576 count=2048 2>/dev/null && sync && ./oms_iobench oms_iotest'
  fi
  "$adb" shell rm -f /data/local/tmp/oms_iotest /data/local/tmp/oms_iobench
  "$adb" shell rm -f /data/local/tmp/oms_bench.sqlite /data/local/tmp/oms_bench.sqlite-wal /data/local/tmp/oms_bench.sqlite-shm /data/local/tmp/oms_sqlite_bench
else
  cc "${flags[@]}" -o "$out/bench" -lm
  echo "# $(uname -sm)"
  "$out/bench" "$out/bench.sqlite" "$rows" "${CACHE_KIB:-0}"
fi
rm -rf "$out"
