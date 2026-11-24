import { describe, expect, it } from 'vitest';
import commonEn from '@/intl/locales/en/common.json';
import type { ActivityLogFragment } from '@/domain/activityLog/activityLog.generated';
import { buildStatusHistory } from '../procurement/frame/tenderStatus';
import { visibleNotice } from '../procurement/frame/TenderPageContext';
import { canPressConfirm, cannotConfirmMessage } from './confirmWindow';
import { routeRow, type TenderStatus } from './invitedSuppliers';
import {
  confirmedNotice,
  confirmTenderAction,
  markAsSentVariables,
  moveOutcome,
  sentNotice,
  showsReturnToPlanning,
} from './statusMoves';
import { browserTimezoneOffsetHours } from '../procurement-overview/tenderOverview';

/*
 * The tender's status moves on the front end (spec/procurement/sourcing
 * ui-surface SR1, SR7, SR8): each move's answer, the message it leaves, who
 * is offered it, and what the screen shows after it. The moves themselves are
 * the server's, tested there; these check what the screen does with them.
 */

const en = commonEn as Record<string, string>;

const LATER: TenderStatus[] = [
  'ADVERTISED',
  'RESPONSES_RECEIVED',
  'EVALUATION',
  'NEGOTIATION_AND_AWARD',
  'FINALISED',
];

const rejected = (description: string) => ({
  __typename: 'Error',
  error: { description },
});

const logEvent = (type: ActivityLogFragment['type']): string | undefined =>
  en[`log.${type.toLowerCase().replace(/_/g, '-')}`];

describe('OMS-REG-PRCM-02.2 confirming a tender in Planning moves it to Confirmed', () => {
  it('reads the tender at Confirmed, and says so at the top of the page', () => {
    expect(
      moveOutcome({ __typename: 'TenderNode', status: 'CONFIRMED' })
    ).toEqual({ kind: 'moved', status: 'CONFIRMED' });
    expect(visibleNotice(confirmedNotice('OTHER'), 'CONFIRMED')).toEqual(
      confirmedNotice('OTHER')
    );
  });
});

describe('OMS-REG-PRCM-02.3 confirming records the user who confirmed the tender', () => {
  it('shows who confirmed it in the status history', () => {
    const history = buildStatusHistory(
      [
        { status: 'PLANNING', datetime: '2027-01-01T09:00:00Z', user: null },
        {
          status: 'CONFIRMED',
          datetime: '2027-01-02T09:00:00Z',
          user: { username: 'approver' },
        },
      ],
      'CONFIRMED'
    );
    expect(history.find(e => e.status === 'CONFIRMED')).toEqual({
      status: 'CONFIRMED',
      current: true,
      datetime: '2027-01-02T09:00:00Z',
      username: 'approver',
    });
    expect(en['label.confirmed-by-user']).toContain('{{user}}');
  });
});

describe('OMS-REG-PRCM-02.4 marking a confirmed tender as sent moves it to Advertised', () => {
  it('reads the tender at Advertised, and says so at the top of the page', () => {
    expect(
      moveOutcome({ __typename: 'TenderNode', status: 'ADVERTISED' })
    ).toEqual({ kind: 'moved', status: 'ADVERTISED' });
    expect(visibleNotice(sentNotice(), 'ADVERTISED')).toEqual(sentNotice());
    expect(routeRow('ADVERTISED', 'OTHER', false, true)).toEqual({
      kind: 'sent',
    });
  });
});

describe("OMS-REG-PRCM-02.5 marking as sent gives each invited supplier with no date sent today's date", () => {
  it("sends the browser's offset, so today is the user's today", () => {
    expect(markAsSentVariables('s1', 't1', 12)).toEqual({
      storeId: 's1',
      input: { id: 't1' },
      timezoneOffset: 12,
    });
    // UTC+13 reports -780 minutes; UTC-5 reports 300.
    const at = (minutes: number) =>
      ({ getTimezoneOffset: () => minutes }) as Date;
    expect(browserTimezoneOffsetHours(at(-780))).toBe(13);
    expect(browserTimezoneOffsetHours(at(300))).toBe(-5);
  });

  it('says so before marking', () => {
    expect(en['tender.sourcing.mark-as-sent-message']).toContain(
      'Records today as the date sent for every supplier that does not have a date sent'
    );
  });
});

describe('OMS-REG-PRCM-02.6 marking as sent leaves a date sent already recorded unchanged', () => {
  it('says only suppliers without a date sent get today', () => {
    expect(en['tender.sourcing.mark-as-sent-message']).toContain(
      'every supplier that does not have a date sent'
    );
  });
});

describe('OMS-REG-PRCM-02.16 returning a confirmed tender to Planning moves it to Planning', () => {
  it('offers Return to Planning at Confirmed and reads the tender at Planning', () => {
    expect(showsReturnToPlanning('CONFIRMED', true)).toBe(true);
    expect(
      moveOutcome({ __typename: 'TenderNode', status: 'PLANNING' })
    ).toEqual({ kind: 'moved', status: 'PLANNING' });
    expect(routeRow('PLANNING', 'OTHER', false, true).kind).toBe('planning');
  });
});

describe('OMS-REG-PRCM-02.17 returning a tender to Planning clears when and by whom it was confirmed', () => {
  it('drops the confirmed line and the confirmed message', () => {
    expect(routeRow('PLANNING', 'OTHER', false, true).kind).not.toBe(
      'confirmed'
    );
    expect(visibleNotice(confirmedNotice('OTHER'), 'PLANNING')).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-02.18 confirming a returned tender again moves it to Confirmed and records the new confirmation', () => {
  it('offers Confirm tender again in Planning, then shows the confirmed line', () => {
    const open = () => {};
    expect(
      confirmTenderAction(
        'PLANNING',
        { mutate: true, confirm: true },
        false,
        open
      )
    ).toBeDefined();
    expect(routeRow('CONFIRMED', 'OTHER', false, true)).toEqual({
      kind: 'confirmed',
    });
    expect(visibleNotice(confirmedNotice('OTHER'), 'CONFIRMED')).toBeDefined();
  });
});

describe('OMS-REG-PRCM-02.19 returning an Advertised or later tender to Planning is rejected', () => {
  it('is not offered from Advertised on', () => {
    for (const status of LATER)
      expect(showsReturnToPlanning(status, true)).toBe(false);
  });

  it('shows the server’s rejection in the window', () => {
    expect(moveOutcome(rejected('not confirmed'))).toEqual({
      kind: 'rejected',
      message: 'not confirmed',
    });
  });
});

describe('OMS-REG-PRCM-05.6 confirming with the “confirm tenders” ability succeeds', () => {
  it('offers Confirm tender to a user with only that ability, and enables Confirm', () => {
    expect(
      confirmTenderAction(
        'PLANNING',
        { mutate: false, confirm: true },
        false,
        () => {}
      )?.testId
    ).toBe('tender-source-confirm');
    expect(
      canPressConfirm(
        [],
        {
          __typename: 'TenderConfirmPermissionNode',
          canConfirm: true,
          reason: null,
        },
        false
      )
    ).toBe(true);
  });
});

describe('OMS-REG-PRCM-05.11 with “confirm own tender” on, the creator can confirm', () => {
  it('tells the creator nothing and enables Confirm', () => {
    const permission = {
      __typename: 'TenderConfirmPermissionNode' as const,
      canConfirm: true,
      reason: null,
    };
    expect(cannotConfirmMessage(permission)).toBeUndefined();
    expect(canPressConfirm([], permission, false)).toBe(true);
  });
});

describe('OMS-REG-PRCM-05.12 with the preference off, the creator can’t confirm, even with the ability', () => {
  const permission = {
    __typename: 'TenderConfirmPermissionNode' as const,
    canConfirm: false,
    reason: 'OWN_TENDER' as const,
  };

  it('tells the creator why and keeps Confirm disabled', () => {
    expect(cannotConfirmMessage(permission)).toBe(
      'tender.sourcing.cannot-confirm-own'
    );
    expect(canPressConfirm([], permission, false)).toBe(false);
  });

  it('shows the server’s rejection in the window', () => {
    expect(moveOutcome(rejected('own tender'))).toEqual({
      kind: 'rejected',
      message: 'own tender',
    });
  });
});

describe('OMS-REG-PRCM-05.13 with the preference off, another user with the ability can confirm', () => {
  it('enables Confirm for them', () => {
    expect(
      canPressConfirm(
        [],
        {
          __typename: 'TenderConfirmPermissionNode',
          canConfirm: true,
          reason: null,
        },
        false
      )
    ).toBe(true);
  });
});

describe('OMS-REG-PRCM-06.14 returning to Planning adds a “returned to Planning” entry, keeping the confirmation’s', () => {
  it('names both entries on the Log tab', () => {
    expect(logEvent('TENDER_RETURNED_TO_PLANNING')).toBe(
      'Tender returned to Planning'
    );
    expect(logEvent('TENDER_CONFIRMED')).toBe('Tender confirmed');
  });
});

describe('OMS-REG-PRCM-SRC-05.1 marking as sent with no invited supplier is rejected', () => {
  it('shows the server’s rejection in the window', () => {
    expect(moveOutcome(rejected('no invited supplier'))).toEqual({
      kind: 'rejected',
      message: 'no invited supplier',
    });
  });
});

describe('OMS-REG-PRCM-SRC-05.6 marking as sent succeeds once a supplier is invited again', () => {
  it('reads the tender at Advertised', () => {
    expect(
      moveOutcome({ __typename: 'TenderNode', status: 'ADVERTISED' })
    ).toEqual({ kind: 'moved', status: 'ADVERTISED' });
  });
});

describe('OMS-REG-PRCM-SRC-05.3 Mark as sent asks first, saying it records today and can’t be undone', () => {
  it('asks with its own title, message and verb', () => {
    expect(en['tender.sourcing.mark-as-sent-title']).toBe(
      'Mark as sent to suppliers?'
    );
    expect(en['tender.sourcing.mark-as-sent-message']).toBe(
      'Records today as the date sent for every supplier that does not have a date sent, and moves the tender to Advertised. This cannot be undone.'
    );
    expect(en['tender.sourcing.mark-as-sent']).toBe('Mark as sent');
  });
});

describe('OMS-REG-PRCM-SRC-05.4 after marking as sent, a message says to upload each supplier’s quotes', () => {
  it('shows the sent message at Advertised, and clears it on the next move', () => {
    expect(sentNotice()).toEqual({
      text: 'tender.sourcing.marked-sent-success',
      testId: 'tender-source-sent-success',
      atStatus: 'ADVERTISED',
    });
    expect(en['tender.sourcing.marked-sent-success']).toBe(
      'Marked as sent to suppliers. Upload their quotes on each supplier as they come back.'
    );
    expect(visibleNotice(sentNotice(), 'RESPONSES_RECEIVED')).toBeUndefined();
  });
});
