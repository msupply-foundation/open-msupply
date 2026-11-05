import { describe, expect, it } from 'vitest';
import { buildStatusHistory, TENDER_STATUSES } from './tenderStatus';

describe('OMS-REG-PRCM-02.10 reaching each status records when it was reached', () => {
  it('lists each status reached with its date and time, newest first', () => {
    const entries = buildStatusHistory([
      { status: 'PLANNING', datetime: '2026-03-01T09:00:00Z', user: null },
      { status: 'CONFIRMED', datetime: '2026-03-02T10:00:00Z', user: null },
      { status: 'ADVERTISED', datetime: '2026-03-03T11:00:00Z', user: null },
    ]);
    expect(entries.map(e => e.status)).toEqual([
      'ADVERTISED',
      'CONFIRMED',
      'PLANNING',
    ]);
    expect(entries.map(e => e.datetime)).toEqual([
      '2026-03-03T11:00:00Z',
      '2026-03-02T10:00:00Z',
      '2026-03-01T09:00:00Z',
    ]);
  });

  it('keeps the later lifecycle status first when two share an instant', () => {
    const entries = buildStatusHistory([
      { status: 'PLANNING', datetime: '2026-03-01T09:00:00Z', user: null },
      { status: 'FINALISED', datetime: '2026-03-01T09:00:00Z', user: null },
    ]);
    expect(entries.map(e => e.status)).toEqual(['FINALISED', 'PLANNING']);
  });

  it('has no history for no statuses', () => {
    expect(buildStatusHistory([])).toEqual([]);
  });
});

describe('OMS-REG-PRCM-02.3 Confirmed records the user who confirmed the tender', () => {
  it('carries the user for Confirmed only', () => {
    const entries = buildStatusHistory([
      {
        status: 'PLANNING',
        datetime: '2026-03-01T09:00:00Z',
        user: { username: 'creator' },
      },
      {
        status: 'CONFIRMED',
        datetime: '2026-03-02T10:00:00Z',
        user: { username: 'approver' },
      },
    ]);
    expect(entries.find(e => e.status === 'CONFIRMED')?.username).toBe(
      'approver'
    );
    expect(entries.find(e => e.status === 'PLANNING')).not.toHaveProperty(
      'username'
    );
  });
});

describe('status order', () => {
  it('holds the seven statuses in lifecycle order', () => {
    expect(TENDER_STATUSES).toHaveLength(7);
    expect(TENDER_STATUSES[0]).toBe('PLANNING');
    expect(TENDER_STATUSES[6]).toBe('FINALISED');
  });
});
