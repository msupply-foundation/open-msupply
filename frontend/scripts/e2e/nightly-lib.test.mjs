/* eslint-disable camelcase -- the GitHub REST API's field names. */
import { describe, expect, it, vi } from 'vitest';
import { crc32, deflateRawSync } from 'node:zlib';
import {
  cluesMarkdown,
  earlierIssuesFor,
  gatherClues,
  historyLine,
  legKey,
  planIssue,
  readZipEntry,
  regressedKeysInBody,
  relatedCommits,
  setFromBody,
  setMarker,
  specFileOf,
  splitLegKey,
  syncTrackingIssue,
  testsFromReport,
} from './nightly-lib.mjs';

/**
 * A zip in the shape upload-artifact streams: sizes left out of each local
 * header (flag bit 3) and carried only by the data descriptor and the central
 * directory — the case a local-header reader gets wrong.
 */
const streamedZip = (files, deflate = true) => {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text);
    const data = deflate ? deflateRawSync(raw) : raw;
    const nameBuf = Buffer.from(name);
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 6); // sizes in the data descriptor
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt16LE(nameBuf.length, 26);
    const descriptor = Buffer.alloc(16);
    descriptor.writeUInt32LE(0x08074b50, 0);
    descriptor.writeUInt32LE(crc, 4);
    descriptor.writeUInt32LE(data.length, 8);
    descriptor.writeUInt32LE(raw.length, 12);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 8);
    central.writeUInt16LE(deflate ? 8 : 0, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data, descriptor);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length + 16;
  }
  const dir = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(files).length, 8);
  eocd.writeUInt16LE(Object.keys(files).length, 10);
  eocd.writeUInt32LE(dir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, eocd]);
};

describe('readZipEntry', () => {
  it('reads a deflated entry whose sizes are only in the central directory', () => {
    const zip = streamedZip({ 'a.txt': 'first', 'results.json': '{"ok":1}' });
    expect(readZipEntry(zip, 'results.json')?.toString()).toBe('{"ok":1}');
  });
  it('reads a stored entry', () => {
    const zip = streamedZip({ 'results.json': 'plain' }, false);
    expect(readZipEntry(zip, 'results.json')?.toString()).toBe('plain');
  });
  it('returns null for a missing entry or a non-zip', () => {
    expect(
      readZipEntry(streamedZip({ 'a.txt': 'x' }), 'results.json')
    ).toBeNull();
    expect(
      readZipEntry(Buffer.from('not a zip at all, honestly'), 'x')
    ).toBeNull();
  });
});

describe('testsFromReport', () => {
  it('keys tests by file and describe chain, and keeps the last attempt’s first error line', () => {
    const report = {
      suites: [
        {
          title: 'a.spec.ts',
          file: 'a.spec.ts',
          suites: [
            {
              title: 'Group',
              file: 'a.spec.ts',
              specs: [
                {
                  title: 'does it',
                  file: 'a.spec.ts',
                  tests: [
                    {
                      status: 'unexpected',
                      results: [
                        { errors: [{ message: 'first try' }] },
                        {
                          errors: [
                            { message: '\u001b[31mboom\u001b[0m\nstack' },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
    expect(testsFromReport(report).get('a.spec.ts › Group › does it')).toEqual({
      outcome: 'unexpected',
      error: 'boom',
    });
  });

  it('keeps the worst outcome when a key recurs across projects (one setup per server)', () => {
    const setup = (status, message) => ({
      status,
      results: [{ errors: message ? [{ message }] : [] }],
    });
    const report = {
      suites: [
        {
          title: 'auth.setup.ts',
          file: 'auth.setup.ts',
          specs: [
            {
              title: 'Auth',
              file: 'auth.setup.ts',
              tests: [
                setup('expected'),
                setup('unexpected', 'login refused'),
                setup('expected'),
              ],
            },
          ],
        },
      ],
    };
    expect(testsFromReport(report).get('auth.setup.ts › Auth')).toEqual({
      outcome: 'unexpected',
      error: 'login refused',
    });
  });
});

describe('historyLine', () => {
  it('calls a test that failed or retried before intermittent', () => {
    const line = historyLine(
      ['expected', 'unexpected', 'flaky', undefined],
      'unexpected'
    );
    expect(line).toContain('`✅❌⚠️·` → ❌');
    expect(line).toContain(
      'failed 1 of the previous 3 runs, passed on retry in 1'
    );
    expect(line).toContain('likely intermittent');
  });
  it('calls an all-green history a first failure', () => {
    expect(historyLine(['expected', 'expected'], 'unexpected')).toContain(
      'first failure in this window'
    );
  });
  it('says so when no earlier run has the test', () => {
    expect(historyLine([undefined, undefined], 'unexpected')).toContain(
      'no earlier runs'
    );
  });

  // One nightly a day from 2026-12-12, each at its own commit.
  const nightly = (outcome, day) => ({
    outcome,
    startTime: `2026-12-${String(11 + day).padStart(2, '0')}T08:19:00.000Z`,
    commit: `c${day}`.padEnd(40, '0'),
    url: `https://gh/o/r/actions/runs/${day}`,
  });
  const nightlies = outcomes => outcomes.map((o, i) => nightly(o, i + 1));
  const pass = n => Array(n).fill('expected');
  const fail = n => Array(n).fill('unexpected');

  // #3377: passed twice, then red on every run since. 8 of 10 failed, and
  // that is a break, not a flake.
  it('calls an unbroken red run since a pass consistent, and says where it started', () => {
    const line = historyLine(
      nightlies([...pass(2), ...fail(8)]),
      'unexpected',
      {
        repoUrl: 'https://gh/o/r',
      }
    );
    expect(line).toContain('`✅✅❌❌❌❌❌❌❌❌` → ❌');
    expect(line).toContain('failed 8 of the previous 10 runs');
    expect(line).toContain(
      'failing on every run since [2026-12-14 at `c300000`](https://gh/o/r/actions/runs/3) (9 in a row with this one); consistent, not intermittent.'
    );
    expect(line).toContain(
      'It last passed [2026-12-13 at `c200000`](https://gh/o/r/actions/runs/2): look at [what changed between the two](https://gh/o/r/compare/c20000000000...c30000000000).'
    );
    expect(line).not.toContain('likely intermittent');
  });
  it('calls a streak consistent from the outcomes alone when the runs are unknown', () => {
    const line = historyLine([...pass(2), ...fail(8)], 'unexpected');
    expect(line).toContain(
      'failing on the last 9 runs in a row; consistent, not intermittent.'
    );
    expect(line).not.toContain('likely intermittent');
  });
  it('calls an alternating pass/fail history intermittent', () => {
    const line = historyLine(
      ['expected', 'unexpected', 'expected', 'unexpected', 'expected'],
      'unexpected'
    );
    expect(line).toContain('failed 2 of the previous 5 runs');
    expect(line).toContain('**has failed before; likely intermittent**');
    expect(line).not.toContain('consistent');
  });
  it('calls a short red run after earlier failures intermittent, not consistent', () => {
    const line = historyLine(
      ['unexpected', 'expected', 'expected', 'unexpected'],
      'unexpected'
    );
    expect(line).toContain('likely intermittent');
    expect(line).not.toContain('consistent');
  });
  it('calls a first failure after a clean window a first failure', () => {
    const line = historyLine(nightlies(pass(10)), 'unexpected');
    expect(line).toContain(
      '(failed 0 of the previous 10 runs) — first failure'
    );
    expect(line).not.toContain('intermittent');
    expect(line).not.toContain('consistent');
  });
  it('names a two-run streak without calling it consistent yet', () => {
    const line = historyLine(
      nightlies([...pass(3), 'unexpected']),
      'unexpected'
    );
    expect(line).toContain(
      'failing on every run since [2026-12-15 at `c400000`](https://gh/o/r/actions/runs/4) (2 in a row with this one); passed every run before.'
    );
    expect(line).not.toContain('intermittent');
    expect(line).not.toContain('consistent');
  });
  it('says a long streak is consistent now even after earlier failures', () => {
    const line = historyLine(
      nightlies(['unexpected', 'expected', ...fail(3)]),
      'unexpected'
    );
    expect(line).toContain(
      '(4 in a row with this one); consistent now, though it also failed earlier in the window.'
    );
    expect(line).not.toContain('likely intermittent');
  });
  it('makes no claim about a short streak that fills the window', () => {
    const line = historyLine(['unexpected'], 'unexpected');
    expect(line).toContain(
      'failing on every run in this window (2 in a row with this one; it started before the window).** Look from the baseline.'
    );
    expect(line).not.toContain('passed every run before');
  });
  it('says when the streak started before the window', () => {
    const line = historyLine(nightlies(fail(5)), 'unexpected');
    expect(line).toContain(
      'failing on every run in this window (6 in a row with this one; it started before the window); consistent, not intermittent.** Look from the baseline.'
    );
  });
  it('points past the code when the streak began on the commit that last passed', () => {
    const runs = nightlies([...pass(1), ...fail(3)]);
    runs[1].commit = runs[0].commit;
    expect(historyLine(runs, 'unexpected')).toContain(
      'the same commit, so look beyond the code: dates, data, the runner.'
    );
  });
  it('lets a skipped or missing run neither break nor extend a streak', () => {
    const line = historyLine(
      ['expected', 'unexpected', 'skipped', undefined, 'unexpected'],
      'unexpected'
    );
    expect(line).toContain('failing on the last 3 runs in a row');
  });
  it('treats a pass on retry as breaking a streak', () => {
    expect(
      historyLine(['unexpected', 'unexpected', 'flaky'], 'unexpected')
    ).toContain('likely intermittent');
  });
});

describe('relatedCommits', () => {
  const commits = [
    { sha: 'a1', message: 'app', files: ['frontend/src/x.tsx'] },
    { sha: 'b2', message: 'spec', files: ['frontend/e2e/specs/dash.spec.ts'] },
    {
      sha: 'c3',
      message: 'other spec',
      files: ['frontend/e2e/specs/other.spec.ts'],
    },
    {
      sha: 'd4',
      message: 'data',
      files: ['server/data/e2e/export.json', 'README.md'],
    },
  ];
  it('keeps commits touching the spec itself or the shared suite support', () => {
    const hits = relatedCommits(commits, 'dash.spec.ts');
    expect(hits.map(h => h.sha)).toEqual(['b2', 'd4']);
    expect(hits[1].touched).toEqual(['server/data/e2e/export.json']);
  });
});

describe('issue markers', () => {
  it('round-trips the regression set, sorted', () => {
    expect(setFromBody(`x\n${setMarker(['b', 'a'])}\ny`)).toEqual(['a', 'b']);
    expect(setFromBody('no marker')).toBeNull();
  });
  it('reads regressions from an older issue’s report, not its every-test table', () => {
    const body = [
      '### ❌ develop — regressions, passed in the baseline, failing now (1)',
      '',
      '- `a.spec.ts › real regression` — Error: x',
      '',
      '### Every test not green (2)',
      '| `b.spec.ts › only pre-existing` | ⏳ pre-existing |',
    ].join('\n');
    expect(regressedKeysInBody(body)).toEqual(['a.spec.ts › real regression']);
    expect(
      earlierIssuesFor([{ number: 1, body }], 'b.spec.ts › only pre-existing')
    ).toEqual([]);
  });
});

describe('planIssue', () => {
  const open = { number: 7, body: setMarker(['a', 'b']) };
  it('opens an issue on the first red, closes it on green, ignores green with none open', () => {
    expect(
      planIssue({ outcome: 'failure', open: undefined, keys: ['a'] })
    ).toEqual({
      action: 'create',
    });
    expect(planIssue({ outcome: 'success', open, keys: [] })).toEqual({
      action: 'close',
    });
    expect(
      planIssue({ outcome: 'success', open: undefined, keys: [] })
    ).toEqual({
      action: 'none',
    });
  });
  it('compares against an older issue’s report when it has no set marker', () => {
    const legacy = {
      number: 4,
      body: '### ❌ d — regressions, passed in the baseline, failing now (1)\n\n- `a` — Error\n',
    };
    expect(
      planIssue({ outcome: 'failure', open: legacy, keys: ['a'] })
    ).toEqual({
      action: 'update',
      added: [],
      removed: [],
    });
  });
  it('reports which regressions were added and removed while red', () => {
    expect(planIssue({ outcome: 'failure', open, keys: ['b', 'c'] })).toEqual({
      action: 'update',
      added: ['c'],
      removed: ['a'],
    });
    expect(planIssue({ outcome: 'failure', open, keys: ['b', 'a'] })).toEqual({
      action: 'update',
      added: [],
      removed: [],
    });
  });
});

describe('syncTrackingIssue', () => {
  const fakeGithub = ({ open = [], closed = [] } = {}) => {
    const github = {
      paginate: vi.fn(async (_fn, { state }) =>
        state === 'open' ? open : closed
      ),
      rest: {
        issues: {
          listForRepo: vi.fn(),
          create: vi.fn(async () => ({ data: { number: 99 } })),
          update: vi.fn(async () => ({})),
          createComment: vi.fn(async () => ({})),
        },
      },
    };
    return github;
  };
  const base = {
    owner: 'o',
    repo: 'r',
    key: 'develop',
    tag: 't1',
    runUrl: 'https://run',
    report: 'REPORT',
  };
  const summary = { infra: false, regressions: [{ key: 'a.spec.ts › x' }] };

  it('creates a fresh issue that links the previous streak', async () => {
    const github = fakeGithub({
      closed: [
        {
          number: 3,
          closed_at: '2026-09-01',
          body: '<!-- e2e-nightly-regression:develop -->',
        },
        {
          number: 5,
          closed_at: '2026-09-20',
          body: '<!-- e2e-nightly-regression:develop -->',
        },
        {
          number: 6,
          closed_at: '2026-09-25',
          body: '<!-- e2e-nightly-regression:v3-RC -->',
        },
      ],
    });
    const res = await syncTrackingIssue({
      ...base,
      github,
      outcome: 'failure',
      summary,
    });
    expect(res).toEqual({ action: 'create', number: 99 });
    const { body, labels } = github.rest.issues.create.mock.calls[0][0];
    expect(labels).toEqual(['e2e-nightly']);
    expect(body).toContain('Previous streak on `develop`: #5.');
    expect(setFromBody(body)).toEqual(['a.spec.ts › x']);
    expect(body).toContain('REPORT');
  });

  it('updates the body every red night but comments only when the set changes', async () => {
    const same = fakeGithub({
      open: [
        {
          number: 8,
          body: `<!-- e2e-nightly-regression:develop -->\n${setMarker(['a.spec.ts › x'])}`,
        },
      ],
    });
    await syncTrackingIssue({
      ...base,
      github: same,
      outcome: 'failure',
      summary,
    });
    expect(same.rest.issues.update).toHaveBeenCalledTimes(1);
    expect(same.rest.issues.createComment).not.toHaveBeenCalled();

    const changed = fakeGithub({
      open: [
        {
          number: 8,
          body: `<!-- e2e-nightly-regression:develop -->\n${setMarker(['old'])}`,
        },
      ],
    });
    await syncTrackingIssue({
      ...base,
      github: changed,
      outcome: 'failure',
      summary,
    });
    const comment = changed.rest.issues.createComment.mock.calls[0][0].body;
    expect(comment).toContain('➕ `a.spec.ts › x`');
    expect(comment).toContain('➖ `old`');
  });

  it('closes the open issue on a green run, and leaves another branch’s alone', async () => {
    const github = fakeGithub({
      open: [
        { number: 9, body: '<!-- e2e-nightly-regression:v3-RC -->' },
        { number: 8, body: '<!-- e2e-nightly-regression:develop -->' },
      ],
    });
    const res = await syncTrackingIssue({
      ...base,
      github,
      outcome: 'success',
      summary: null,
    });
    expect(res).toEqual({ action: 'close', number: 8 });
    expect(github.rest.issues.update).toHaveBeenCalledWith(
      expect.objectContaining({ issue_number: 8, state: 'closed' })
    );
  });

  it('treats a red run with no summary as an infra failure', async () => {
    const github = fakeGithub();
    await syncTrackingIssue({
      ...base,
      github,
      outcome: 'failure',
      summary: null,
    });
    expect(
      setFromBody(github.rest.issues.create.mock.calls[0][0].body)
    ).toEqual(['(infra failure)']);
  });

  it('tracks an infra failure as its own regression entry', async () => {
    const github = fakeGithub();
    await syncTrackingIssue({
      ...base,
      github,
      outcome: 'failure',
      summary: { infra: true, regressions: [] },
    });
    expect(
      setFromBody(github.rest.issues.create.mock.calls[0][0].body)
    ).toEqual(['(infra failure)']);
  });
});

describe('cluesMarkdown', () => {
  it('lists history, earlier issues and related commits per regression', () => {
    const key = 'dash.spec.ts › shows it';
    const md = cluesMarkdown({
      regressions: [{ key }],
      history: new Map([[key, ['expected', 'expected']]]),
      commits: [
        {
          sha: 'c548e547da00',
          message: 'test(e2e): seed\n\nbody',
          files: ['server/data/e2e/export.json'],
        },
        { sha: 'f00', message: 'app', files: ['frontend/src/a.ts'] },
      ],
      compareUrl: 'https://cmp',
      earlier: new Map([
        [
          key,
          [
            {
              number: 1061,
              closed_at: '2026-10-01T00:00:00Z',
              body: '<!-- e2e-nightly-regression:develop -->',
            },
          ],
        ],
      ]),
    });
    expect(md).toContain(
      '[2 commits](https://cmp) — 1 touch `frontend/src`, 0 touch the server'
    );
    expect(md).toContain('first failure in this window');
    expect(md).toContain('#1061 (`develop`, closed 2026-10-01)');
    expect(md).toContain(
      'c548e547da test(e2e): seed — `server/data/e2e/export.json`'
    );
  });
  it('says when nothing in the range touches the suite', () => {
    const key = 'x.spec.ts › y';
    const md = cluesMarkdown({
      regressions: [{ key }],
      history: new Map(),
      commits: [],
      compareUrl: null,
      earlier: new Map(),
    });
    expect(md).toContain('No commit in the range touches this spec');
    expect(md).toContain('or at intermittency');
  });
  it("doesn't send a test red on every run looking for intermittency", () => {
    const key = 'x.spec.ts › y';
    const md = cluesMarkdown({
      regressions: [{ key }],
      history: new Map([
        [key, ['expected', 'unexpected', 'unexpected', 'unexpected']],
      ]),
      commits: [],
      compareUrl: null,
      earlier: new Map(),
    });
    expect(md).toContain(
      '- No commit in the range touches this spec or the shared suite support — look at app or server changes.'
    );
    expect(md).not.toContain('or at intermittency');
  });
  it('says how much of a long range it checked, and never claims "none" for the rest', () => {
    const key = 'x.spec.ts › y';
    const md = cluesMarkdown({
      regressions: [{ key }],
      history: new Map(),
      commits: [{ sha: 'f00', message: 'app', files: ['frontend/src/a.ts'] }],
      range: { total: 1845, checked: 100 },
      compareUrl: 'https://cmp',
      earlier: new Map(),
    });
    expect(md).toContain(
      "[1845 commits](https://cmp) — of the newest 100, 1 touch `frontend/src` and 0 touch the server. The other 1745 weren't checked."
    );
    expect(md).toContain('None of the newest 100 commits touches this spec');
    expect(md).not.toContain('No commit in the range');
  });
});

describe('leg-qualified keys', () => {
  it('leaves the default leg bare and prefixes any other', () => {
    expect(legKey(null, 'auth.setup.ts › Auth')).toBe('auth.setup.ts › Auth');
    expect(legKey('plugin-example', 'auth.setup.ts › Auth')).toBe(
      '[plugin-example] auth.setup.ts › Auth'
    );
  });
  it('splits a qualified key back, and passes a bare one through', () => {
    expect(splitLegKey('[plugin-example] a.spec.ts › t')).toEqual({
      leg: 'plugin-example',
      key: 'a.spec.ts › t',
    });
    expect(splitLegKey('a.spec.ts › t')).toEqual({
      leg: null,
      key: 'a.spec.ts › t',
    });
  });
  it('finds the spec file under the leg prefix', () => {
    expect(
      specFileOf('[plugin-example] plugins/example/gate.spec.ts › gate')
    ).toBe('plugins/example/gate.spec.ts');
  });
});

describe('gatherClues', () => {
  // One previous run carrying both legs' reports, in which the SAME setup
  // test passed on the default leg and failed on the plugin leg — so a
  // history read from the wrong leg's report reads the wrong outcome.
  const report = status => ({
    suites: [
      {
        title: 'auth.setup.ts',
        file: 'auth.setup.ts',
        specs: [{ title: 'Auth', file: 'auth.setup.ts', tests: [{ status }] }],
      },
    ],
  });
  const artifacts = {
    'e2e-report-develop': report('expected'),
    'e2e-report-develop-plugin-example': report('unexpected'),
  };
  const ids = Object.keys(artifacts);
  const github = {
    rest: {
      actions: {
        listWorkflowRuns: async () => ({
          data: { workflow_runs: [{ id: 1 }, { id: 2 }] },
        }),
        listWorkflowRunArtifacts: async ({ run_id }) => ({
          data: {
            artifacts:
              run_id === 1
                ? ids.map((name, id) => ({ id, name, expired: false }))
                : [],
          },
        }),
        downloadArtifact: async ({ artifact_id }) => ({
          data: streamedZip({
            'results.json': JSON.stringify(artifacts[ids[artifact_id]]),
          }),
        }),
      },
      repos: {},
      issues: { listForRepo: async () => ({ data: [] }) },
    },
    paginate: async () => [],
  };

  it("reads each regression's history from its own leg's report", async () => {
    const md = await gatherClues({
      github,
      owner: 'o',
      repo: 'r',
      key: 'develop',
      currentRunId: 2,
      summary: {
        regressions: [
          { key: 'auth.setup.ts › Auth' },
          { key: '[plugin-example] auth.setup.ts › Auth' },
        ],
      },
      serverUrl: 'https://gh',
    });
    const [, bare, plugin] = md.split(/\*\*`/);
    expect(bare).toContain('first failure in this window');
    expect(plugin).toContain('failing on every run in this window');
  });

  // #1133: an artifact carries its own e2e-report-<leg>/ folder; one
  // uploaded before that holds a bare results.json. Both stay in the window
  // until they expire, so history reads both.
  it('reads history from both the foldered and the older flat artifact layout', async () => {
    const name = 'e2e-report-v3.03.00-RC';
    const zips = {
      11: streamedZip({
        [`${name}/results.json`]: JSON.stringify(report('unexpected')),
      }),
      12: streamedZip({ 'results.json': JSON.stringify(report('expected')) }),
    };
    const md = await gatherClues({
      github: {
        ...github,
        rest: {
          ...github.rest,
          actions: {
            listWorkflowRuns: async () => ({
              data: { workflow_runs: [{ id: 10 }, { id: 11 }, { id: 12 }] },
            }),
            listWorkflowRunArtifacts: async ({ run_id }) => ({
              data: {
                artifacts: zips[run_id]
                  ? [{ id: run_id, name, expired: false }]
                  : [],
              },
            }),
            downloadArtifact: async ({ artifact_id }) => ({
              data: zips[artifact_id],
            }),
          },
        },
      },
      owner: 'o',
      repo: 'r',
      key: 'v3.03.00-RC',
      currentRunId: 10,
      summary: { regressions: [{ key: 'auth.setup.ts › Auth' }] },
      serverUrl: 'https://gh',
    });
    // Oldest first: the flat run 12 passed, the foldered run 11 failed.
    expect(md).toContain('`✅❌`');
    expect(md).toContain('failed 1 of the previous 2 runs');
  });

  // A streak's pointer comes from each run's own report (when, at what
  // commit) and the run's link, so the gathering must carry them through.
  it('names the run and commit a streak started on, from the reports', async () => {
    const name = 'e2e-report-develop';
    // Newest first, as the API lists runs: 23 and 22 failed, 21 passed.
    const runs = { 22: 'unexpected', 21: 'unexpected', 20: 'expected' };
    const zipOf = id =>
      streamedZip({
        [`${name}/results.json`]: JSON.stringify({
          ...report(runs[id]),
          stats: { startTime: `2026-12-${id - 6}T08:00:00.000Z` },
          config: { metadata: { commit: `${id}`.padEnd(40, 'a') } },
        }),
      });
    const md = await gatherClues({
      github: {
        ...github,
        rest: {
          ...github.rest,
          actions: {
            listWorkflowRuns: async () => ({
              data: {
                workflow_runs: [23, 22, 21, 20].map(id => ({
                  id,
                  html_url: `https://gh/o/r/actions/runs/${id}`,
                })),
              },
            }),
            listWorkflowRunArtifacts: async ({ run_id }) => ({
              data: {
                artifacts: runs[run_id]
                  ? [{ id: run_id, name, expired: false }]
                  : [],
              },
            }),
            downloadArtifact: async ({ artifact_id }) => ({
              data: zipOf(artifact_id),
            }),
          },
        },
      },
      owner: 'o',
      repo: 'r',
      key: 'develop',
      currentRunId: 23,
      summary: { regressions: [{ key: 'auth.setup.ts › Auth' }] },
      serverUrl: 'https://gh',
    });
    expect(md).toContain('`✅❌❌` → ❌');
    expect(md).toContain(
      'failing on every run since [2026-12-15 at `21aaaaa`](https://gh/o/r/actions/runs/21) (3 in a row with this one); consistent, not intermittent.'
    );
    expect(md).toContain(
      'It last passed [2026-12-14 at `20aaaaa`](https://gh/o/r/actions/runs/20): look at [what changed between the two](https://gh/o/r/compare/20aaaaaaaaaa...21aaaaaaaaaa).'
    );
  });

  // The compare API pages commits OLDEST first: a range longer than a page
  // must be read from its far end, or the clues describe the wrong commits.
  it('checks the newest commits of a range longer than one page', async () => {
    const all = Array.from({ length: 250 }, (_, i) => ({
      sha: `c${i}`,
      parents: [{}],
      commit: { message: `m${i}` },
    }));
    const filesOf = {
      c5: ['server/src/old.rs'], // oldest page only — must not be counted
      c249: ['frontend/src/new.ts'],
      c160: ['frontend/e2e/specs/x.spec.ts'],
    };
    const md = await gatherClues({
      github: {
        ...github,
        rest: {
          ...github.rest,
          repos: {
            compareCommitsWithBasehead: async ({ page, per_page }) => ({
              data: {
                total_commits: all.length,
                commits: all.slice((page - 1) * per_page, page * per_page),
              },
            }),
            getCommit: async ({ ref }) => ({
              data: {
                files: (filesOf[ref] ?? []).map(filename => ({ filename })),
              },
            }),
          },
        },
      },
      owner: 'o',
      repo: 'r',
      key: 'develop',
      currentRunId: 2,
      summary: {
        regressions: [{ key: 'x.spec.ts › y' }],
        baselineCommit: 'aaaaaaaaaaaaaaaa',
        commit: 'bbbbbbbbbbbbbbbb',
      },
      serverUrl: 'https://gh',
    });
    expect(md).toContain(
      "of the newest 100, 1 touch `frontend/src` and 0 touch the server. The other 150 weren't checked."
    );
    expect(md).toContain('c160 m160 — `frontend/e2e/specs/x.spec.ts`');
  });
});
