#!/usr/bin/env node
/*
 * `pnpm e2e:requests [dir] [--json <file>] [--burst-ms <n>] [--top <n>]
 *   [--only <text>] [--skip <text>]`
 *
 * --only / --skip keep or drop the tests whose name (file › describe › title)
 * contains the text, e.g. `--skip "Simple screen"`. Each can be given more
 * than once.
 *
 * Reads the requests.json files a run with E2E_RECORD_REQUESTS wrote
 * (e2e/helpers/requestLog.ts; default dir e2e/test-results) and prints a
 * markdown report of the requests the app sent more than once.
 *
 * A request counts as sent again when the same page sends the same operation
 * with the same variables (for a request that isn't GraphQL, the same method,
 * path and query string), and nothing in between gave it a reason to:
 * - a save: any mutation, or a request that isn't GraphQL and isn't a read
 *   (uploading or deleting a document). A save still on its way counts as
 *   in between: a request sent while it was in flight, and sent again once
 *   it was answered, is a refresh. A save that isn't GraphQL is never
 *   listed itself: its body isn't recorded, so two uploads look the same.
 * - the page loading again, since everything loads afresh after it: a reload
 *   or a typed address by the test, or the app reloading itself (a display
 *   setting, a new version). A link to a download isn't a load: the page
 *   stays.
 *
 * Sent again within --burst-ms (default 1000) of the last one is a "burst":
 * almost always two parts of the screen loading the same data, or one part
 * loading it twice. Sent again later is a "repeat": often a poll, or a
 * screen opened twice, and worth a look rather than certainly wrong.
 *
 * Counts are what matter here. The e2e database is small, so timings say
 * little about production.
 *
 * A test retried writes a file per attempt; only its last attempt is read.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_BURST_MS = 1000;

/** JSON with object keys sorted, so `{a,b}` and `{b,a}` are the same. */
export const stableKey = value =>
  JSON.stringify(value ?? null, (_key, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map(k => [k, v[k]])
        )
      : v
  );

const READS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** A mutation, or a request that isn't GraphQL and isn't a read. */
export const isSave = request =>
  request.kind === 'mutation' ||
  (request.kind === 'http' && !READS.has(request.op.split(' ')[0]));

/**
 * The requests in one test's log that were sent again, each with the gap
 * since the last identical one and whether that was a burst.
 */
export const findRepeats = (requests, burstMs = DEFAULT_BURST_MS) => {
  const sorted = [...requests].sort((a, b) => a.t - b.t);
  // Positions in time order, not times: two requests can share a millisecond.
  const lastSent = new Map();
  const lastLoad = new Map();
  let lastSave = -1;
  // Every save so far, with when it was answered (undefined if it never was).
  const saves = [];
  // A save other than the previous request itself was answered after the
  // previous one was sent: the data may have changed since, so it is a
  // refresh, not a repeat.
  const answeredBetween = (previous, t) =>
    saves.some(
      save =>
        save.i !== previous &&
        save.end !== undefined &&
        save.end > sorted[previous].t &&
        save.end <= t
    );
  const found = [];
  sorted.forEach((request, i) => {
    if (request.kind === 'load') {
      lastLoad.set(request.page, i);
      return;
    }
    const key = `${request.page}\u0000${request.op}\u0000${stableKey(request.variables)}`;
    const previous = lastSent.get(key);
    // Nothing saved since the previous one, and the page hasn't loaded again.
    // For a save sent twice, the last save IS the previous one, so it still
    // counts.
    // A save that isn't GraphQL is never counted as sent again: its body
    // isn't recorded, so two different files uploaded to one record look
    // identical. It still starts a fresh count for everything else.
    const unseenBody = request.kind === 'http' && isSave(request);
    if (
      !unseenBody &&
      previous !== undefined &&
      previous >= lastSave &&
      previous > (lastLoad.get(request.page) ?? -1) &&
      !answeredBetween(previous, request.t)
    ) {
      const gapMs = request.t - sorted[previous].t;
      found.push({
        op: request.op,
        kind: request.kind,
        t: request.t,
        gapMs,
        burst: gapMs <= burstMs,
      });
    }
    lastSent.set(key, i);
    if (isSave(request)) {
      lastSave = i;
      saves.push({
        i,
        end: request.ms === undefined ? undefined : request.t + request.ms,
      });
    }
  });
  return found;
};

const testName = log => [log.file, ...log.title].filter(Boolean).join(' › ');

/** Every test's numbers, and the same rolled up per operation. */
export const analyse = (logs, burstMs = DEFAULT_BURST_MS) => {
  const tests = logs.map(log => {
    const repeats = findRepeats(log.requests, burstMs);
    return {
      name: testName(log),
      status: log.status,
      requests: log.requests.filter(r => r.kind !== 'load').length,
      loads: log.requests.filter(r => r.kind === 'load').length,
      socketsOpened: log.sockets.filter(s => s.event === 'open').length,
      bursts: repeats.filter(r => r.burst),
      repeats: repeats.filter(r => !r.burst),
    };
  });

  const ops = new Map();
  const opFor = (op, kind) => {
    if (!ops.has(op))
      ops.set(op, {
        op,
        kind,
        sent: 0,
        tests: 0,
        bursts: 0,
        repeats: 0,
        burstTests: 0,
      });
    return ops.get(op);
  };
  logs.forEach((log, i) => {
    const seen = new Set();
    for (const request of log.requests) {
      if (request.kind === 'load') continue;
      const entry = opFor(request.op, request.kind);
      entry.sent++;
      if (!seen.has(request.op)) entry.tests++;
      seen.add(request.op);
    }
    const counted = new Set();
    for (const r of [...tests[i].bursts, ...tests[i].repeats]) {
      const entry = opFor(r.op, r.kind);
      if (r.burst) {
        entry.bursts++;
        if (!counted.has(r.op)) entry.burstTests++;
        counted.add(r.op);
      } else entry.repeats++;
    }
  });

  return {
    burstMs,
    tests,
    operations: [...ops.values()],
    totals: {
      tests: logs.length,
      requests: tests.reduce((n, t) => n + t.requests, 0),
      loads: tests.reduce((n, t) => n + t.loads, 0),
      bursts: tests.reduce((n, t) => n + t.bursts.length, 0),
      repeats: tests.reduce((n, t) => n + t.repeats.length, 0),
      socketsOpened: tests.reduce((n, t) => n + t.socketsOpened, 0),
    },
  };
};

const table = (head, rows) =>
  [
    `| ${head.join(' | ')} |`,
    `|${head.map(() => '---').join('|')}|`,
    ...rows.map(r => `| ${r.join(' | ')} |`),
  ].join('\n');

/** The markdown report. */
export const render = (analysis, top = 20) => {
  const { totals, burstMs } = analysis;
  const out = [
    '# Requests sent more than once',
    '',
    `${totals.tests} tests loaded the page ${totals.loads} times, sent ` +
      `${totals.requests} requests and opened ` +
      `${totals.socketsOpened} live-sync connections. ` +
      `${totals.bursts} requests were sent again within ${burstMs} ms ` +
      `(bursts), and ${totals.repeats} later with nothing saved in between ` +
      `(repeats).`,
    '',
  ];

  const bursting = analysis.operations
    .filter(o => o.bursts > 0)
    .sort((a, b) => b.bursts - a.bursts || b.repeats - a.repeats)
    .slice(0, top);
  out.push('## Operations sent again within a burst', '');
  out.push(
    bursting.length === 0
      ? 'None.'
      : table(
          [
            'Operation',
            'Kind',
            'Sent',
            'Bursts',
            'Repeats',
            'Tests with a burst',
          ],
          bursting.map(o => [
            `\`${o.op}\``,
            o.kind,
            o.sent,
            o.bursts,
            o.repeats,
            o.burstTests,
          ])
        ),
    ''
  );

  const busiest = [...analysis.operations]
    .sort((a, b) => b.sent - a.sent)
    .slice(0, top);
  out.push('## Most sent operations', '');
  out.push(
    table(
      ['Operation', 'Kind', 'Sent', 'Tests', 'Bursts', 'Repeats'],
      busiest.map(o => [
        `\`${o.op}\``,
        o.kind,
        o.sent,
        o.tests,
        o.bursts,
        o.repeats,
      ])
    ),
    ''
  );

  const worst = analysis.tests
    .filter(t => t.bursts.length > 0)
    .sort((a, b) => b.bursts.length - a.bursts.length)
    .slice(0, top);
  out.push('## Tests with the most bursts', '');
  if (worst.length === 0) out.push('None.', '');
  for (const t of worst) {
    const byOp = new Map();
    for (const b of t.bursts) byOp.set(b.op, (byOp.get(b.op) ?? 0) + 1);
    out.push(
      `- **${t.name}** (${t.requests} requests): ` +
        [...byOp]
          .sort((a, b) => b[1] - a[1])
          .map(([op, n]) => `\`${op}\` ×${n}`)
          .join(', ')
    );
  }
  out.push('');
  return out.join('\n');
};

/** The tests whose name contains any `only` text and no `skip` text. */
export const selectLogs = (logs, { only = [], skip = [] } = {}) =>
  logs.filter(log => {
    const name = testName(log);
    return (
      (only.length === 0 || only.some(text => name.includes(text))) &&
      !skip.some(text => name.includes(text))
    );
  });

/** Each test's last attempt only: a retry writes a file per attempt. */
export const lastAttempts = logs => {
  const latest = new Map();
  for (const log of logs) {
    const key = `${log.project}\u0000${testName(log)}`;
    const seen = latest.get(key);
    if (!seen || (log.retry ?? 0) > (seen.retry ?? 0)) latest.set(key, log);
  }
  return [...latest.values()];
};

/** Every requests.json under `dir`. */
export const readLogs = dir => {
  const logs = [];
  const walk = d => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const path = join(d, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name === 'requests.json')
        logs.push(JSON.parse(readFileSync(path, 'utf8')));
    }
  };
  walk(dir);
  return logs;
};

/**
 * The command line's options, or `{ error }` naming the first one that is
 * missing its value or isn't a number where one is needed.
 */
export const parseArgs = (argv, defaultDir) => {
  const options = {
    dir: defaultDir,
    burstMs: DEFAULT_BURST_MS,
    top: 20,
    only: [],
    skip: [],
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      options.dir = resolve(arg);
      continue;
    }
    const value = argv[++i];
    if (value === undefined || value.startsWith('--'))
      return { error: `${arg} needs a value.` };
    if (arg === '--json') options.json = value;
    else if (arg === '--only') options.only.push(value);
    else if (arg === '--skip') options.skip.push(value);
    else if (arg === '--burst-ms' || arg === '--top') {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 0)
        return { error: `${arg} needs a whole number, not "${value}".` };
      options[arg === '--top' ? 'top' : 'burstMs'] = n;
    } else return { error: `Unknown option ${arg}.` };
  }
  return options;
};

const main = argv => {
  const here = dirname(fileURLToPath(import.meta.url));
  const options = parseArgs(argv, resolve(here, '../../e2e/test-results'));
  if (options.error) {
    console.error(options.error);
    return 1;
  }
  const { dir } = options;
  if (!existsSync(dir)) {
    console.error(`No such folder: ${dir}`);
    return 1;
  }
  const logs = selectLogs(lastAttempts(readLogs(dir)), options);
  if (logs.length === 0) {
    console.error(
      `No requests.json under ${relative(process.cwd(), dir) || '.'}` +
        (options.only.length || options.skip.length
          ? ' for the tests --only/--skip kept. '
          : '. ') +
        'Run the suites with E2E_RECORD_REQUESTS=1 first, e.g. ' +
        '`E2E_RECORD_REQUESTS=1 pnpm e2e:local prescriptions-regression`.'
    );
    return 1;
  }
  const analysis = analyse(logs, options.burstMs);
  if (options.json)
    writeFileSync(options.json, JSON.stringify(analysis, null, 2));
  console.log(render(analysis, options.top));
  return 0;
};

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exit(main(process.argv.slice(2)));
