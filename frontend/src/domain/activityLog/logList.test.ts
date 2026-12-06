import { describe, expect, it } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import { highRiskLabels, listEmptyMessage, orderLogRows } from './logList';

setDictionaries({ en: commonEn });
setLocale('en');

// The log's list layout (`layout="list"`), the tender page's side panel
// (spec/procurement ui-surface S3).

const WORDS = {
  filter: 'Only quote corrections',
  tag: 'Correction',
  none: 'No quote corrections.',
};

describe('the log in a side panel', () => {
  it('lists entries newest first unless asked for oldest first', () => {
    const rows = [
      { id: 'b', datetime: '2026-11-19T10:00:00' },
      { id: 'a', datetime: '2026-11-18T09:00:00' },
      { id: 'c', datetime: '2026-11-20T08:00:00' },
    ];
    expect(orderLogRows(rows).map(row => row.id)).toEqual(['c', 'b', 'a']);
    expect(orderLogRows(rows, 'oldest-first').map(row => row.id)).toEqual([
      'a',
      'b',
      'c',
    ]);
    // A copy: the fetched rows keep their order.
    expect(rows.map(row => row.id)).toEqual(['b', 'a', 'c']);
  });

  it("says the record's words for no high-risk entries when the switch is on", () => {
    expect(listEmptyMessage({ highRisk: true }, WORDS)).toBe(
      'No quote corrections.'
    );
    // Switch off, or no words of its own: the log's empty message.
    expect(listEmptyMessage({ highRisk: null }, WORDS)).toBe(
      'There are no log entries to display.'
    );
    expect(listEmptyMessage({ highRisk: true }, undefined)).toBe(
      'There are no log entries to display.'
    );
  });

  it('uses the default words when the record gives none', () => {
    expect(highRiskLabels(undefined)).toEqual({
      filter: 'High risk only',
      tag: 'High risk',
    });
    expect(highRiskLabels(WORDS)).toEqual({
      filter: 'Only quote corrections',
      tag: 'Correction',
    });
  });
});
