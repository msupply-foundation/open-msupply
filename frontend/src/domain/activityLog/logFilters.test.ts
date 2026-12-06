import { describe, expect, it } from 'vitest';
import { eventsInLog, filterLogRows } from './logFilters';

const rows = [
  { type: 'TENDER_CREATED', isHighRisk: false },
  { type: 'TENDER_QUOTE_CHANGED', isHighRisk: true },
  { type: 'TENDER_DOCUMENT_VERSION_UPLOADED', isHighRisk: false },
  { type: 'TENDER_QUOTE_CHANGED', isHighRisk: true },
] as const;

describe('OMS-REG-PRCM-06.6 filtering the log by an event shows only that event', () => {
  it('keeps entries for the chosen events', () => {
    expect(
      filterLogRows(rows, { events: ['TENDER_CREATED'] }).map(r => r.type)
    ).toEqual(['TENDER_CREATED']);
    expect(
      filterLogRows(rows, {
        events: ['TENDER_CREATED', 'TENDER_DOCUMENT_VERSION_UPLOADED'],
      })
    ).toHaveLength(2);
  });

  it('offers the events that occur in the log, once each', () => {
    expect(eventsInLog(rows)).toEqual([
      'TENDER_CREATED',
      'TENDER_QUOTE_CHANGED',
      'TENDER_DOCUMENT_VERSION_UPLOADED',
    ]);
  });

  it('filters nothing for an empty chip', () => {
    expect(filterLogRows(rows, { events: null })).toHaveLength(4);
    expect(filterLogRows(rows, { events: [] })).toHaveLength(4);
    expect(filterLogRows(rows, {})).toHaveLength(4);
  });
});

describe('OMS-REG-PRCM-06.7 filtering the log by high risk shows only high-risk entries', () => {
  it('keeps high-risk entries only when the checkbox is ticked', () => {
    expect(filterLogRows(rows, { highRisk: true }).map(r => r.type)).toEqual([
      'TENDER_QUOTE_CHANGED',
      'TENDER_QUOTE_CHANGED',
    ]);
    expect(filterLogRows(rows, { highRisk: null })).toHaveLength(4);
  });

  it('combines with the event filter', () => {
    expect(
      filterLogRows(rows, { events: ['TENDER_CREATED'], highRisk: true })
    ).toEqual([]);
  });
});
