import { describe, expect, it } from 'vitest';
import type { AllocateUnit, IssueWarning } from '../../../../domain/allocation';
import {
  activityMismatch,
  issueWarningMessages,
  shortfallTakesPlaceholder,
} from './allocationWarnings';

const short = { met: false, expiredIssuable: true };

describe('issueWarningMessages (OMS-REG-SMV-11.7/.11/.13)', () => {
  const units: AllocateUnit = { kind: 'units' };

  it('surfaces over-allocation as total-vs-requested (OMS-REG-SMV-11.11)', () => {
    const derived: IssueWarning[] = [{ kind: 'over-allocated', units: 5 }];
    expect(issueWarningMessages(derived, 10, units, short)).toEqual([
      { key: 'messages.over-allocated', quantity: 15, issueQuantity: 10 },
    ]);
  });

  it('expresses over-allocation in the entry lens — doses and packs, not the units behind them (#2067)', () => {
    // 101 doses at 10 doses/vial = 10.1 vials requested; whole packs of 1
    // allocate 11 vials = 110 doses.
    const derived: IssueWarning[] = [{ kind: 'over-allocated', units: 0.9 }];
    expect(
      issueWarningMessages(
        derived,
        10.1,
        { kind: 'doses', dosesPerUnit: 10 },
        short
      )
    ).toEqual([
      { key: 'messages.over-allocated', quantity: 110, issueQuantity: 101 },
    ]);
    // 6 units through packs of 4 → 8 units = 2 packs rather than 1.5.
    expect(
      issueWarningMessages(
        [{ kind: 'over-allocated', units: 2 }],
        6,
        { kind: 'packs', size: 4 },
        short
      )
    ).toEqual([
      { key: 'messages.over-allocated', quantity: 2, issueQuantity: 1.5 },
    ]);
  });

  it('reads the request as the Issue field shows it, without the round trip’s float dust', () => {
    // 182 doses at 3 doses/unit = 60.666666667 units, which × 3 is
    // 182.000000001; the allocation rounds up to 61 units = 183 doses.
    const requested = 60.666666667;
    const derived: IssueWarning[] = [
      { kind: 'over-allocated', units: 61 - requested },
    ];
    expect(
      issueWarningMessages(
        derived,
        requested,
        { kind: 'doses', dosesPerUnit: 3 },
        short
      )
    ).toEqual([
      { key: 'messages.over-allocated', quantity: 183, issueQuantity: 182 },
    ]);
  });

  it('reports each skipped category as its own sentence, on hold left to its badge (OMS-REG-SMV-11.7, #1168)', () => {
    const derived: IssueWarning[] = [
      {
        kind: 'skipped-barred',
        reasons: ['on-hold', 'expired', 'unusable-vvm', 'other-campaign'],
      },
    ];
    expect(issueWarningMessages(derived, 0, units, short)).toEqual([
      { key: 'messages.stock-expired', reason: 'expired' },
      { key: 'messages.stock-unusable-vvm', reason: 'unusable-vvm' },
      { key: 'messages.stock-other-activity', reason: 'other-campaign' },
    ]);
  });

  it('words the expired skip by outcome (OMS-REG-SMV-11.44)', () => {
    const derived: IssueWarning[] = [
      { kind: 'skipped-barred', reasons: ['expired'] },
    ];
    expect(
      issueWarningMessages(derived, 10, units, {
        met: true,
        expiredIssuable: true,
      })
    ).toEqual([{ key: 'messages.stock-expired-skipped', reason: 'expired' }]);
    expect(
      issueWarningMessages(derived, 10, units, {
        met: false,
        expiredIssuable: false,
      })
    ).toEqual([
      { key: 'messages.stock-expired-cannot-issue', reason: 'expired' },
    ]);
  });

  it('reports nothing for on-hold stock alone', () => {
    const derived: IssueWarning[] = [
      { kind: 'skipped-barred', reasons: ['on-hold'] },
    ];
    expect(issueWarningMessages(derived, 0, units, short)).toEqual([]);
  });

  // The editor derives a shortfall only past NEW (while NEW it is the
  // placeholder notice): it reports what WAS allocated, in the entry lens.
  it('reports a shortfall as the allocated total, in units (OMS-REG-SMV-11.13)', () => {
    const derived: IssueWarning[] = [{ kind: 'shortfall', units: 6 }];
    expect(issueWarningMessages(derived, 20, units, short)).toEqual([
      { key: 'warning.cannot-create-placeholder-units', allocatedQuantity: 14 },
    ]);
  });

  it('reports a shortfall in packs under the packs lens', () => {
    const derived: IssueWarning[] = [{ kind: 'shortfall', units: 40 }];
    expect(
      issueWarningMessages(derived, 100, { kind: 'packs', size: 10 }, short)
    ).toEqual([
      { key: 'warning.cannot-create-placeholder-packs', allocatedQuantity: 6 },
    ]);
  });

  it('reports a shortfall in doses under the doses lens', () => {
    const derived: IssueWarning[] = [{ kind: 'shortfall', units: 2 }];
    expect(
      issueWarningMessages(
        derived,
        5,
        { kind: 'doses', dosesPerUnit: 10 },
        short
      )
    ).toEqual([
      { key: 'warning.cannot-create-placeholder-doses', allocatedQuantity: 30 },
    ]);
  });

  it('combines over-allocation and skipped categories', () => {
    const derived: IssueWarning[] = [
      { kind: 'over-allocated', units: 2 },
      { kind: 'skipped-barred', reasons: ['expired'] },
    ];
    expect(issueWarningMessages(derived, 8, units, short)).toEqual([
      { key: 'messages.over-allocated', quantity: 10, issueQuantity: 8 },
      { key: 'messages.stock-expired', reason: 'expired' },
    ]);
  });

  it('produces no banners for an empty result', () => {
    expect(issueWarningMessages([], 5, units, short)).toEqual([]);
  });
});

describe('activityMismatch — issuing stock not held for the requested activity', () => {
  const batch = (numberOfPacks: number, campaignId?: string) => ({
    numberOfPacks,
    campaign: campaignId ? { id: campaignId } : null,
  });
  const measles = { id: 'c1', name: 'Measles 2026' };

  it('says nothing when the requisition asked for no activity', () => {
    expect(activityMismatch([batch(5, 'c2'), batch(3)], undefined)).toBe(
      undefined
    );
  });

  it('says nothing when every issued batch is held for it', () => {
    expect(activityMismatch([batch(5, 'c1'), batch(2, 'c1')], measles)).toBe(
      undefined
    );
  });

  it('counts a batch held for a DIFFERENT campaign', () => {
    expect(activityMismatch([batch(5, 'c2')], measles)).toEqual({
      activity: 'Measles 2026',
      batches: 1,
    });
  });

  // Routine stock is not campaign stock: the customer asked for one and would
  // be sent the other, which is exactly what the warning is for.
  it('counts a batch held for nothing in particular', () => {
    expect(activityMismatch([batch(5)], measles)).toEqual({
      activity: 'Measles 2026',
      batches: 1,
    });
  });

  it('ignores batches that are not being issued', () => {
    expect(activityMismatch([batch(0, 'c2'), batch(0)], measles)).toBe(
      undefined
    );
  });

  it('counts every offending issued batch, mixed with matching ones', () => {
    expect(
      activityMismatch(
        [batch(5, 'c1'), batch(2, 'c2'), batch(1), batch(0, 'c3')],
        measles
      )
    ).toEqual({ activity: 'Measles 2026', batches: 2 });
  });
});

describe('shortfallTakesPlaceholder (OMS-REG-DIST-03.53)', () => {
  it('lets an active item on a NEW shipment take a placeholder', () => {
    expect(shortfallTakesPlaceholder(true, true)).toBe(true);
  });

  it('gives an inactive item no placeholder, though it has stock', () => {
    expect(shortfallTakesPlaceholder(true, false)).toBe(false);
  });

  it('gives no placeholder past NEW', () => {
    expect(shortfallTakesPlaceholder(false, true)).toBe(false);
  });
});
