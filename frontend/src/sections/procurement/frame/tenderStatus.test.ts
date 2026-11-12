import { describe, expect, it } from 'vitest';
import { buildStatusHistory, TENDER_STATUSES } from './tenderStatus';

describe('OMS-REG-PRCM-02.10 reaching each status records when it was reached', () => {
  const entries = buildStatusHistory(
    [
      { status: 'PLANNING', datetime: '2026-03-01T09:00:00Z', user: null },
      { status: 'CONFIRMED', datetime: '2026-03-02T10:00:00Z', user: null },
      { status: 'ADVERTISED', datetime: '2026-03-03T11:00:00Z', user: null },
    ],
    'ADVERTISED'
  );

  it('lists every status in lifecycle order', () => {
    expect(entries.map(e => e.status)).toEqual(TENDER_STATUSES);
  });

  it('gives each status reached its date and time, and none to the rest', () => {
    expect(entries.map(e => e.datetime)).toEqual([
      '2026-03-01T09:00:00Z',
      '2026-03-02T10:00:00Z',
      '2026-03-03T11:00:00Z',
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('marks the tender status now as current', () => {
    expect(entries.filter(e => e.current).map(e => e.status)).toEqual([
      'ADVERTISED',
    ]);
  });

  it('leaves every status between Planning and Finalised without a time when finalised from Planning', () => {
    const entries = buildStatusHistory(
      [
        { status: 'PLANNING', datetime: '2026-03-01T09:00:00Z', user: null },
        { status: 'FINALISED', datetime: '2026-03-05T09:00:00Z', user: null },
      ],
      'FINALISED'
    );
    expect(entries.filter(e => e.datetime).map(e => e.status)).toEqual([
      'PLANNING',
      'FINALISED',
    ]);
    expect(entries.filter(e => e.current).map(e => e.status)).toEqual([
      'FINALISED',
    ]);
  });

  it('has no times for no statuses', () => {
    expect(buildStatusHistory([], 'PLANNING').filter(e => e.datetime)).toEqual(
      []
    );
  });
});

describe('OMS-REG-PRCM-02.3 Confirmed records the user who confirmed the tender', () => {
  it('carries the user for Confirmed only', () => {
    const entries = buildStatusHistory(
      [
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
      ],
      'CONFIRMED'
    );
    expect(entries.find(e => e.status === 'CONFIRMED')?.username).toBe(
      'approver'
    );
    expect(entries.find(e => e.status === 'PLANNING')).not.toHaveProperty(
      'username'
    );
  });

  it('has no time or user for Confirmed once the tender is returned to Planning', () => {
    const confirmed = buildStatusHistory(
      [{ status: 'PLANNING', datetime: '2026-03-01T09:00:00Z', user: null }],
      'PLANNING'
    ).find(e => e.status === 'CONFIRMED');
    expect(confirmed).not.toHaveProperty('datetime');
    expect(confirmed).not.toHaveProperty('username');
  });
});

describe('status order', () => {
  it('holds the seven statuses in lifecycle order', () => {
    expect(TENDER_STATUSES).toHaveLength(7);
    expect(TENDER_STATUSES[0]).toBe('PLANNING');
    expect(TENDER_STATUSES[6]).toBe('FINALISED');
  });
});
