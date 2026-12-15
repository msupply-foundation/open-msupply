#!/usr/bin/env node
// Compares two pg_stat_statements snapshots from pgss-snapshot.sql: what ran between them, ranked by
// database time.
//
//   node pgss-diff.mjs pgss-x1-start.csv pgss-x2-start.csv [--top 25] [--csv]
//
// Refuses if the statistics were reset between the two snapshots (the difference would be wrong).
import fs from 'node:fs';

const args = process.argv.slice(2);
const files = args.filter(a => !a.startsWith('--') && !/^\d+$/.test(a));
const topAt = args.indexOf('--top');
const top = topAt >= 0 ? Number(args[topAt + 1]) : 25;
const asCsv = args.includes('--csv');
if (files.length !== 2) {
  console.error('usage: node pgss-diff.mjs <before.csv> <after.csv> [--top N] [--csv]');
  process.exit(2);
}

// RFC 4180 CSV: quoted fields may hold commas, quotes and newlines.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (c !== '\r') field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [head, ...body] = rows;
  return body.filter(r => r.length === head.length).map(r => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

const [a, b] = files.map(f => parseCsv(fs.readFileSync(f, 'utf8')));
if (!a.length || !b.length) {
  console.error('a snapshot is empty');
  process.exit(1);
}
if (a[0].stats_reset_epoch !== b[0].stats_reset_epoch) {
  console.error('pg_stat_statements was reset between these snapshots: their difference means nothing.');
  process.exit(1);
}
const seconds = Number(b[0].epoch) - Number(a[0].epoch);
const before = new Map(a.map(r => [r.queryid, r]));
const out = [];
for (const r of b) {
  const p = before.get(r.queryid) || { calls: 0, total_exec_ms: 0, rows: 0, shared_blks_read: 0, temp_blks_written: 0 };
  const calls = Number(r.calls) - Number(p.calls);
  const ms = Number(r.total_exec_ms) - Number(p.total_exec_ms);
  if (calls <= 0 && ms <= 0) continue;
  out.push({
    queryid: r.queryid,
    calls,
    total_ms: ms,
    mean_ms: calls > 0 ? ms / calls : 0,
    rows: Number(r.rows) - Number(p.rows),
    blks_read: Number(r.shared_blks_read) - Number(p.shared_blks_read),
    temp_written: Number(r.temp_blks_written) - Number(p.temp_blks_written),
    query: r.query.replace(/\s+/g, ' ').slice(0, 160),
  });
}
out.sort((x, y) => y.total_ms - x.total_ms);
const total = out.reduce((s, r) => s + r.total_ms, 0);
if (asCsv) {
  console.log('queryid,calls,total_ms,mean_ms,share,rows,blks_read,temp_written,query');
  for (const r of out.slice(0, top)) {
    console.log([r.queryid, r.calls, r.total_ms.toFixed(1), r.mean_ms.toFixed(2), (r.total_ms / total).toFixed(4), r.rows, r.blks_read, r.temp_written, `"${r.query.replace(/"/g, '""')}"`].join(','));
  }
} else {
  console.log(`${seconds} s between snapshots; ${out.length} statements ran; ${(total / 1000).toFixed(1)} s of database time (${(total / 1000 / Math.max(1, seconds)).toFixed(2)} s per second)`);
  console.log('share  total s     calls   mean ms  query');
  for (const r of out.slice(0, top)) {
    console.log(`${((r.total_ms / total) * 100).toFixed(1).padStart(5)}% ${(r.total_ms / 1000).toFixed(1).padStart(8)} ${String(r.calls).padStart(9)} ${r.mean_ms.toFixed(1).padStart(9)}  ${r.query}`);
  }
}
