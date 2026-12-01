import { describe, expect, it } from 'vitest';
import commonEn from '@/intl/locales/en/common.json';
import type { TenderStatus } from './invitedSuppliers';
import { showsMarkAsSentAction, showsMarkAsSentReminder } from './statusMoves';

/*
 * The mark-as-sent reminder (spec/procurement ui-surface S5): the frame shows
 * it in the page header, above every tab, so whether it shows depends only on
 * the tender, never on the tab that is open.
 */

const en = commonEn as Record<string, string>;

const OTHER_STATUSES: TenderStatus[] = [
  'PLANNING',
  'ADVERTISED',
  'RESPONSES_RECEIVED',
  'EVALUATION',
  'NEGOTIATION_AND_AWARD',
  'FINALISED',
];

describe('OMS-REG-PRCM-02.20 a confirmed tender not advertised through HSH shows a reminder to mark it as sent, with Mark as sent, on every tab', () => {
  it('shows at Confirmed for a tender not advertised through HSH', () => {
    expect(showsMarkAsSentReminder('CONFIRMED', 'OTHER')).toBe(true);
    expect(en['messages.tender-mark-as-sent-reminder']).toBe(
      "When you've sent this tender to suppliers, mark it as sent so their quotes can be loaded."
    );
  });

  it('does not show for a tender advertised through HSH', () => {
    expect(showsMarkAsSentReminder('CONFIRMED', 'HSH')).toBe(false);
  });

  it('shows at no other status', () => {
    for (const status of OTHER_STATUSES)
      expect(showsMarkAsSentReminder(status, 'OTHER')).toBe(false);
    expect(showsMarkAsSentReminder(undefined, undefined)).toBe(false);
  });

  it('holds Mark as sent for a user who can create and edit tenders', () => {
    expect(showsMarkAsSentAction(true)).toBe(true);
    expect(showsMarkAsSentAction(false)).toBe(false);
  });
});
