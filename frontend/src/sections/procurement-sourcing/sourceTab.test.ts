import { afterEach, describe, expect, it } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import type { ActivityLogFragment } from '@/domain/activityLog/activityLog.generated';
import {
  addSuppliersAction,
  canChangeSuppliers,
  columnValue,
  COUNT_COLUMNS,
  deadlinePassed,
  DEFAULT_SORT,
  insertVariables,
  keptSelection,
  lineCountFrom,
  nextEvaluateAction,
  openedSupplier,
  quoteTemplateAction,
  removeBlocked,
  removeQuestion,
  removeRefusalMessage,
  removeRefusals,
  routeInput,
  routeLine,
  routeRow,
  routeWindowNotes,
  sentLine,
  showsCounts,
  showsEmptyState,
  showsNextEvaluate,
  showsRouteChoice,
  shownSuppliers,
  visibleColumns,
  type InvitedSupplier,
  type TenderStatus,
} from './invitedSuppliers';
import {
  confirmedNotice,
  confirmTenderAction,
  showsReturnToPlanning,
} from './statusMoves';
import { visibleNotice } from '../procurement/frame/TenderPageContext';
import { confirmedNotice as confirmedByLine } from '../procurement/frame/tenderDetails';
import { CheckIcon } from '@/ui/icons';

const catalogue: Record<string, string> = commonEn;

const STATUSES: TenderStatus[] = [
  'PLANNING',
  'CONFIRMED',
  'ADVERTISED',
  'RESPONSES_RECEIVED',
  'EVALUATION',
  'NEGOTIATION_AND_AWARD',
  'FINALISED',
];
const BEFORE_RESPONSES: TenderStatus[] = [
  'PLANNING',
  'CONFIRMED',
  'ADVERTISED',
];
const FROM_RESPONSES: TenderStatus[] = [
  'RESPONSES_RECEIVED',
  'EVALUATION',
  'NEGOTIATION_AND_AWARD',
  'FINALISED',
];
const BEFORE_FINALISED = STATUSES.filter(s => s !== 'FINALISED');

const supplier = (
  id: string,
  name: string,
  code: string,
  extra: Partial<InvitedSupplier> = {}
): InvitedSupplier => ({
  id,
  addedBy: 'USER',
  dateSent: null,
  dateResponded: null,
  supplierReference: null,
  validUntilDate: null,
  supplierComment: null,
  notes: null,
  quotesFileName: null,
  quotesLoadedDatetime: null,
  canBeRemoved: true,
  supplier: {
    id: `name-${id}`,
    code,
    name,
    email: null,
    phone: null,
    hshId: null,
    hshCode: null,
    hshName: null,
    currency: null,
  },
  counts: {
    linesBid: 0,
    quotes: 0,
    preferred: 0,
    acceptable: 0,
    disqualified: 0,
  },
  ...extra,
});

const ACME = supplier('a', 'Acme Pharma', 'ACM01');
const BETA = supplier('b', 'beta Medical', 'BET02');
const ZED = supplier('z', 'Zed Supplies', 'ZED03');

describe('OMS-REG-PRCM-SRC-01.1 a tender on a server not connected to HSH reads as Other', () => {
  it('shows "Sending it yourself" with no Change: there is nothing else to choose', () => {
    expect(
      routeLine('PLANNING', 'OTHER', false, false, {
        mutate: true,
        confirm: true,
      })
    ).toEqual({ route: 'OTHER', change: 'none' });
  });
});

describe('OMS-REG-PRCM-SRC-01.11 with no route chosen, the Source tab asks how the tender is sent', () => {
  it('asks while planning with no route, and not once one is chosen', () => {
    expect(showsRouteChoice('PLANNING', null)).toBe(true);
    expect(showsRouteChoice('PLANNING', 'HSH')).toBe(false);
    expect(showsRouteChoice('PLANNING', 'OTHER')).toBe(false);
    expect(catalogue['tender.sourcing.route-question']).toBe(
      'How will you send this tender to suppliers?'
    );
  });

  it('offers no Add suppliers and no route line until a route is chosen', () => {
    expect(
      addSuppliersAction('PLANNING', 'COMPETITIVE', 0, true, null).shown
    ).toBe(false);
    expect(
      routeLine('PLANNING', null, false, true, { mutate: true, confirm: true })
    ).toBeUndefined();
  });

  it('asks for the route a card chooses', () => {
    expect(routeInput('t1', 'HSH')).toEqual({
      tenderId: 't1',
      advertisingRoute: 'HSH',
    });
    expect(routeInput('t1', 'OTHER')).toEqual({
      tenderId: 't1',
      advertisingRoute: 'OTHER',
    });
  });
});

describe('OMS-REG-PRCM-SRC-01.12 once chosen, the route is a line with Change until the tender is sent', () => {
  const approver = { mutate: true, confirm: true };

  it('reads "Sending through Health Supply Hub" or "Sending it yourself", with Change', () => {
    expect(routeLine('PLANNING', 'HSH', false, true, approver)).toEqual({
      route: 'HSH',
      change: 'change',
    });
    expect(routeLine('CONFIRMED', 'OTHER', false, true, approver)).toEqual({
      route: 'OTHER',
      change: 'change',
    });
    expect(catalogue['tender.sourcing.route-line-hsh']).toBe(
      'Sending through Health Supply Hub'
    );
    // "yourself" goes in as its own string, so the line can bold it.
    expect(catalogue['tender.sourcing.route-line-yourself']).toBe(
      'Sending it {{yourself}}'
    );
    expect(catalogue['tender.sourcing.route-line-yourself-word']).toBe(
      'yourself'
    );
  });

  it('is gone once the tender is sent: Advertised, or uploaded to HSH', () => {
    for (const status of STATUSES.slice(2))
      expect(routeLine(status, 'OTHER', false, true, approver)).toBeUndefined();
    expect(routeLine('CONFIRMED', 'HSH', true, true, approver)).toBeUndefined();
  });

  it('has no Change without the create and edit ability', () => {
    expect(
      routeLine('PLANNING', 'OTHER', false, true, {
        mutate: false,
        confirm: true,
      })
    ).toEqual({ route: 'OTHER', change: 'none' });
  });
});

describe('OMS-REG-PRCM-SRC-01.13 only a procurement approver can take a tender off HSH', () => {
  const officer = { mutate: true, confirm: false };

  it('an officer reads "Only a procurement approver can change this" on HSH', () => {
    expect(routeLine('PLANNING', 'HSH', false, true, officer)).toEqual({
      route: 'HSH',
      change: 'approver-only',
    });
    expect(catalogue['tender.sourcing.route-approver-only']).toBe(
      'Only a procurement approver can change this'
    );
  });

  it('an officer can still change a tender sent yourself, and is warned moving it onto HSH', () => {
    expect(routeLine('PLANNING', 'OTHER', false, true, officer)).toEqual({
      route: 'OTHER',
      change: 'change',
    });
    expect(
      routeWindowNotes({
        current: 'OTHER',
        chosen: 'HSH',
        isApprover: false,
        invitedCount: 0,
      }).approverOnly
    ).toBe(true);
    expect(
      routeWindowNotes({
        current: 'OTHER',
        chosen: 'HSH',
        isApprover: true,
        invitedCount: 0,
      }).approverOnly
    ).toBe(false);
  });
});

describe('OMS-REG-PRCM-SRC-01.14 choosing HSH removes the suppliers invited by hand, after a warning', () => {
  it('says how many are removed when moving onto HSH, and nothing otherwise', () => {
    expect(
      routeWindowNotes({
        current: 'OTHER',
        chosen: 'HSH',
        isApprover: true,
        invitedCount: 3,
      }).removed
    ).toBe(3);
    expect(
      routeWindowNotes({
        current: 'OTHER',
        chosen: 'OTHER',
        isApprover: true,
        invitedCount: 3,
      }).removed
    ).toBe(0);
    expect(
      routeWindowNotes({
        current: 'HSH',
        chosen: 'HSH',
        isApprover: true,
        invitedCount: 3,
      }).removed
    ).toBe(0);
    expect(catalogue['tender.sourcing.route-removed-note_other']).toBe(
      'The {{count}} suppliers added here are removed: on Health Supply Hub you invite suppliers there.'
    );
  });
});

describe('OMS-REG-PRCM-SRC-01.10 the route cannot be changed once the tender is sent', () => {
  it('shows the confirmed line at Confirmed and the sent dates from Advertised', () => {
    expect(routeRow('CONFIRMED', 'OTHER').kind).toBe('confirmed');
    for (const status of [
      'ADVERTISED',
      'RESPONSES_RECEIVED',
      'EVALUATION',
    ] as const)
      expect(routeRow(status, 'OTHER').kind).toBe('sent');
    expect(routeRow('FINALISED', 'OTHER').kind).toBe('none');
  });

  it('reads "Quotes closed" once the response deadline has passed', () => {
    const now = new Date('2026-11-11T10:00:00Z');
    expect(deadlinePassed('2026-11-10T10:00:00Z', now)).toBe(true);
    expect(deadlinePassed('2026-11-12T10:00:00Z', now)).toBe(false);
    expect(deadlinePassed(null, now)).toBe(false);
    expect(sentLine('d', 'dt', true)).toBe(
      'tender.sourcing.sent-quotes-closed'
    );
    expect(sentLine('d', 'dt', false)).toBe('tender.sourcing.sent-quotes-due');
  });
});

describe('OMS-REG-PRCM-SRC-01.6 the route can be changed again after a return to Planning', () => {
  it('a tender back in Planning has Change again', () => {
    expect(
      routeLine('PLANNING', 'OTHER', false, true, {
        mutate: true,
        confirm: true,
      })?.change
    ).toBe('change');
  });
});

describe('OMS-REG-PRCM-SRC-02.19 with no supplier invited the tab shows its empty state', () => {
  it('shows the empty state once the list is read and holds no supplier', () => {
    expect(showsEmptyState(true, 0)).toBe(true);
    expect(showsEmptyState(true, 1)).toBe(false);
    expect(showsEmptyState(false, 0)).toBe(false);
  });

  it('offers Add suppliers on the empty list while planning', () => {
    expect(
      addSuppliersAction('PLANNING', 'COMPETITIVE', 0, true, 'OTHER')
    ).toEqual({
      shown: true,
      label: 'tender.sourcing.add-suppliers',
      disabledReason: undefined,
    });
  });
});

describe('OMS-REG-PRCM-SRC-02.20 searching the invited suppliers by name or code narrows the list', () => {
  const rows = [ZED, ACME, BETA];

  it('matches part of a name, in any case', () => {
    expect(shownSuppliers(rows, 'PHARMA', DEFAULT_SORT)).toEqual([ACME]);
  });

  it('matches part of a code', () => {
    expect(shownSuppliers(rows, 'et0', DEFAULT_SORT)).toEqual([BETA]);
  });

  it('shows every supplier, by name A to Z, with nothing searched', () => {
    expect(shownSuppliers(rows, '  ', DEFAULT_SORT)).toEqual([ACME, BETA, ZED]);
  });

  it('sorts by any column, ties in name order', () => {
    const sent = [
      supplier('1', 'B', 'B', { dateSent: '2026-01-02' }),
      supplier('2', 'A', 'A', { dateSent: '2026-01-02' }),
      supplier('3', 'C', 'C', { dateSent: '2026-01-01' }),
    ];
    expect(
      shownSuppliers(sent, '', { key: 'dateSent', desc: false }).map(r => r.id)
    ).toEqual(['3', '2', '1']);
    expect(
      shownSuppliers(sent, '', { key: 'dateSent', desc: true }).map(r => r.id)
    ).toEqual(['2', '1', '3']);
  });
});

const counted = supplier('c', 'Counted', 'CNT', {
  counts: {
    linesBid: 3,
    quotes: 5,
    preferred: 1,
    acceptable: 2,
    disqualified: 1,
  },
});

describe('OMS-REG-PRCM-SRC-02.22 Lines bid shows the lines the supplier quoted for', () => {
  it('reads the count the server worked out', () => {
    expect(columnValue(counted, 'linesBid')).toBe(3);
  });
});

describe("OMS-REG-PRCM-SRC-02.23 Quotes shows the supplier's quotes", () => {
  it('reads the quote count', () => {
    expect(columnValue(counted, 'quoteCount')).toBe(5);
  });
});

describe("OMS-REG-PRCM-SRC-02.24 Preferred shows the lines whose preferred quote is the supplier's", () => {
  it('reads the preferred count', () => {
    expect(columnValue(counted, 'preferredCount')).toBe(1);
  });
});

describe("OMS-REG-PRCM-SRC-02.25 Acceptable shows the supplier's acceptable quotes", () => {
  it('reads the acceptable count, preferred ones included', () => {
    expect(columnValue(counted, 'acceptableCount')).toBe(2);
  });
});

describe("OMS-REG-PRCM-SRC-02.26 Disqualified shows the supplier's disqualified quotes", () => {
  it('reads the disqualified count', () => {
    expect(columnValue(counted, 'disqualifiedCount')).toBe(1);
  });

  it('sorts the counts as numbers', () => {
    const more = supplier('m', 'More', 'MOR', {
      counts: { ...counted.counts, disqualified: 10 },
    });
    expect(
      shownSuppliers([more, counted], '', {
        key: 'disqualifiedCount',
        desc: false,
      }).map(r => r.id)
    ).toEqual(['c', 'm']);
  });
});

describe('OMS-REG-PRCM-SRC-02.27 the count columns are not shown before Responses Received', () => {
  it('leaves them out in Planning, Confirmed and Advertised', () => {
    for (const status of BEFORE_RESPONSES) {
      expect(showsCounts(status)).toBe(false);
      for (const column of COUNT_COLUMNS)
        expect(visibleColumns(status)).not.toContain(column);
    }
  });

  it('shows them from Responses Received on', () => {
    for (const status of FROM_RESPONSES)
      expect(visibleColumns(status)).toEqual(
        expect.arrayContaining([...COUNT_COLUMNS])
      );
  });
});

describe("OMS-REG-PRCM-SRC-02.35 the counts show without the view suppliers' quotes ability", () => {
  it('depend on the status alone, never on an ability', () => {
    // visibleColumns takes the status alone: a user who sees the tender
    // sees the counts.
    expect(visibleColumns.length).toBe(1);
    expect(visibleColumns('EVALUATION')).toEqual(
      expect.arrayContaining([...COUNT_COLUMNS])
    );
    expect(visibleColumns('PLANNING')).not.toEqual(
      expect.arrayContaining([...COUNT_COLUMNS])
    );
  });
});

describe('OMS-REG-PRCM-SRC-02.14 Remove is disabled, with its reason, while a selected supplier cannot be removed', () => {
  const quoted = supplier('q', 'Quoted', 'QUO', { canBeRemoved: false });
  const hsh = supplier('h', 'From HSH', 'HSH', {
    addedBy: 'HSH',
    canBeRemoved: false,
  });

  it('is blocked when any selected supplier has quotes or came from HSH', () => {
    expect(removeBlocked([ACME, quoted], ['a', 'q'])).toBe(true);
    expect(removeBlocked([ACME, hsh], ['h'])).toBe(true);
  });

  it('is open while every selected supplier can be removed', () => {
    expect(removeBlocked([ACME, BETA, quoted], ['a', 'b'])).toBe(false);
  });
});

describe('OMS-REG-PRCM-SRC-02.11 removing a supplier a user added, with no quotes, succeeds', () => {
  it('lets Remove run for it and asks first', () => {
    expect(removeBlocked([ACME], ['a'])).toBe(false);
    expect(removeQuestion(1)).toBe('tender.sourcing.remove-confirm');
  });

  it('drops the removed supplier from the selection when the list is read again', () => {
    expect(keptSelection([BETA], ['a', 'b'])).toEqual(['b']);
  });
});

describe('OMS-REG-PRCM-SRC-02.12 removing a supplier with quotes is rejected', () => {
  it('keeps Remove disabled for it', () => {
    const quoted = supplier('q', 'Quoted', 'QUO', { canBeRemoved: false });
    expect(removeBlocked([quoted], ['q'])).toBe(true);
  });

  it('names a supplier the server refused, with its reason', () => {
    expect(
      removeRefusals(
        [
          { id: 'a', response: { __typename: 'DeleteResponse', id: 'a' } },
          {
            id: 'b',
            response: {
              __typename: 'DeleteTenderSupplierError',
              error: {
                __typename: 'TenderSupplierHasQuotes',
                description: 'has quotes',
              },
            },
          },
        ],
        [ACME, BETA]
      )
    ).toEqual({ names: ['beta Medical'], reason: 'has quotes' });
  });

  it('puts the names and the reason in one locale string', () => {
    expect(
      removeRefusalMessage({ names: ['A', 'B'], reason: 'has quotes' })
    ).toBe('tender.sourcing.remove-refused');
    expect(
      (commonEn as Record<string, string>)['tender.sourcing.remove-refused']
    ).toContain('{{names}}');
  });
});

describe('OMS-REG-PRCM-SRC-02.30 a supplier can be removed once its quotes are deleted', () => {
  it('opens Remove as soon as the server says it can be removed', () => {
    const before = supplier('q', 'Quoted', 'QUO', { canBeRemoved: false });
    const after = { ...before, canBeRemoved: true };
    expect(removeBlocked([before], ['q'])).toBe(true);
    expect(removeBlocked([after], ['q'])).toBe(false);
  });
});

describe('OMS-REG-PRCM-SRC-02.15 removing a supplier removes its documents', () => {
  it('says so before removing', () => {
    expect(removeQuestion(3)).toBe('tender.sourcing.remove-confirm');
    const en = commonEn as Record<string, string>;
    expect(en['tender.sourcing.remove-confirm_one']).toContain(
      'documents are removed too'
    );
    expect(en['tender.sourcing.remove-confirm_other']).toContain(
      'documents are removed too'
    );
  });
});

describe('OMS-REG-PRCM-SRC-02.32 / .33 suppliers can be invited and removed at Negotiation & Award', () => {
  it('OMS-REG-PRCM-SRC-02.32 offers Add suppliers', () => {
    expect(
      addSuppliersAction(
        'NEGOTIATION_AND_AWARD',
        'COMPETITIVE',
        2,
        true,
        'OTHER'
      )
    ).toMatchObject({ shown: true, disabledReason: undefined });
  });

  it('OMS-REG-PRCM-SRC-02.33 offers selection and Remove', () => {
    expect(canChangeSuppliers('NEGOTIATION_AND_AWARD', true)).toBe(true);
  });

  it('inviting and removing are open at every status before Finalised', () => {
    for (const status of BEFORE_FINALISED)
      expect(canChangeSuppliers(status, true)).toBe(true);
  });
});

describe('OMS-REG-PRCM-SRC-02.18 inviting to a finalised tender is not offered', () => {
  it('has no Add suppliers and no selection once Finalised', () => {
    expect(
      addSuppliersAction('FINALISED', 'COMPETITIVE', 1, true, 'OTHER').shown
    ).toBe(false);
    expect(canChangeSuppliers('FINALISED', true)).toBe(false);
  });

  it('keeps the list read only without the create-and-edit ability', () => {
    expect(
      addSuppliersAction('PLANNING', 'COMPETITIVE', 0, false, 'OTHER').shown
    ).toBe(false);
    expect(canChangeSuppliers('PLANNING', false)).toBe(false);
  });

  it('keeps Quote template at Finalised', () => {
    expect(quoteTemplateAction(undefined, 1)).toEqual({
      shown: true,
      label: 'tender.sourcing.quote-template',
      disabledReason: undefined,
    });
  });
});

describe('toolbar actions per status: Quote template', () => {
  it('is disabled with "Add a supplier first." while no supplier is invited', () => {
    expect(quoteTemplateAction(undefined, 0).disabledReason).toBe(
      'tender.sourcing.quote-template-no-suppliers'
    );
  });

  it('is disabled with "Add items first." while the tender has no lines', () => {
    expect(quoteTemplateAction(0, 2).disabledReason).toBe(
      'tender.sourcing.quote-template-no-lines'
    );
  });
});

describe('OMS-REG-PRCM-SRC-06.12 the Quote template action is disabled while the tender has no tender lines', () => {
  it('reads the line count from the Source tab’s own read', () => {
    expect(
      lineCountFrom({ __typename: 'TenderLineConnector', totalCount: 0 })
    ).toBe(0);
    expect(lineCountFrom({ __typename: 'NodeError' })).toBeUndefined();
    expect(lineCountFrom(undefined)).toBeUndefined();
  });

  it('is disabled with "Add items first." at 0 lines', () => {
    const count = lineCountFrom({
      __typename: 'TenderLineConnector',
      totalCount: 0,
    });
    expect(quoteTemplateAction(count, 2).disabledReason).toBe(
      'tender.sourcing.quote-template-no-lines'
    );
    expect(
      (commonEn as Record<string, string>)[
        'tender.sourcing.quote-template-no-lines'
      ]
    ).toBe('Add items first.');
  });

  it('is enabled once the tender has a line and a supplier', () => {
    expect(quoteTemplateAction(1, 1).disabledReason).toBeUndefined();
  });
});

describe('moving on: Next: Evaluate', () => {
  const open = () => {};

  it('ends the tab from Responses Received', () => {
    for (const status of BEFORE_RESPONSES)
      expect(showsNextEvaluate(status)).toBe(false);
    for (const status of FROM_RESPONSES)
      expect(showsNextEvaluate(status)).toBe(true);
  });

  it('is the page footer’s main action from Responses Received, Finalised included', () => {
    for (const status of FROM_RESPONSES)
      expect(nextEvaluateAction(status, false, open)).toEqual({
        label: 'tender.sourcing.next-evaluate',
        testId: 'tender-source-next-evaluate',
        onPress: open,
      });
    expect(
      (commonEn as Record<string, string>)['tender.sourcing.next-evaluate']
    ).toBe('Next: Evaluate');
  });

  it('is not offered before Responses Received', () => {
    for (const status of BEFORE_RESPONSES)
      expect(nextEvaluateAction(status, false, open)).toBeUndefined();
    expect(nextEvaluateAction(undefined, false, open)).toBeUndefined();
  });

  it('gives way to the bulk-action bar while rows are selected', () => {
    expect(
      nextEvaluateAction('RESPONSES_RECEIVED', true, open)
    ).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-SRC-02.28 on a direct-contracting tender with its supplier, Add supplier is disabled with its reason', () => {
  it('reads Add supplier and is disabled once one is invited', () => {
    expect(
      addSuppliersAction('PLANNING', 'DIRECT_CONTRACTING', 1, true, 'OTHER')
    ).toEqual({
      shown: true,
      label: 'tender.sourcing.add-supplier',
      disabledReason: 'tender.sourcing.add-supplier-direct-reason',
    });
  });
});

describe('OMS-REG-PRCM-04.3 inviting a second supplier to a direct-contracting tender is refused', () => {
  it('disables Add supplier at every open status once one is invited', () => {
    for (const status of BEFORE_FINALISED)
      expect(
        addSuppliersAction(status, 'DIRECT_CONTRACTING', 1, true, 'OTHER')
          .disabledReason
      ).toBe('tender.sourcing.add-supplier-direct-reason');
  });
});

describe('OMS-REG-PRCM-04.4 after its only supplier is removed, a direct-contracting tender can invite another', () => {
  it('enables Add supplier again with no supplier invited', () => {
    expect(
      addSuppliersAction('PLANNING', 'DIRECT_CONTRACTING', 0, true, 'OTHER')
    ).toMatchObject({ shown: true, disabledReason: undefined });
  });
});

describe('OMS-REG-PRCM-SRC-02.1 inviting several suppliers in one action invites each', () => {
  it('sends every ticked supplier, each with its own new id', () => {
    let n = 0;
    const variables = insertVariables(
      's1',
      't1',
      ['name-a', 'name-b', 'name-c'],
      12,
      () => `id-${++n}`
    );
    expect(variables).toEqual({
      storeId: 's1',
      input: {
        tenderId: 't1',
        suppliers: [
          { id: 'id-1', nameId: 'name-a' },
          { id: 'id-2', nameId: 'name-b' },
          { id: 'id-3', nameId: 'name-c' },
        ],
      },
      timezoneOffset: 12,
    });
  });
});

describe("OMS-REG-PRCM-SRC-02.10 a supplier invited after Advertised gets the user's today as its date sent", () => {
  it("sends the browser's offset, so the server counts today in the user's time zone", () => {
    expect(insertVariables('s1', 't1', ['name-a'], -5).timezoneOffset).toBe(-5);
  });

  it('offers Add suppliers once the tender is Advertised', () => {
    expect(
      addSuppliersAction('ADVERTISED', 'COMPETITIVE', 2, true, 'OTHER')
    ).toMatchObject({ shown: true, disabledReason: undefined });
  });
});

describe("OMS-REG-PRCM-SRC-02.21 opening an invited supplier's row opens its supplier window", () => {
  it('opens the window for the row opened', () => {
    expect(openedSupplier([ACME, BETA, ZED], 'b')).toBe(BETA);
  });

  it('has no window open until a row is opened', () => {
    expect(openedSupplier([ACME, BETA], undefined)).toBeUndefined();
  });

  it('closes the window once the supplier is no longer invited', () => {
    expect(openedSupplier([ACME, ZED], 'b')).toBeUndefined();
  });
});

// The Log tab names an entry by its type, as the shared activity-log panel
// does (`log.<type in kebab case>`), from the English catalogue; the server
// writes the entry (wp7).
const logEvent = (type: ActivityLogFragment['type']): string | undefined =>
  (commonEn as Record<string, string>)[
    `log.${type.toLowerCase().replace(/_/g, '-')}`
  ];

describe('OMS-REG-PRCM-SRC-02.16 inviting a supplier adds a "supplier invited" log entry', () => {
  it('names the entry "Supplier invited" on the Log tab', () => {
    expect(logEvent('TENDER_SUPPLIER_ADDED')).toBe('Supplier invited');
  });
});

describe('OMS-REG-PRCM-SRC-02.17 removing a supplier adds an "invited supplier removed" log entry', () => {
  it('names the entry "Invited supplier removed" on the Log tab', () => {
    expect(logEvent('TENDER_SUPPLIER_REMOVED')).toBe(
      'Invited supplier removed'
    );
  });
});

// ── Confirming, returning to Planning and the sent line (wp20) ─────────────

const en = commonEn as Record<string, string>;
const BOTH = { mutate: true, confirm: true };

describe('OMS-REG-PRCM-SRC-04.14 Review and confirm is offered only while the tender is in Planning', () => {
  const open = () => {};

  it('is the page footer’s main action in Planning', () => {
    // "Review and confirm", with a tick, as the tenders prototype has it:
    // it opens the review; the window's own button confirms.
    expect(confirmTenderAction('PLANNING', BOTH, false, open)).toEqual({
      label: 'tender.sourcing.review-and-confirm',
      testId: 'tender-source-confirm',
      onPress: open,
      icon: CheckIcon,
    });
    expect(en['tender.sourcing.review-and-confirm']).toBe('Review and confirm');
  });

  it('is not offered at any other status', () => {
    for (const status of STATUSES.filter(s => s !== 'PLANNING'))
      expect(confirmTenderAction(status, BOTH, false, open)).toBeUndefined();
    expect(confirmTenderAction(undefined, BOTH, false, open)).toBeUndefined();
  });

  it('needs the create and edit or the confirm ability', () => {
    for (const abilities of [
      { mutate: true, confirm: false },
      { mutate: false, confirm: true },
    ])
      expect(
        confirmTenderAction('PLANNING', abilities, false, open)
      ).toBeDefined();
    expect(
      confirmTenderAction(
        'PLANNING',
        { mutate: false, confirm: false },
        false,
        open
      )
    ).toBeUndefined();
  });

  it('gives way to the bulk-action bar while suppliers are selected', () => {
    expect(confirmTenderAction('PLANNING', BOTH, true, open)).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-SRC-04.10 after confirming on the Other route, a message says Plan and Items are locked, then to send each supplier their quote template and mark the tender as sent', () => {
  it('shows the confirmed message while Confirmed', () => {
    expect(confirmedNotice('OTHER')).toEqual({
      text: 'tender.sourcing.confirmed-success',
      testId: 'tender-source-confirmed-success',
      atStatus: 'CONFIRMED',
    });
    expect(en['tender.sourcing.confirmed-success']).toBe(
      'Tender confirmed. Plan and Items are now locked. Next, send each supplier their quote template, then press Mark as sent.'
    );
  });

  it('clears it on the next status move', () => {
    expect(
      visibleNotice(confirmedNotice('OTHER'), 'ADVERTISED')
    ).toBeUndefined();
    expect(visibleNotice(confirmedNotice('OTHER'), 'PLANNING')).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-SRC-04.11 a confirmed tender’s Source tab offers Return to Planning', () => {
  it('shows it at the confirmed line’s end at Confirmed', () => {
    expect(routeRow('CONFIRMED', 'OTHER').kind).toBe('confirmed');
    expect(showsReturnToPlanning('CONFIRMED', true)).toBe(true);
    expect(en['tender.sourcing.return-to-planning']).toBe('Return to Planning');
  });

  it('needs the create and edit ability', () => {
    expect(showsReturnToPlanning('CONFIRMED', false)).toBe(false);
  });

  it('is not offered in Planning', () => {
    expect(showsReturnToPlanning('PLANNING', true)).toBe(false);
  });
});

describe('OMS-REG-PRCM-SRC-04.12 Return to Planning asks first, saying the tender must be confirmed again', () => {
  it('asks with its own title and message', () => {
    expect(en['tender.sourcing.return-to-planning-title']).toBe(
      'Return to Planning?'
    );
    expect(en['tender.sourcing.return-to-planning-message']).toContain(
      'The tender must be confirmed again before it is sent.'
    );
  });
});

describe('OMS-REG-PRCM-SRC-04.13 Return to Planning is not offered once the tender is Advertised', () => {
  it('is gone from Advertised on', () => {
    for (const status of STATUSES.filter(
      s => s !== 'PLANNING' && s !== 'CONFIRMED'
    ))
      expect(showsReturnToPlanning(status, true)).toBe(false);
  });
});

describe('OMS-REG-PRCM-SRC-05.5 from Advertised, the Source tab says the tender was sent, with the date sent and when quotes are due', () => {
  it('shows the sent chip and its dates from Advertised', () => {
    for (const status of [
      'ADVERTISED',
      'RESPONSES_RECEIVED',
      'EVALUATION',
      'NEGOTIATION_AND_AWARD',
    ] satisfies TenderStatus[])
      expect(routeRow(status, 'OTHER')).toEqual({ kind: 'sent' });
    expect(en['tender.sourcing.sent-to-suppliers']).toBe('Sent to suppliers');
  });

  it('reads “Sent _date_ · Quotes due _date and time_” before the deadline', () => {
    const now = new Date('2027-02-01T00:00:00Z');
    expect(deadlinePassed('2027-03-01T10:00:00Z', now)).toBe(false);
    expect(sentLine('1 Feb 2027', '1 Mar 2027 10:00', false)).toBe(
      'tender.sourcing.sent-quotes-due'
    );
    expect(en['tender.sourcing.sent-quotes-due']).toBe(
      'Sent {{date}} · Quotes due {{datetime}}'
    );
  });
});

describe('OMS-REG-PRCM-SRC-05.7 once the response deadline has passed, the Source tab says quotes closed, with the deadline', () => {
  it('reads “Quotes closed _date and time_” after the deadline', () => {
    const now = new Date('2027-03-02T00:00:00Z');
    expect(deadlinePassed('2027-03-01T10:00:00Z', now)).toBe(true);
    expect(deadlinePassed(null, now)).toBe(false);
    expect(sentLine('1 Feb 2027', '1 Mar 2027 10:00', true)).toBe(
      'tender.sourcing.sent-quotes-closed'
    );
    expect(en['tender.sourcing.sent-quotes-closed']).toBe(
      'Sent {{date}} · Quotes closed {{datetime}}'
    );
  });
});

describe('sourcing ui-surface § the top of the tab: at Confirmed, who confirmed it and what to do next', () => {
  // The other tests here read keys; this one reads the English words.
  afterEach(() => setDictionaries({}));

  it('says who confirmed the tender and when, then to send the templates and mark it as sent', () => {
    setDictionaries({ en: commonEn });
    setLocale('en');
    const line = confirmedByLine('tender.sourcing.confirmed-line', {
      confirmedBy: { username: 'Josefa Ravai' },
      confirmedDatetime: '2026-11-19T02:08:00Z',
    });
    expect(line).toMatch(/^Confirmed by Josefa Ravai on .*2026/);
    expect(line).toContain(
      'Send each supplier their quote template, then mark the tender as sent.'
    );
  });
});
