import { describe, expect, it } from 'vitest';
import commonEn from '@/intl/locales/en/common.json';
import type { ActivityLogFragment } from '@/domain/activityLog/activityLog.generated';
import {
  addSuppliersAction,
  canChangeSuppliers,
  confirmedLine,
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
  routeRow,
  sentLine,
  showsCounts,
  showsNextEvaluate,
  supplierTemplateAction,
  shownSuppliers,
  suppliersEmptyState,
  visibleColumns,
  type InvitedSupplier,
  type TenderStatus,
} from './invitedSuppliers';
import {
  confirmedNotice,
  confirmTenderAction,
  showsReturnToPlanning,
} from './statusMoves';
import {
  asksRoute,
  confirmPlacement,
  closesValue,
  datesCard,
  effectiveRoute,
  hshStage,
  HSH_STAGE_TEXT,
  routeChange,
  routeLineKey,
  yourselfLine,
  routeVariables,
  showsRouteLine,
  suppliersRemovedByMove,
  warnsApproverOnly,
} from './routeChoice';
import { visibleNotice } from '../procurement/frame/TenderPageContext';
import { countdown, daysUntil } from '../procurement/countdown';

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

describe('OMS-REG-PRCM-SRC-01.9 on a server not connected to HSH a tender made there asks no route question: it is sent yourself', () => {
  it('works with the route the server stored, Other', () => {
    const route = effectiveRoute('OTHER', 'COMPETITIVE');
    expect(route).toBe('OTHER');
    expect(asksRoute(route, 'PLANNING')).toBe(false);
  });

  it('shows no route line, as there was no choice', () => {
    expect(showsRouteLine('OTHER', 'COMPETITIVE', false, 'PLANNING')).toBe(
      false
    );
  });
});

describe('OMS-REG-PRCM-SRC-01.19 turning the HSH connection off changes no tender’s route', () => {
  it('still asks a tender left with no route, as confirming needs one', () => {
    const route = effectiveRoute(null, 'COMPETITIVE');
    expect(route).toBeNull();
    expect(asksRoute(route, 'PLANNING')).toBe(true);
  });

  it('keeps a tender on HSH on it, with its route line, so an approver can change it', () => {
    expect(effectiveRoute('HSH', 'COMPETITIVE')).toBe('HSH');
    expect(showsRouteLine('HSH', 'COMPETITIVE', false, 'PLANNING')).toBe(true);
    expect(routeChange('HSH', 'PLANNING', true, true)).toBe('change');
    expect(confirmPlacement('HSH')).toBe('body');
  });
});

describe('OMS-REG-PRCM-SRC-01.10 a competitive tender with no route asks how it will be sent, and nothing else', () => {
  it('asks while planning, on a server connected to HSH', () => {
    const route = effectiveRoute(null, 'COMPETITIVE');
    expect(route).toBeNull();
    expect(asksRoute(route, 'PLANNING')).toBe(true);
    expect(en['tender.sourcing.route-question']).toBe(
      'How will you send this tender to suppliers?'
    );
  });

  it('has no Confirm tender until a route is chosen', () => {
    expect(confirmPlacement(null)).toBe('none');
  });

  it('has no toolbar buttons until a route is chosen', () => {
    expect(quoteTemplateAction(null).shown).toBe(false);
  });
});

describe('OMS-REG-PRCM-SRC-01.11 once chosen, the route line and only that route’s buttons show', () => {
  it('reads "Sending through Health Supply Hub" or "Sending it yourself"', () => {
    expect(routeLineKey('HSH')).toBe('tender.sourcing.route-line-hsh');
    expect(routeLineKey('OTHER')).toBe('tender.sourcing.route-line-yourself');
    // One whole sentence per route, the emphasis marked inside it.
    expect(en['tender.sourcing.route-line-hsh']).toBe(
      'Sending through {{start}}Health Supply Hub{{end}}'
    );
    expect(en['tender.sourcing.route-line-yourself']).toBe(
      'Sending it {{start}}yourself{{end}}'
    );
  });

  it('shows the line from choosing until sent', () => {
    for (const status of ['PLANNING', 'CONFIRMED'] as const)
      expect(showsRouteLine('HSH', 'COMPETITIVE', true, status)).toBe(true);
    expect(showsRouteLine(null, 'COMPETITIVE', true, 'PLANNING')).toBe(false);
  });

  it('offers Quote template and Confirm tender in the footer when sent yourself, neither on HSH', () => {
    expect(quoteTemplateAction('OTHER').shown).toBe(true);
    expect(quoteTemplateAction('HSH').shown).toBe(false);
    expect(
      addSuppliersAction('PLANNING', 'COMPETITIVE', 0, true, 'OTHER').shown
    ).toBe(true);
    expect(
      addSuppliersAction('PLANNING', 'COMPETITIVE', 0, true, 'HSH').shown
    ).toBe(false);
    expect(confirmPlacement('OTHER')).toBe('footer');
    expect(confirmPlacement('HSH')).toBe('body');
  });

  it('asks the server for the chosen route', () => {
    expect(routeVariables('s', 't', 'HSH')).toEqual({
      storeId: 's',
      input: { tenderId: 't', advertisingRoute: 'HSH' },
    });
  });
});

describe('OMS-REG-PRCM-SRC-01.12 Change offers both routes while planning', () => {
  it('is offered in Planning with the create-and-edit ability', () => {
    expect(routeChange('OTHER', 'PLANNING', true, false)).toBe('change');
    expect(routeChange('OTHER', 'PLANNING', false, true)).toBe('none');
  });

  it('is not offered once sent, or once an upload to HSH has started', () => {
    expect(routeChange('OTHER', 'ADVERTISED', true, true)).toBe('none');
    expect(routeChange('HSH', 'CONFIRMED', true, true, true)).toBe('none');
  });
});

describe('OMS-REG-PRCM-SRC-01.21 the route of a Confirmed tender not yet sent can be changed', () => {
  it('offers Change at Confirmed until the upload starts', () => {
    expect(routeChange('OTHER', 'CONFIRMED', true, true)).toBe('change');
    expect(routeChange('HSH', 'CONFIRMED', true, true, false)).toBe('change');
    expect(routeChange('HSH', 'CONFIRMED', true, false)).toBe('approver-only');
  });
});

describe('OMS-REG-PRCM-SRC-01.13 moving onto HSH says how many suppliers added here are removed', () => {
  const user = { addedBy: 'USER' as const };
  const hsh = { addedBy: 'HSH' as const };

  it('counts the suppliers a user added', () => {
    expect(suppliersRemovedByMove('OTHER', 'HSH', [user, user, hsh])).toBe(2);
    expect(en['tender.sourcing.route-removes-suppliers_other']).toBe(
      'The {{count}} suppliers added here are removed: on Health Supply Hub you invite suppliers there.'
    );
  });

  it('removes none when the tender stays off HSH or is already on it', () => {
    expect(suppliersRemovedByMove('OTHER', 'OTHER', [user])).toBe(0);
    expect(suppliersRemovedByMove('HSH', 'HSH', [user])).toBe(0);
    expect(suppliersRemovedByMove('HSH', 'OTHER', [user])).toBe(0);
  });
});

describe('OMS-REG-PRCM-SRC-01.14 only a procurement approver changes a tender away from HSH', () => {
  it('gives an officer the reason and no Change on HSH', () => {
    expect(routeChange('HSH', 'PLANNING', true, false)).toBe('approver-only');
    expect(en['tender.sourcing.route-approver-only']).toBe(
      'Only a procurement approver can change this'
    );
  });

  it('keeps Change for an approver', () => {
    expect(routeChange('HSH', 'PLANNING', true, true)).toBe('change');
  });

  it('tells an officer moving onto HSH that only an approver can move it back', () => {
    expect(warnsApproverOnly('OTHER', 'HSH', false)).toBe(true);
    expect(warnsApproverOnly('OTHER', 'HSH', true)).toBe(false);
    expect(warnsApproverOnly(null, 'HSH', false)).toBe(true);
    expect(warnsApproverOnly('HSH', 'HSH', false)).toBe(false);
  });
});

describe('OMS-REG-PRCM-SRC-01.15 a direct-contracting tender is never asked: it is sent yourself, to one supplier', () => {
  it('is sent yourself on a server connected to HSH too', () => {
    expect(effectiveRoute(null, 'DIRECT_CONTRACTING')).toBe('OTHER');
    expect(effectiveRoute('HSH', 'DIRECT_CONTRACTING')).toBe('OTHER');
    expect(
      showsRouteLine('OTHER', 'DIRECT_CONTRACTING', true, 'PLANNING')
    ).toBe(false);
    expect(en['tender.sourcing.yourself-heading-direct']).toBe(
      'Add the supplier'
    );
  });
});

describe('OMS-REG-PRCM-SRC-01.17 on Health Supply Hub, the confirmed line doesn’t say to send the quote template', () => {
  it('names who confirmed it and when, and nothing to do by hand', () => {
    expect(confirmedLine('Ann', 'today')).toBe(
      'tender.sourcing.confirmed-line-hsh'
    );
    expect(en['tender.sourcing.confirmed-line-hsh']).toBe(
      'Confirmed by {{user}} on {{datetime}}.'
    );
  });
});

describe('OMS-REG-PRCM-SRC-04.21 sending it yourself, the confirmed line names who confirmed and when, and nothing more', () => {
  it('leaves what comes next to the message after confirming and the reminder', () => {
    expect(confirmedLine('Ann', 'today')).toBe(
      'tender.sourcing.confirmed-line-hsh'
    );
    expect(en['tender.sourcing.confirmed-line-hsh']).not.toMatch(/template/i);
    expect(confirmedNotice('OTHER').detail).toBe(
      'tender.sourcing.confirmed-locked-yourself'
    );
  });
});

describe('OMS-REG-PRCM-SRC-01.16 the route line is gone once the tender is sent', () => {
  it('shows no line from Advertised on', () => {
    for (const status of STATUSES.slice(2))
      expect(showsRouteLine('HSH', 'COMPETITIVE', true, status)).toBe(false);
  });
});

describe('OMS-REG-PRCM-SRC-01.22 the route cannot be changed once the tender is sent', () => {
  it('shows the confirmed line at Confirmed and the sent dates from Advertised', () => {
    expect(routeRow('CONFIRMED').kind).toBe('confirmed');
    for (const status of [
      'ADVERTISED',
      'RESPONSES_RECEIVED',
      'EVALUATION',
    ] as const)
      expect(routeRow(status).kind).toBe('sent');
    expect(routeRow('FINALISED').kind).toBe('none');
  });
});

describe('OMS-REG-PRCM-SRC-01.6 the route can be changed again after a return to Planning', () => {
  it('offers Change again in Planning', () => {
    expect(routeRow('PLANNING').kind).toBe('planning');
    expect(routeChange('OTHER', 'PLANNING', true, true)).toBe('change');
  });
});

describe('OMS-REG-PRCM-SRC-01.17 on HSH with no supplier listed, the page says the step for its stage', () => {
  it('follows the tender', () => {
    expect(hshStage('PLANNING', false)).toBe('planning');
    expect(hshStage('CONFIRMED', false)).toBe('confirmed');
    expect(hshStage('CONFIRMED', false, 'uploaded')).toBe('publish');
    expect(hshStage('ADVERTISED', false)).toBe('waiting');
    expect(hshStage('ADVERTISED', true)).toBe('ready');
    expect(en[HSH_STAGE_TEXT.planning.heading]).toBe(
      'Suppliers are invited on Health Supply Hub'
    );
    expect(en[HSH_STAGE_TEXT.planning.line]).toBe(
      'Review and confirm the tender, then upload it to Health Supply Hub, invite suppliers and publish it there.'
    );
    expect(en[HSH_STAGE_TEXT.confirmed.heading]).toBe(
      'Upload the tender to Health Supply Hub'
    );
    expect(en[HSH_STAGE_TEXT.confirmed.line]).toBe(
      'These are the dates suppliers will see. After uploading, invite suppliers and publish the tender on Health Supply Hub.'
    );
    expect(en[HSH_STAGE_TEXT.publish.heading]).toBe(
      'Publish the tender on Health Supply Hub'
    );
    expect(en[HSH_STAGE_TEXT.waiting.heading]).toBe('Waiting for quotes');
    expect(en[HSH_STAGE_TEXT.ready.heading]).toBe(
      'Quotes are ready to download'
    );
  });
});

describe('OMS-REG-PRCM-SRC-01.18 from confirming on, the dates card says when suppliers see it and when quotes close', () => {
  const now = new Date(2026, 10, 1, 9, 0);
  const at = (days: number, hour = 14) =>
    new Date(2026, 10, 1 + days, hour, 0).toISOString();

  it('shows Advertised from and Quotes close with a countdown', () => {
    const card = datesCard(
      {
        status: 'ADVERTISED',
        advertisedDatetime: at(-2),
        responseDeadlineDatetime: at(51),
      },
      now
    );
    expect(card).toEqual({
      kind: 'open',
      advertisedFrom: at(-2),
      closes: at(51),
      days: 51,
    });
    expect(countdown(51)).toBe('tender.sourcing.countdown-days');
    expect(en['tender.sourcing.countdown-days_other']).toBe(
      'in {{count}} days'
    );
    // The brackets are the string's, so a language picks its punctuation.
    expect(closesValue('12 Dec 2026 14:00', 51)).toBe(
      'tender.sourcing.dates-quotes-close-value'
    );
    expect(en['tender.sourcing.dates-quotes-close-value']).toBe(
      '{{datetime}} ({{countdown}})'
    );
  });

  it('reads "When published on Health Supply Hub" until it is Advertised, as the user publishes it there', () => {
    const card = datesCard(
      { status: 'CONFIRMED', responseDeadlineDatetime: at(3) },
      now
    );
    expect(card).toMatchObject({ kind: 'open', advertisedFrom: undefined });
    expect(en['tender.sourcing.dates-when-published']).toBe(
      'When published on Health Supply Hub'
    );
  });

  it('shows Quotes closed only after the deadline', () => {
    expect(
      datesCard({ status: 'ADVERTISED', responseDeadlineDatetime: at(-1) }, now)
    ).toEqual({ kind: 'closed', closed: at(-1) });
  });

  it('counts calendar days as the header does', () => {
    expect(daysUntil(new Date(2026, 10, 1, 23, 0), now)).toBe(0);
    expect(daysUntil(new Date(2026, 10, 2, 1, 0), now)).toBe(1);
    expect(countdown(0)).toBe('tender.sourcing.countdown-today');
    expect(countdown(1)).toBe('tender.sourcing.countdown-tomorrow');
  });
});

describe('OMS-REG-PRCM-SRC-02.36 a user who can’t add suppliers sees "No suppliers yet", not "No suppliers match."', () => {
  it('says no supplier is invited yet, and nothing about adding one', () => {
    expect(suppliersEmptyState(0)).toEqual({
      title: 'tender.sourcing.empty-title',
      message: '',
    });
    expect(en['tender.sourcing.empty-title']).toBe('No suppliers yet');
    // The user can't add suppliers, so the "add them" pages aren't theirs.
    expect(addSuppliersAction('PLANNING', 'COMPETITIVE', 0, false).shown).toBe(
      false
    );
  });

  it('says "No suppliers match." only when a search hides every invited supplier', () => {
    expect(shownSuppliers([ACME], 'zzz', DEFAULT_SORT)).toEqual([]);
    expect(suppliersEmptyState(1)).toEqual({
      title: undefined,
      message: 'tender.sourcing.no-suppliers-match',
    });
  });
});

describe('OMS-REG-PRCM-SRC-02.19 sending it yourself with no supplier, the page says to add them, naming Add suppliers', () => {
  it('reads the heading and line, and offers Add suppliers in the toolbar', () => {
    expect(en['tender.sourcing.yourself-heading']).toBe(
      'Add the suppliers to send it to'
    );
    // The line names the buttons from their own labels.
    expect(yourselfLine(false)).toBe('tender.sourcing.yourself-line');
    expect(en['tender.sourcing.yourself-line']).toBe(
      'Press {{add}} above to choose them from mSupply. Then press {{confirm}} below.'
    );
    expect(en['tender.sourcing.add-suppliers']).toBe('Add suppliers');
    expect(en['tender.sourcing.confirm-tender']).toBe('Confirm tender');
    expect(addSuppliersAction('PLANNING', 'COMPETITIVE', 0, true)).toEqual({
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
      addSuppliersAction('NEGOTIATION_AND_AWARD', 'COMPETITIVE', 2, true)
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
    expect(addSuppliersAction('FINALISED', 'COMPETITIVE', 1, true).shown).toBe(
      false
    );
    expect(canChangeSuppliers('FINALISED', true)).toBe(false);
  });

  it('keeps the list read only without the create-and-edit ability', () => {
    expect(addSuppliersAction('PLANNING', 'COMPETITIVE', 0, false).shown).toBe(
      false
    );
    expect(canChangeSuppliers('PLANNING', false)).toBe(false);
  });

  it('keeps Quote template at Finalised', () => {
    expect(quoteTemplateAction('OTHER')).toEqual({
      shown: true,
      label: 'tender.sourcing.quote-template',
    });
  });
});

describe('OMS-REG-PRCM-SRC-06.20 Quote template always opens its window, with or without items or suppliers', () => {
  it('is never disabled', () => {
    expect(quoteTemplateAction('OTHER').disabledReason).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-SRC-06.12 a supplier’s own template is disabled while the tender has no tender lines', () => {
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
    expect(supplierTemplateAction(count).disabledReason).toBe(
      'tender.sourcing.quote-template-no-lines'
    );
    expect(
      (commonEn as Record<string, string>)[
        'tender.sourcing.quote-template-no-lines'
      ]
    ).toBe('Add items first.');
  });

  it('is enabled once the tender has a line', () => {
    expect(supplierTemplateAction(1).disabledReason).toBeUndefined();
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
      addSuppliersAction('PLANNING', 'DIRECT_CONTRACTING', 1, true)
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
        addSuppliersAction(status, 'DIRECT_CONTRACTING', 1, true).disabledReason
      ).toBe('tender.sourcing.add-supplier-direct-reason');
  });
});

describe('OMS-REG-PRCM-04.4 after its only supplier is removed, a direct-contracting tender can invite another', () => {
  it('enables Add supplier again with no supplier invited', () => {
    expect(
      addSuppliersAction('PLANNING', 'DIRECT_CONTRACTING', 0, true)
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
      addSuppliersAction('ADVERTISED', 'COMPETITIVE', 2, true)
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

  it('is the page footer’s main action in Planning, named for opening the review', () => {
    expect(confirmTenderAction('PLANNING', BOTH, false, open)).toEqual({
      label: 'tender.sourcing.review-and-confirm',
      testId: 'tender-source-confirm',
      onPress: open,
    });
    expect(en['tender.sourcing.review-and-confirm']).toBe('Review and confirm');
    // The window's own button is the step that confirms.
    expect(en['tender.sourcing.confirm-tender']).toBe('Confirm tender');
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

describe('OMS-REG-PRCM-SRC-04.10 after confirming, a message says what changed and what comes next', () => {
  it('says Plan and Items are locked, then, sending it yourself, what to do next', () => {
    expect(confirmedNotice('OTHER')).toEqual({
      headline: 'tender.sourcing.confirmed-headline',
      detail: 'tender.sourcing.confirmed-locked-yourself',
      testId: 'tender-source-confirmed-success',
      atStatus: 'CONFIRMED',
    });
    // The headline and what it means are separate strings, so the bold
    // headline is never cut out of a translated sentence.
    expect(en['tender.sourcing.confirmed-headline']).toBe('Tender confirmed.');
    expect(en['tender.sourcing.confirmed-locked-yourself']).toBe(
      'Plan and Items are now locked. Next, send each supplier their quote template, then press {{markAsSent}}.'
    );
    expect(en['tender.sourcing.confirmed-locked-yourself_bid']).toBe(
      'Plan and Items are now locked. Next, send each supplier their bid template, then press {{markAsSent}}.'
    );
  });

  it('says only that Plan and Items are locked on Health Supply Hub', () => {
    expect(confirmedNotice('HSH').detail).toBe(
      'tender.sourcing.confirmed-locked'
    );
    expect(en['tender.sourcing.confirmed-locked']).toBe(
      'Plan and Items are now locked.'
    );
  });

  it('says what comes next on a tender with no stored route, which is sent by the user', () => {
    // A direct-contracting tender, or one made on a server not connected to
    // HSH, has no route stored and is sent by the user.
    expect(confirmedNotice(null).detail).toBe(
      'tender.sourcing.confirmed-locked-yourself'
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
    expect(routeRow('CONFIRMED').kind).toBe('confirmed');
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
      expect(routeRow(status)).toEqual({ kind: 'sent' });
    expect(en['tender.sourcing.sent-to-suppliers']).toBe('Sent to suppliers');
  });

  it('reads “Sent on _date_ · Load quotes after _date and time_” before the deadline', () => {
    const now = new Date('2027-02-01T00:00:00Z');
    expect(deadlinePassed('2027-03-01T10:00:00Z', now)).toBe(false);
    expect(sentLine('1 Feb 2027', '1 Mar 2027 10:00', false)).toBe(
      'tender.sourcing.sent-load-after'
    );
    // Quotes are loaded, as the supplier's Quotes tab says; "upload" is for
    // putting the tender on Health Supply Hub.
    expect(en['tender.sourcing.sent-load-after']).toBe(
      'Sent on {{date}} · Load quotes after {{datetime}}'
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
