import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  analyse,
  DEFAULT_BURST_MS,
  findRepeats,
  isSave,
  lastAttempts,
  parseArgs,
  readLogs,
  render,
  selectLogs,
  stableKey,
} from './request-report.mjs';

const q = (t, op, variables, page = 1) => ({
  t,
  kind: 'query',
  op,
  variables,
  page,
});
const m = (t, op, variables, page = 1) => ({
  t,
  kind: 'mutation',
  op,
  variables,
  page,
});
const http = (t, op, variables, page = 1) => ({
  t,
  kind: 'http',
  op,
  variables,
  page,
});
const load = (t, page = 1) => ({ t, kind: 'load', op: 'GET /', page });
const log = (title, requests, sockets = []) => ({
  title: [title],
  file: 'example-regression.spec.ts',
  project: 'chromium',
  status: 'passed',
  durationMs: 1000,
  requests,
  sockets,
});

describe('stableKey', () => {
  it('treats objects with the same keys in another order as the same', () => {
    expect(stableKey({ a: 1, b: { c: 2, d: 3 } })).toBe(
      stableKey({ b: { d: 3, c: 2 }, a: 1 })
    );
  });

  it('keeps array order, since it changes what was asked for', () => {
    expect(stableKey({ ids: [1, 2] })).not.toBe(stableKey({ ids: [2, 1] }));
  });

  it('treats no variables and null variables as the same', () => {
    expect(stableKey(undefined)).toBe(stableKey(null));
  });
});

describe('findRepeats', () => {
  it('calls an identical query sent again within the window a burst', () => {
    const found = findRepeats([
      q(0, 'patients', { first: 20 }),
      q(40, 'patients', { first: 20 }),
    ]);
    expect(found).toEqual([
      { op: 'patients', kind: 'query', t: 40, gapMs: 40, burst: true },
    ]);
  });

  it('calls one sent again after the window a repeat', () => {
    const [found] = findRepeats([q(0, 'me', {}), q(5000, 'me', {})], 1000);
    expect(found).toMatchObject({ gapMs: 5000, burst: false });
  });

  it('does not count the same operation with other variables', () => {
    expect(
      findRepeats([
        q(0, 'patients', { filter: 'a' }),
        q(10, 'patients', { filter: 'ab' }),
      ])
    ).toEqual([]);
  });

  it('does not count the same request from two different pages', () => {
    expect(findRepeats([q(0, 'me', {}, 1), q(10, 'me', {}, 2)])).toEqual([]);
  });

  it('does not count a reload after a save', () => {
    expect(
      findRepeats([
        q(0, 'prescription', { id: 'p1' }),
        m(100, 'updatePrescription', { id: 'p1' }),
        q(200, 'prescription', { id: 'p1' }),
      ])
    ).toEqual([]);
  });

  it('does not count the page loading everything again after a reload', () => {
    expect(
      findRepeats([load(0), q(10, 'me', {}), load(200), q(210, 'me', {})])
    ).toEqual([]);
  });

  it('still counts a request sent twice after the reload', () => {
    const found = findRepeats([
      load(0),
      q(10, 'me', {}),
      load(200),
      q(210, 'me', {}),
      q(220, 'me', {}),
    ]);
    expect(found).toMatchObject([{ t: 220, gapMs: 10, burst: true }]);
  });

  it('does not let one page reloading reset another', () => {
    const found = findRepeats([
      q(0, 'me', {}, 1),
      load(5, 2),
      q(10, 'me', {}, 1),
    ]);
    expect(found).toMatchObject([{ t: 10, burst: true }]);
  });

  it('counts a save sent twice in a row', () => {
    const found = findRepeats([
      m(0, 'insertPrescriptionLine', { id: 'l1' }),
      m(30, 'insertPrescriptionLine', { id: 'l1' }),
    ]);
    expect(found).toMatchObject([
      { op: 'insertPrescriptionLine', kind: 'mutation', burst: true },
    ]);
  });

  it('compares each request with the last identical one, not the first', () => {
    const found = findRepeats([
      q(0, 'syncStatus', {}),
      q(1500, 'syncStatus', {}),
      q(1600, 'syncStatus', {}),
    ]);
    expect(found.map(f => [f.gapMs, f.burst])).toEqual([
      [1500, false],
      [100, true],
    ]);
  });

  it('reads requests in time order, whatever order they were logged in', () => {
    const found = findRepeats([q(50, 'me', {}), q(0, 'me', {})]);
    expect(found).toMatchObject([{ t: 50, gapMs: 50 }]);
  });

  it('does not count a reload after a save that is not GraphQL', () => {
    // Deleting a document, then the shipment reading itself again.
    expect(
      findRepeats([
        q(0, 'inboundShipment', { id: 'a' }),
        http(100, 'DELETE /sync_files/invoice/a/f1'),
        q(300, 'inboundShipment', { id: 'a' }),
      ])
    ).toEqual([]);
  });

  it('still counts a request sent twice around a GET that is not GraphQL', () => {
    expect(
      findRepeats([
        q(0, 'inboundShipment', { id: 'a' }),
        http(100, 'GET /files', { id: 'f1' }),
        q(300, 'inboundShipment', { id: 'a' }),
      ])
    ).toMatchObject([{ op: 'inboundShipment', burst: true }]);
  });

  it('never counts a save that is not GraphQL as sent again', () => {
    // Two documents uploaded to one order: the bodies differ, unrecorded.
    expect(
      findRepeats([
        http(0, 'POST /sync_files/purchase_order/po1'),
        http(100, 'POST /sync_files/purchase_order/po1'),
      ])
    ).toEqual([]);
  });

  it('does not count the same address with another query string', () => {
    expect(
      findRepeats([
        http(0, 'GET /files', { id: 'A' }),
        http(100, 'GET /files', { id: 'B' }),
      ])
    ).toEqual([]);
  });

  it('does not count a refresh sent again once a save in flight is answered', () => {
    // The list was read while the save was on its way (answered at 150),
    // then read again for the saved data.
    expect(
      findRepeats([
        { ...m(0, 'updatePrescriptionLine', { id: 'l1' }), ms: 150 },
        q(10, 'prescriptionLines', { id: 'p1' }),
        q(200, 'prescriptionLines', { id: 'p1' }),
      ])
    ).toEqual([]);
  });

  it('still counts a request sent twice while a save is still in flight', () => {
    expect(
      findRepeats([
        { ...m(0, 'updatePrescriptionLine', { id: 'l1' }), ms: 500 },
        q(10, 'prescriptionLines', { id: 'p1' }),
        q(200, 'prescriptionLines', { id: 'p1' }),
      ])
    ).toMatchObject([{ op: 'prescriptionLines', burst: true }]);
  });

  it('counts a save sent again after the first was answered', () => {
    expect(
      findRepeats([
        { ...m(0, 'insertPrescriptionLine', { id: 'l1' }), ms: 50 },
        { ...m(100, 'insertPrescriptionLine', { id: 'l1' }), ms: 50 },
      ])
    ).toMatchObject([{ op: 'insertPrescriptionLine', burst: true }]);
  });

  it("lets a save on one page reset another page's count", () => {
    // Data saved in one tab is a reason for another tab to read it again.
    expect(
      findRepeats([
        q(0, 'stockLines', {}, 1),
        m(100, 'insertStocktake', { id: 's1' }, 2),
        q(200, 'stockLines', {}, 1),
      ])
    ).toEqual([]);
  });
});

describe('isSave', () => {
  it('counts a mutation and a request that is not GraphQL and not a read', () => {
    expect(isSave(m(0, 'insertStocktake', {}))).toBe(true);
    expect(isSave(http(0, 'POST /files'))).toBe(true);
    expect(isSave(http(0, 'DELETE /sync_files/invoice/a/f1'))).toBe(true);
    expect(isSave(http(0, 'PUT /upload'))).toBe(true);
  });

  it('does not count a query, a read or a page load', () => {
    expect(isSave(q(0, 'stocktakes', {}))).toBe(false);
    expect(isSave(http(0, 'GET /files'))).toBe(false);
    expect(isSave(http(0, 'HEAD /files'))).toBe(false);
    expect(isSave(load(0))).toBe(false);
  });
});

describe('lastAttempts', () => {
  it("keeps only each test's last attempt", () => {
    const first = { ...log('a', [q(0, 'me', {})]), retry: 0 };
    const second = { ...log('a', []), retry: 1 };
    const other = log('b', []);
    expect(lastAttempts([second, first, other])).toEqual([second, other]);
  });

  it('keeps the same test run under two projects apart', () => {
    const one = log('a', []);
    const two = { ...log('a', []), project: 'chromium-2' };
    expect(lastAttempts([one, two])).toEqual([one, two]);
  });
});

describe('parseArgs', () => {
  const DIR = '/results';

  it('defaults every option', () => {
    expect(parseArgs([], DIR)).toEqual({
      dir: DIR,
      burstMs: DEFAULT_BURST_MS,
      top: 20,
      only: [],
      skip: [],
    });
  });

  it('reads every option', () => {
    expect(
      parseArgs(
        [
          '/other',
          '--burst-ms',
          '500',
          '--top',
          '5',
          '--only',
          'a',
          '--skip',
          'b',
          '--skip',
          'c',
          '--json',
          'out.json',
        ],
        DIR
      )
    ).toEqual({
      dir: '/other',
      burstMs: 500,
      top: 5,
      only: ['a'],
      skip: ['b', 'c'],
      json: 'out.json',
    });
  });

  it('refuses a number option that is not a whole number', () => {
    expect(parseArgs(['--burst-ms', 'soon'], DIR).error).toMatch(/--burst-ms/);
    expect(parseArgs(['--top', '-1'], DIR).error).toMatch(/--top/);
  });

  it('refuses an option with no value', () => {
    expect(parseArgs(['--burst-ms'], DIR).error).toMatch(/needs a value/);
    expect(parseArgs(['--only', '--top', '5'], DIR).error).toMatch(
      /--only needs a value/
    );
  });

  it('refuses an option it does not know', () => {
    expect(parseArgs(['--bursts', '5'], DIR).error).toMatch(/Unknown/);
  });
});

describe('analyse', () => {
  const logs = [
    log('opens a patient', [
      q(0, 'patient', { id: 'a' }),
      q(10, 'patient', { id: 'a' }),
      q(20, 'patient', { id: 'a' }),
      q(30, 'me', {}),
    ]),
    log(
      'searches patients',
      [q(0, 'patient', { id: 'b' }), q(5000, 'patient', { id: 'b' })],
      [{ t: 0, event: 'open', page: 1 }]
    ),
  ];

  it('adds up every test', () => {
    expect(analyse(logs).totals).toEqual({
      tests: 2,
      requests: 6,
      loads: 0,
      bursts: 2,
      repeats: 1,
      socketsOpened: 1,
    });
  });

  it('rolls each operation up across tests', () => {
    const patient = analyse(logs).operations.find(o => o.op === 'patient');
    expect(patient).toEqual({
      op: 'patient',
      kind: 'query',
      sent: 5,
      tests: 2,
      bursts: 2,
      repeats: 1,
      burstTests: 1,
    });
  });

  it('names an operation nothing sent twice with no bursts', () => {
    expect(analyse(logs).operations.find(o => o.op === 'me')).toMatchObject({
      sent: 1,
      bursts: 0,
      repeats: 0,
    });
  });

  it('counts page loads apart from requests', () => {
    const [test] = analyse([log('reloads', [load(0), q(5, 'me', {})])]).tests;
    expect(test).toMatchObject({ requests: 1, loads: 1 });
  });
});

describe('selectLogs', () => {
  const logs = [
    log('Dispensing: the Simple screen › saves'),
    log('Dispensing: list › filters'),
  ].map(l => ({ ...l, requests: [] }));

  it('keeps every test with no --only or --skip', () => {
    expect(selectLogs(logs)).toHaveLength(2);
  });

  it('drops the tests whose name contains a --skip text', () => {
    expect(
      selectLogs(logs, { skip: ['Simple screen'] }).map(l => l.title[0])
    ).toEqual(['Dispensing: list › filters']);
  });

  it('keeps only the tests whose name contains an --only text', () => {
    expect(
      selectLogs(logs, { only: ['Simple screen'] }).map(l => l.title[0])
    ).toEqual(['Dispensing: the Simple screen › saves']);
  });
});

describe('render', () => {
  it('lists the operations that burst, and the tests they burst in', () => {
    const report = render(
      analyse([
        log('opens a patient', [
          q(0, 'patient', { id: 'a' }),
          q(10, 'patient', { id: 'a' }),
        ]),
      ])
    );
    expect(report).toContain('| `patient` | query | 2 | 1 | 0 | 1 |');
    expect(report).toContain(
      '- **example-regression.spec.ts › opens a patient** (2 requests): `patient` ×1'
    );
  });

  it('says so when nothing was sent twice', () => {
    const report = render(analyse([log('quiet', [q(0, 'me', {})])]));
    expect(report).toContain(
      '## Operations sent again within a burst\n\nNone.'
    );
  });
});

describe('readLogs', () => {
  it('finds every requests.json under the folder, at any depth', () => {
    const dir = mkdtempSync(join(tmpdir(), 'request-report-'));
    mkdirSync(join(dir, 'a', 'b'), { recursive: true });
    writeFileSync(
      join(dir, 'a', 'requests.json'),
      JSON.stringify(log('a', []))
    );
    writeFileSync(
      join(dir, 'a', 'b', 'requests.json'),
      JSON.stringify(log('b', []))
    );
    writeFileSync(join(dir, 'a', 'trace.zip'), '');
    expect(
      readLogs(dir)
        .map(l => l.title[0])
        .sort()
    ).toEqual(['a', 'b']);
  });
});
