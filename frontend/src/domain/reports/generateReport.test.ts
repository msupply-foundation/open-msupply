import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearForbiddenError,
  clearUnexpectedError,
  forbiddenError,
  unexpectedError,
} from '../../api/graphql';
import { generateReport } from './generateReport';
import { csvToExcel, mapPrintResponse } from '../reportFiles/csvToExcel';

// Generation faults belong to the control the user clicked, never the global
// unexpected-error modal (spec/reports S5 / OMS-REG-RPT-09.10): its Reload
// re-runs the same failing generation and its Go to dashboard discards the
// user's place, while the screen behind it is perfectly healthy. Both wrappers
// therefore take the `returnGraphqlErrors` opt-in (kdd/state-management) and
// must come back with a describable `error`, with the global signal left clear.

const mockFetch = (body: unknown, ok = true, status = 200) => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue({ ok, status, text: async () => JSON.stringify(body) })
  );
};

// The reported fault: the server drives headless Chrome to render a PDF, and a
// tablet's server has no Chrome executable (open-msupply#12289). It arrives as
// a plain GraphQL error — the typed union member is unreachable for it.
const chromeMissing = {
  data: null,
  errors: [
    {
      message: 'Internal error',
      extensions: {
        details: 'HTMLToPDFError("Could not auto detect a chrome executable")',
      },
    },
  ],
};

afterEach(() => {
  vi.unstubAllGlobals();
  clearUnexpectedError();
  clearForbiddenError();
});

describe('generateReport', () => {
  it('returns an untyped generation fault as a describable error, no global modal', async () => {
    mockFetch(chromeMissing);
    const result = await generateReport({ reportId: 'r1', format: 'PDF' });
    expect(result).toEqual({
      kind: 'error',
      message:
        'Internal error: HTMLToPDFError("Could not auto detect a chrome executable")',
    });
    expect(unexpectedError()).toBeUndefined();
  });

  it('returns the file handle on success', async () => {
    mockFetch({
      data: {
        generateReport: { __typename: 'PrintReportNode', fileId: 'file-1' },
      },
    });
    const result = await generateReport({ reportId: 'r1', format: 'PDF' });
    expect(result).toEqual({ kind: 'fileId', fileId: 'file-1' });
  });
});

describe('csvToExcel', () => {
  it('claims its faults too — list exports report them at the export button', async () => {
    mockFetch(chromeMissing);
    const result = await csvToExcel({
      storeId: 's1',
      csvData: 'a,b',
      filename: 'f.xlsx',
      sheetName: 'S',
    });
    expect(result).toEqual({
      kind: 'error',
      message:
        'Internal error: HTMLToPDFError("Could not auto detect a chrome executable")',
    });
    expect(unexpectedError()).toBeUndefined();
  });
});

describe('mapPrintResponse', () => {
  it('carries the typed data-fetch failure’s raw query errors', () => {
    expect(
      mapPrintResponse({
        __typename: 'PrintReportError',
        error: {
          __typename: 'FailedToFetchReportData',
          description: 'Failed to fetch report data',
          errors: [{ message: 'no dataId' }],
        },
      })
    ).toEqual({ kind: 'dataError', errors: [{ message: 'no dataId' }] });
  });

  it('reports an unrecognised response rather than swallowing it', () => {
    expect(
      mapPrintResponse({
        __typename: 'Something else',
      } as unknown as Parameters<typeof mapPrintResponse>[0])
    ).toEqual({ kind: 'error', message: 'Unrecognised generation response' });
  });
});

// Generation is the longest request the app makes, so a caller that supersedes
// one (the dashboard regenerating on an argument change) or walks away from one
// must be able to drop it. A dropped generation is not a fault: it reports
// `aborted`, so the caller shows nothing rather than an error the user never
// caused. NB the server finishes the work regardless
// (msupply-foundation/open-msupply#12710) — this releases the CLIENT only.
describe('cancelling a generation', () => {
  it('reports aborted, with no global error and nothing to show', async () => {
    const controller = new AbortController();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((_url: string, init: RequestInit) => {
        return new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError'))
          );
        });
      })
    );

    const pending = generateReport({
      reportId: 'r1',
      format: 'HTML',
      signal: controller.signal,
    });
    controller.abort();

    expect(await pending).toEqual({ kind: 'aborted' });
    expect(unexpectedError()).toBeUndefined();
  });

  it('leaves an un-aborted generation completely unaffected', async () => {
    mockFetch({
      data: {
        generateReport: { __typename: 'PrintReportNode', fileId: 'file-1' },
      },
    });

    const result = await generateReport({
      reportId: 'r1',
      format: 'HTML',
      signal: new AbortController().signal,
    });

    expect(result).toEqual({ kind: 'fileId', fileId: 'file-1' });
  });
});

// A report's data is fetched as the user, so a report whose data needs a
// permission the user lacks is refused (Tender Lines with Supplier Quote
// without "view suppliers' quotes"). The refusal is a permission message: the
// global permission-denied modal naming the permission (ui-standards/validation
// § permission gating), never the selector's "Failed to generate report".
describe('OMS-REG-PRCM-SRC-10.8 a report refused for a permission its data needs', () => {
  // The server's answer, as server/graphql/tests/tender_report_permissions.rs
  // asserts it.
  const refused = {
    data: {
      generateReport: {
        __typename: 'PrintReportError',
        error: {
          __typename: 'NoPermissionForReportData',
          description:
            "You don't have permission to see the data this report needs",
          errors: [
            {
              message: 'Forbidden',
              locations: [{ line: 3, column: 5 }],
              path: ['tenderQuotes'],
              extensions: {
                details:
                  'Missing permission: TenderQuoteQuery, Required permissions: HasPermission(TenderQuoteQuery), Store: Some("store_a")',
              },
            },
          ],
        },
      },
    },
  };

  it('shows the permission-denied modal naming the missing permission', async () => {
    mockFetch(refused);
    await generateReport({ reportId: 'r1', dataId: 't1', format: 'PDF' });
    expect(forbiddenError()).toEqual(['TenderQuoteQuery']);
    expect(unexpectedError()).toBeUndefined();
  });

  it('leaves the caller nothing to show inline, so no "failed to generate"', async () => {
    mockFetch(refused);
    const result = await generateReport({
      reportId: 'r1',
      dataId: 't1',
      format: 'PDF',
    });
    // `failed` is the outcome every caller keeps silent on, the global modal
    // having shown it; `dataError` and `error` are what they print inline.
    expect(result).toEqual({ kind: 'failed' });
  });
});
