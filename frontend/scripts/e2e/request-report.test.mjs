import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  analyse,
  findRepeats,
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
