import { describe, expect, it } from 'vitest';
import { localisedDateTime } from '@/intl/formatDateTime';
import commonEn from '@/intl/locales/en/common.json';
import {
  ActivityLog,
  type ActivityLogFragment,
} from '@/domain/activityLog/activityLog.generated';
import { describeChange, valueText } from '@/domain/activityLog/changeDetails';
import { filterLogRows } from '@/domain/activityLog/logFilters';
import { TENDER_STATUSES } from '../frame/tenderStatus';

// The Log tab (spec/procurement ui-surface S3) is the shared activity-log list
// against the tender. It lists what the server writes: each entry's event by
// name (`log.<event>` in the catalogue, else the bare enum), its user, its date
// and time, and a high-risk mark. These check that the tender's events are
// named, that the list asks the server for what each row shows, and that the
// high-risk mark and filters follow the entry.

type LogType = ActivityLogFragment['type'];

const catalogue: Record<string, string> = commonEn;

/** The catalogue key the Log tab names an event with. */
const eventKey = (type: LogType): string =>
  `log.${type.toLowerCase().replace(/_/g, '-')}`;

const entry = (
  type: LogType,
  isHighRisk = false
): Pick<ActivityLogFragment, 'type' | 'isHighRisk'> & { id: string } => ({
  id: type,
  type,
  isHighRisk,
});

/** The fields the Log tab's query selects, in order, whitespace-free. */
const selected = ActivityLog.query.replace(/\s+/g, ' ');

describe('OMS-REG-PRCM-06.1 creating a tender adds a "tender created" entry to its log', () => {
  it('names the entry Created the tender, as the tenders prototype words it', () => {
    expect(catalogue[eventKey('TENDER_CREATED')]).toBe('Created the tender');
  });

  it("reads the tender's own entries: the list is filtered by the tender's id", () => {
    expect(selected).toContain('filter: {recordId: {equalTo: $recordId}}');
  });
});

describe('OMS-REG-PRCM-06.2 reaching each status after Planning adds an entry for that status', () => {
  // The event the server writes as the tender reaches each status.
  const STATUS_EVENT: Record<
    Exclude<(typeof TENDER_STATUSES)[number], 'PLANNING'>,
    LogType
  > = {
    CONFIRMED: 'TENDER_CONFIRMED',
    ADVERTISED: 'TENDER_ADVERTISED',
    RESPONSES_RECEIVED: 'TENDER_RESPONSES_RECEIVED',
    EVALUATION: 'TENDER_EVALUATION',
    NEGOTIATION_AND_AWARD: 'TENDER_NEGOTIATION_AND_AWARD',
    FINALISED: 'TENDER_FINALISED',
  };

  it.each(Object.entries(STATUS_EVENT))(
    'names the entry for %s',
    (_status, type) => {
      expect(catalogue[eventKey(type)]).toBeTruthy();
    }
  );

  it('has one status event for each status after Planning', () => {
    expect(Object.keys(STATUS_EVENT)).toEqual(TENDER_STATUSES.slice(1));
  });
});

describe('OMS-REG-PRCM-06.3 an entry records the user who did the action', () => {
  it("asks the server for each entry's user", () => {
    expect(selected).toMatch(/user \{ username \}/);
  });
});

describe('OMS-REG-PRCM-06.4 an entry records the date and time of the action', () => {
  it("asks the server for each entry's date and time", () => {
    expect(selected).toMatch(
      /fragment ActivityLog on ActivityLogNode \{ id datetime/
    );
  });
});

describe('OMS-REG-PRCM-06.12 a quote-change entry is high risk', () => {
  it('asks the server whether each entry is high risk', () => {
    expect(selected).toContain('isHighRisk');
  });

  it('keeps a quote change, and drops other entries, under High risk only', () => {
    const rows = [
      entry('TENDER_CREATED'),
      entry('TENDER_QUOTE_CHANGED', true),
      entry('TENDER_CONFIRMED'),
    ];
    expect(
      filterLogRows(rows, { highRisk: true }).map(row => row.type)
    ).toEqual(['TENDER_QUOTE_CHANGED']);
  });

  it('names the entry', () => {
    expect(catalogue[eventKey('TENDER_QUOTE_CHANGED')]).toBeTruthy();
  });
});

describe('OMS-REG-PRCM-07.20 uploading a document or a version adds a "document version uploaded" log entry', () => {
  it('names the entry, and finds it by event', () => {
    expect(catalogue[eventKey('TENDER_DOCUMENT_VERSION_UPLOADED')]).toBe(
      'Uploaded a document'
    );
    const rows = [
      entry('TENDER_CREATED'),
      entry('TENDER_DOCUMENT_VERSION_UPLOADED'),
    ];
    expect(
      filterLogRows(rows, {
        events: ['TENDER_DOCUMENT_VERSION_UPLOADED'],
      }).map(row => row.type)
    ).toEqual(['TENDER_DOCUMENT_VERSION_UPLOADED']);
  });
});

describe('OMS-REG-PRCM-07.14 removing a version adds a "document version removed" log entry', () => {
  it('names the entry, and finds it by event', () => {
    expect(catalogue[eventKey('TENDER_DOCUMENT_VERSION_REMOVED')]).toBe(
      'Tender document version removed'
    );
    const rows = [
      entry('TENDER_DOCUMENT_VERSION_UPLOADED'),
      entry('TENDER_DOCUMENT_VERSION_REMOVED'),
    ];
    expect(
      filterLogRows(rows, {
        events: ['TENDER_DOCUMENT_VERSION_REMOVED'],
      }).map(row => row.type)
    ).toEqual(['TENDER_DOCUMENT_VERSION_REMOVED']);
  });
});

describe('OMS-REG-PRCM-HSH-03.13 a completed upload is logged', () => {
  it('names the entry Uploaded to Health Supply Hub', () => {
    expect(catalogue[eventKey('TENDER_UPLOADED_TO_HSH')]).toBe(
      'Uploaded to Health Supply Hub'
    );
  });

  it('reads the number of lines and documents sent: no one is invited', () => {
    // As the server writes it (server/service/src/hsh/upload.rs).
    const lines = describeChange(
      null,
      '{"lines":3,"documents-for-suppliers":1}'
    );
    expect(lines).toEqual([
      { key: 'lines', kind: 'value', value: 3 },
      { key: 'documents-for-suppliers', kind: 'value', value: 1 },
    ]);
  });
});

describe('OMS-REG-PRCM-HSH-04.2 a check that finds the tender published moves it to Advertised, dated when HSH published it', () => {
  it('names the entry Published on Health Supply Hub', () => {
    expect(catalogue[eventKey('TENDER_PUBLISHED_ON_HSH')]).toBe(
      'Published on Health Supply Hub'
    );
  });

  it('reads the status it moved to and when HSH published it', () => {
    const lines = describeChange(
      '{"status":"CONFIRMED"}',
      '{"status":"ADVERTISED","published-on-hsh":"2026-11-20T09:30:00Z"}'
    );
    expect(lines).toEqual([
      {
        key: 'status',
        kind: 'changed',
        before: 'CONFIRMED',
        after: 'ADVERTISED',
      },
      {
        key: 'published-on-hsh',
        kind: 'value',
        value: '2026-11-20T09:30:00Z',
      },
    ]);
    // The published date reads as a date and time, not as the raw value.
    expect(
      valueText(
        'published-on-hsh',
        '2026-11-20T09:30:00Z',
        'TENDER_PUBLISHED_ON_HSH'
      )
    ).not.toBe('2026-11-20T09:30:00Z');
  });
});

describe('OMS-REG-PRCM-HSH-07.2 a closing date saved from HSH is logged with the old date and the new one', () => {
  it('names the entry Closing date changed on Health Supply Hub', () => {
    expect(catalogue[eventKey('TENDER_CLOSING_DATE_CHANGED_ON_HSH')]).toBe(
      'Closing date changed on Health Supply Hub'
    );
  });

  it('reads the deadline before and after, each as a date and time', () => {
    // As the server writes it (server/service/src/hsh/check.rs).
    const lines = describeChange(
      '{"response-deadline":"2026-12-10T05:00:00"}',
      '{"response-deadline":"2026-12-17T05:00:00"}'
    );
    expect(lines).toEqual([
      {
        key: 'response-deadline',
        kind: 'changed',
        before: '2026-12-10T05:00:00',
        after: '2026-12-17T05:00:00',
      },
    ]);
    // The server writes the deadline without a zone; it is UTC. Tests run west
    // of UTC (vitest.config.ts), so reading it as local time would differ.
    expect(
      valueText(
        'response-deadline',
        '2026-12-17T05:00:00',
        'TENDER_CLOSING_DATE_CHANGED_ON_HSH'
      )
    ).toBe(localisedDateTime('2026-12-17T05:00:00Z'));
  });
});

describe('every tender event the server writes is named on the Log tab', () => {
  // Every TENDER_* event in the schema's ActivityLogNodeType.
  const TENDER_EVENTS: LogType[] = [
    'TENDER_CREATED',
    'TENDER_DELETED',
    'TENDER_CONFIRMED',
    'TENDER_RETURNED_TO_PLANNING',
    'TENDER_ADVERTISED',
    'TENDER_RESPONSES_RECEIVED',
    'TENDER_EVALUATION',
    'TENDER_NEGOTIATION_AND_AWARD',
    'TENDER_FINALISED',
    'TENDER_QUOTE_CHANGED',
    'TENDER_DOCUMENT_VERSION_UPLOADED',
    'TENDER_DOCUMENT_VERSION_REMOVED',
    'TENDER_DETAILS_CHANGED',
    'TENDER_LINE_ADDED',
    'TENDER_LINES_IMPORTED',
    'TENDER_LINE_CHANGED',
    'TENDER_LINE_DELETED',
    'TENDER_LINES_MOVED',
    'TENDER_ADVERTISING_ROUTE_CHANGED',
    'TENDER_SUPPLIER_ADDED',
    'TENDER_SUPPLIER_REMOVED',
    'TENDER_SUPPLIER_UPDATED',
    'TENDER_QUOTES_LOADED',
    'TENDER_QUOTES_REPLACED',
    'TENDER_QUOTE_DELETED',
    'TENDER_EXCHANGE_RATES_CONFIRMED',
    'TENDER_QUOTE_EVALUATED',
    'TENDER_LINE_EVALUATION_CHANGED',
    'TENDER_UPLOADED_TO_HSH',
    'TENDER_PUBLISHED_ON_HSH',
    'TENDER_QUOTES_DOWNLOADED_FROM_HSH',
    'TENDER_CLOSING_DATE_CHANGED_ON_HSH',
  ];

  it.each(TENDER_EVENTS)('names %s', type => {
    expect(catalogue[eventKey(type)]).toBeTruthy();
  });
});

describe('every detail key the server writes into a tender entry is labelled on the Log tab', () => {
  // The Log tab labels each `from`/`to` key through `label.<key>`, and prints
  // the bare key when there is none. Each list is the kebab-case keys of one
  // server log struct (`server/service/src/tender*/`), so a key added there
  // without a label goes red here.
  const DETAIL_KEYS: Record<string, string[]> = {
    TenderDetailsLog: [
      'sourcing-type',
      'reference',
      'description',
      'method',
      'incoterm',
      'workflow',
      'custom-fields',
      'advertisement-date',
      'response-deadline',
      'term',
      'contract-period-years',
      'contract-period-months',
      'contract-period-days',
      'contract-end-date',
      'notes',
    ],
    TenderSupplierLog: [
      'supplier',
      'date-sent',
      'date-responded',
      'supplier-reference',
      'valid-until',
      'supplier-comment',
      'notes',
    ],
    AdvertisingRouteLog: ['advertising-route'],
    LineIdentity: ['line-number', 'item-code', 'item-name'],
    QuoteLog: [
      'supplier',
      'change-reason',
      'supplier-reference',
      'offered-number-of-packs',
      'offered-pack-size',
      'price-per-pack',
      'currency',
      'shelf-life',
      'manufacturer',
      'delivery-time',
      'delivery-method',
      'supplier-comment',
      'evaluation-outcome',
      'preferred',
      'rank',
      'price-adjustment-percent',
      'evaluator-comment',
    ],
    DeletedQuoteLog: ['document-count'],
    QuoteDeletedLog: ['reason'],
    QuotesLoadedLog: ['supplier', 'file-name', 'quote-count'],
    QuotesReplacedLog: ['supplier', 'file-name', 'quote-count', 'reason'],
    ReplacedQuotesLog: ['quotes'],
    LineEvaluationLog: ['evaluation-note', 'is-ranked-by-hand'],
    StatusLog: ['status'],
    FinaliseLog: ['status', 'finalise-reason', 'finalise-comment'],
    HshUploadSent: ['lines', 'documents-for-suppliers'],
    PublishedLog: ['status', 'published-on-hsh'],
    ClosingDateLog: ['response-deadline'],
    DownloadedLog: [
      'supplier-count',
      'quote-count',
      'document-count',
      'not-loaded',
    ],
    SupplierAddedLog: ['supplier', 'added-by'],
    HshNotLoaded: [
      'reason',
      'hsh-name',
      'hsh-code',
      'supplier',
      'suppliers',
      'currency',
      'quote-count',
    ],
  };

  const cases = Object.entries(DETAIL_KEYS).flatMap(([log, keys]) =>
    keys.map(key => [log, key] as const)
  );

  it.each(cases)('%s labels %s', (_log, key) => {
    expect(catalogue[`label.${key}`]).toBeTruthy();
  });
});

describe("OMS-REG-PRCM-HSH-06.15 a download is logged with what it loaded and what it couldn't", () => {
  it('names the entry Quotes downloaded from Health Supply Hub', () => {
    expect(catalogue[eventKey('TENDER_QUOTES_DOWNLOADED_FROM_HSH')]).toBe(
      'Quotes downloaded from Health Supply Hub'
    );
  });

  it('reads each thing not loaded with its reason in words', () => {
    // As the server writes it (server/service/src/hsh/download.rs).
    const text = valueText(
      'not-loaded',
      [
        {
          reason: 'currency-missing',
          currency: 'AUD',
          supplier: 'Island Medical Distributors',
          'quote-count': 4,
        },
      ],
      'TENDER_QUOTES_DOWNLOADED_FROM_HSH'
    );
    // The reason reads as its words, not the server's code
    const key = 'log.hsh-not-loaded-currency-missing';
    expect(catalogue[key]).toBe('Currency not in mSupply');
    expect(text.includes(catalogue[key]!) || text.includes(key)).toBe(true);
    expect(text).not.toContain('reason: currency-missing');
    expect(text).toContain('AUD');
  });

  // OMS-REG-PRCM-HSH-06.20, .21, .22: the reasons a download adds read as
  // words too
  it.each([
    ['attachment-not-loaded', 'log.hsh-not-loaded-attachment-not-loaded'],
    ['figures-not-usable', 'log.hsh-not-loaded-figures-not-usable'],
    ['tender-line-not-found', 'log.hsh-not-loaded-tender-line-not-found'],
  ])('reads the %s reason as its words', (reason, key) => {
    const text = valueText(
      'not-loaded',
      [{ reason, supplier: 'Pacific Pharma Supplies', 'file-name': 'a.pdf' }],
      'TENDER_QUOTES_DOWNLOADED_FROM_HSH'
    );
    expect(catalogue[key]).toBeTruthy();
    expect(text.includes(catalogue[key]!) || text.includes(key)).toBe(true);
    expect(text).not.toContain(`reason: ${reason}`);
  });
});
