import { describe, expect, it } from 'vitest';
import { round9, type AllocationPreferences } from '@/domain/allocation';
import {
  addAmount,
  amountLimit,
  buildCards,
  canAddTyped,
  canSaveCount,
  correctedNext,
  correctionBatch,
  correctOffer,
  correctionPacks,
  correctionReason,
  countLens,
  countSame,
  countsInDoses,
  countTooLow,
  dispenseInput,
  dispenseOutcome,
  dispenseVisit,
  enteredUnits,
  fillableBatches,
  linePrice,
  medicinesFor,
  priceDiffers,
  priceOf,
  repricedLines,
  removeLine,
  setAmount,
  stockLine,
  shortLines,
  shownAmount,
  startsWithUnnamed,
  stockAtCheck,
  stockState,
  systemFigure,
  unitsIn,
  unitsListed,
  unnamedAfterDispense,
  unnamedStillChosen,
  unreadIds,
  visitWasSaved,
  wholeWithin,
  withItem,
  type CardItem,
  type CardPreferences,
  type DispenseCalls,
  type DispenseInput,
  type ListLine,
  type SaveReply,
  type VisitRecord,
} from './simpleDispensingLogic';
import type { SimpleDispenseResult } from './simpleDispense.generated';

const PREFS: AllocationPreferences = {
  expiredStockPreventIssue: false,
  expiredStockIssueThreshold: 0,
  manageVvmStatusForStock: false,
  sortByVvmStatusThenExpiry: false,
};
// Local midnight, so "today" is the 10th in whatever time zone the tests run.
const TODAY = new Date(2026, 10, 10);

type Batch = CardItem['availableBatches']['nodes'][number];
const batch = (id: string, over: Partial<Batch> = {}): Batch => ({
  id,
  availableNumberOfPacks: 10,
  packSize: 10,
  sellPricePerPack: 1,
  expiryDate: '2030-01-01',
  onHold: false,
  location: null,
  vvmStatus: null,
  ...over,
});

const item = (
  id: string,
  batches: Batch[] = [],
  defaultPricePerUnit: number | null = null
): CardItem => ({
  id,
  code: id.toUpperCase(),
  name: `Item ${id}`,
  unitName: 'Tablet',
  isVaccine: false,
  doses: 0,
  defaultPricePerUnit,
  availableBatches: { __typename: 'StockLineConnector', nodes: batches },
});

describe('buildCards', () => {
  it('OMS-REG-DIS-12.4: one card per common medicine, in the order the store set them', () => {
    const cards = buildCards(
      [
        { itemId: 'b', amounts: [10] },
        { itemId: 'a', amounts: [] },
      ],
      // The query returns items in its own order, not the store's.
      [item('a'), item('b')],
      PREFS,
      TODAY
    );
    expect(cards.map(card => card.item.id)).toEqual(['b', 'a']);
  });

  it('OMS-REG-DIS-12.5: a common medicine whose item did not come back gets no card', () => {
    const cards = buildCards(
      [
        { itemId: 'gone', amounts: [10] },
        { itemId: 'a', amounts: [5] },
      ],
      [item('a')],
      PREFS,
      TODAY
    );
    expect(cards.map(card => card.item.id)).toEqual(['a']);
  });

  it('counts only the stock dispensing may take', () => {
    const [card] = buildCards(
      [{ itemId: 'a', amounts: [10] }],
      [
        item('a', [
          batch('good', { availableNumberOfPacks: 2, packSize: 100 }),
          batch('half', { availableNumberOfPacks: 0.5, packSize: 10 }),
          batch('held', { onHold: true }),
        ]),
      ],
      PREFS,
      TODAY
    );
    expect(card?.stock).toBe(205);
  });

  it("carries each item's default price list price, and null for an item on none", () => {
    const cards = buildCards(
      [
        { itemId: 'listed', amounts: [] },
        { itemId: 'plain', amounts: [] },
      ],
      [item('listed', [], 2.5), item('plain')],
      PREFS,
      TODAY
    );
    expect(cards.map(card => card.defaultPricePerUnit)).toEqual([2.5, null]);
  });
});

describe('medicinesFor', () => {
  it('OMS-REG-DIS-12.84: a medicine from the search has no usual amounts, and a common one keeps its own', () => {
    expect(
      medicinesFor(['searched', 'common'], [{ itemId: 'common', amounts: [5] }])
    ).toEqual([
      { itemId: 'searched', amounts: [] },
      { itemId: 'common', amounts: [5] },
    ]);
  });
});

describe('unreadIds', () => {
  it('OMS-REG-DIS-12.192, .194: a failed read leaves unread only the medicines the last read did not return', () => {
    expect(unreadIds(['added', 'chosen'], [item('added')])).toEqual(['chosen']);
  });

  it('OMS-REG-DIS-12.190: with no read gone through yet, the medicine chosen is unread', () => {
    expect(unreadIds(['chosen'], undefined)).toEqual(['chosen']);
  });

  it('OMS-REG-DIS-12.193: a failed read again of medicines already read leaves none unread', () => {
    expect(unreadIds(['added'], [item('added'), item('older')])).toEqual([]);
  });
});

describe('fillableBatches', () => {
  it('OMS-REG-DIS-12.34: stock on hold, in a held location or expired is not available', () => {
    const batches = fillableBatches(
      item('a', [
        batch('held', { onHold: true }),
        batch('held-location', { location: { onHold: true } }),
        batch('expired', { expiryDate: '2026-01-01' }),
        batch('good'),
      ]),
      PREFS,
      TODAY
    );
    expect(batches.map(b => b.id)).toEqual(['good']);
  });

  it('takes the earliest expiry first', () => {
    const batches = fillableBatches(
      item('a', [
        batch('later', { expiryDate: '2029-01-01' }),
        batch('sooner', { expiryDate: '2027-01-01' }),
      ]),
      PREFS,
      TODAY
    );
    expect(batches.map(b => b.id)).toEqual(['sooner', 'later']);
  });

  it('leaves out batches with nothing available', () => {
    expect(
      unitsIn(
        fillableBatches(
          item('a', [batch('empty', { availableNumberOfPacks: 0 })]),
          PREFS,
          TODAY
        )
      )
    ).toBe(0);
  });

  it('puts a batch with no expiry date last', () => {
    const batches = fillableBatches(
      item('a', [
        batch('no-expiry', { expiryDate: null }),
        batch('dated', { expiryDate: '2029-01-01' }),
      ]),
      PREFS,
      TODAY
    );
    expect(batches.map(b => b.id)).toEqual(['dated', 'no-expiry']);
  });

  it('keeps the order the server gave for batches that expire on the same day', () => {
    const batches = fillableBatches(
      item('a', [
        batch('first', { expiryDate: '2029-01-01' }),
        batch('second', { expiryDate: '2029-01-01' }),
      ]),
      PREFS,
      TODAY
    );
    expect(batches.map(b => b.id)).toEqual(['first', 'second']);
  });

  it('counts a batch that expires today as not yet expired', () => {
    const batches = fillableBatches(
      item('a', [batch('today', { expiryDate: '2026-11-10' })]),
      PREFS,
      TODAY
    );
    expect(batches.map(b => b.id)).toEqual(['today']);
  });

  it('leaves out a batch inside the prevent-issue-of-expired-stock window', () => {
    const batches = fillableBatches(
      item('a', [
        batch('soon', { expiryDate: '2026-11-20' }),
        batch('later', { expiryDate: '2027-06-01' }),
      ]),
      {
        ...PREFS,
        expiredStockPreventIssue: true,
        expiredStockIssueThreshold: 30,
      },
      TODAY
    );
    expect(batches.map(b => b.id)).toEqual(['later']);
  });

  it('OMS-REG-DIS-12.198: leaves out a batch whose VVM status is unusable', () => {
    const batches = fillableBatches(
      item('a', [
        batch('unusable', { vvmStatus: { unusable: true, priority: 3 } }),
        batch('usable', { vvmStatus: { unusable: false, priority: 1 } }),
      ]),
      PREFS,
      TODAY
    );
    expect(batches.map(b => b.id)).toEqual(['usable']);
  });

  it('OMS-REG-DIS-12.196: under sort by VVM status then expiry, takes the better VVM status first', () => {
    const batches = fillableBatches(
      item('a', [
        batch('sooner-worse', {
          expiryDate: '2027-01-01',
          vvmStatus: { unusable: false, priority: 2 },
        }),
        batch('later-better', {
          expiryDate: '2029-01-01',
          vvmStatus: { unusable: false, priority: 1 },
        }),
      ]),
      { ...PREFS, sortByVvmStatusThenExpiry: true },
      TODAY
    );
    expect(batches.map(b => b.id)).toEqual(['later-better', 'sooner-worse']);
  });

  it('counts units across fractional pack sizes without float dust', () => {
    expect(
      unitsIn(
        fillableBatches(
          item('a', [
            batch('a1', { availableNumberOfPacks: 0.29, packSize: 100 }),
            batch('a2', { availableNumberOfPacks: 4, packSize: 2.5 }),
          ]),
          PREFS,
          TODAY
        )
      )
    ).toBe(39);
  });
});

describe('priceOf', () => {
  it('OMS-REG-DIS-12.26: prices the batches first expiry first, each at its own sell price', () => {
    const batches = fillableBatches(
      item('a', [
        // 10 units at 2 per pack of 10 expire later; 5 at 3 per pack of 5
        // expire first, so they go first.
        batch('later', {
          availableNumberOfPacks: 1,
          packSize: 10,
          sellPricePerPack: 2,
          expiryDate: '2029-01-01',
        }),
        batch('sooner', {
          availableNumberOfPacks: 1,
          packSize: 5,
          sellPricePerPack: 3,
          expiryDate: '2027-01-01',
        }),
      ]),
      PREFS,
      TODAY
    );
    // 5 from "sooner" (one pack, 3) + 5 from "later" (half a pack, 1).
    expect(priceOf(batches, 10)).toBeCloseTo(4);
  });

  it('prices an amount that spans three batches', () => {
    const batches = fillableBatches(
      item('a', [
        batch('third', {
          availableNumberOfPacks: 1,
          packSize: 10,
          sellPricePerPack: 4,
          expiryDate: '2029-01-01',
        }),
        batch('first', {
          availableNumberOfPacks: 1,
          packSize: 10,
          sellPricePerPack: 1,
          expiryDate: '2027-01-01',
        }),
        batch('second', {
          availableNumberOfPacks: 1,
          packSize: 10,
          sellPricePerPack: 2,
          expiryDate: '2028-01-01',
        }),
      ]),
      PREFS,
      TODAY
    );
    // 10 at 1 + 10 at 2 + half a pack at 4.
    expect(priceOf(batches, 25)).toBeCloseTo(5);
  });

  it("prices part of a pack when the pack size doesn't divide the amount", () => {
    const batches = fillableBatches(
      item('a', [
        batch('fours', {
          availableNumberOfPacks: 5,
          packSize: 4,
          sellPricePerPack: 3,
        }),
      ]),
      PREFS,
      TODAY
    );
    // 6 units is one and a half packs of 4, at 3 a pack.
    expect(priceOf(batches, 6)).toBeCloseTo(4.5);
  });

  it('OMS-REG-DIS-12.140: an item on the default price list costs its default price for every unit, whatever its batches cost', () => {
    const batches = fillableBatches(
      item('a', [
        batch('later', {
          availableNumberOfPacks: 1,
          packSize: 10,
          sellPricePerPack: 2,
          expiryDate: '2029-01-01',
        }),
        batch('sooner', {
          availableNumberOfPacks: 1,
          packSize: 5,
          sellPricePerPack: 3,
          expiryDate: '2027-01-01',
        }),
      ]),
      PREFS,
      TODAY
    );
    // 12 units at 2.5, not the batches' 3 + 1.4.
    expect(priceOf(batches, 12, 2.5)).toBeCloseTo(30);
    // A default price of zero is a price: the line is free.
    expect(priceOf(batches, 12, 0)).toBe(0);
  });

  it("OMS-REG-DIS-12.141: matches what the server charges for the lines Dispense saves, a pack size that doesn't divide the amount among them", () => {
    const [card] = buildCards(
      [{ itemId: 'a', amounts: [] }],
      [
        item(
          'a',
          [
            batch('fours', {
              availableNumberOfPacks: 1,
              packSize: 4,
              sellPricePerPack: 3,
              expiryDate: '2027-01-01',
            }),
            batch('tens', {
              availableNumberOfPacks: 2,
              packSize: 10,
              sellPricePerPack: 7,
              expiryDate: '2028-01-01',
            }),
          ],
          0.35
        ),
      ],
      PREFS,
      TODAY
    );
    if (!card) throw new Error('no card');
    const units = 9;
    const input = dispenseInput(
      'rx',
      'pat',
      [{ itemId: 'a', units }],
      [card],
      () => 'line'
    );
    // The server prices a pack at the default price x the batch's pack size
    // (calculate_sell_price), and a line at that x its packs: 4 units from
    // the fours (one pack) and 5 from the tens (half a pack).
    const packSizeOf = (id: string) =>
      card.batches.find(b => b.id === id)?.packSize ?? 0;
    const charged = input.insertPrescriptionLines.reduce(
      (sum, line) =>
        sum + 0.35 * packSizeOf(line.stockLineId) * line.numberOfPacks,
      0
    );
    expect(input.insertPrescriptionLines.map(l => l.numberOfPacks)).toEqual([
      1, 0.5,
    ]);
    expect(priceOf(card.batches, units, card.defaultPricePerUnit)).toBeCloseTo(
      charged,
      9
    );
  });
});

describe('priceOf, for a line left short', () => {
  it("OMS-REG-DIS-12.106: units beyond what the batches hold cost the last batch's price per unit", () => {
    const batches = fillableBatches(
      item('a', [
        batch('only', {
          availableNumberOfPacks: 1,
          packSize: 5,
          sellPricePerPack: 10,
          expiryDate: '2030-01-01',
        }),
      ]),
      PREFS,
      TODAY
    );
    // 5 units from the batch (one pack, 10), and 1 more at 10 / 5 = 2.
    expect(priceOf(batches, 6)).toBeCloseTo(12);
  });

  it('OMS-REG-DIS-12.106: with a default price, the units beyond the batches cost the default price too', () => {
    const batches = fillableBatches(
      item('a', [
        batch('only', {
          availableNumberOfPacks: 1,
          packSize: 5,
          sellPricePerPack: 10,
          expiryDate: '2030-01-01',
        }),
      ]),
      PREFS,
      TODAY
    );
    // 5 units from the batch and 1 beyond it, every one at 0.5.
    expect(priceOf(batches, 6, 0.5)).toBeCloseTo(3);
    // None left at all: the line still costs its units at the default.
    expect(priceOf([], 6, 0.5)).toBeCloseTo(3);
  });

  it('with no batches left and no default price, a line costs nothing', () => {
    expect(priceOf([], 6)).toBe(0);
  });
});

describe('the list', () => {
  it('OMS-REG-DIS-12.24: a press starts a line for the medicine', () => {
    expect(addAmount([], 'a', 10, 100)).toEqual([{ itemId: 'a', units: 10 }]);
  });

  it('OMS-REG-DIS-12.25: a press for a medicine already on the list adds to its line', () => {
    const lines: ListLine[] = [
      { itemId: 'a', units: 20 },
      { itemId: 'b', units: 5 },
    ];
    expect(addAmount(lines, 'a', 20, 100)).toEqual([
      { itemId: 'a', units: 40 },
      { itemId: 'b', units: 5 },
    ]);
  });

  it('a press past what the card has leaves the list as it was', () => {
    const lines: ListLine[] = [{ itemId: 'a', units: 90 }];
    expect(addAmount(lines, 'a', 20, 100)).toEqual(lines);
  });

  it('a press of zero or less leaves the list as it was', () => {
    const lines: ListLine[] = [{ itemId: 'a', units: 10 }];
    expect(addAmount(lines, 'a', 0, 100)).toEqual(lines);
    expect(addAmount(lines, 'a', -5, 100)).toEqual(lines);
    expect(addAmount([], 'b', 0, 100)).toEqual([]);
  });

  it('OMS-REG-DIS-12.105: a press on a line whose typed amount stopped at the stock drops its message', () => {
    expect(
      addAmount([{ itemId: 'a', units: 10, capped: true }], 'a', 5, 100)
    ).toEqual([{ itemId: 'a', units: 15 }]);
  });

  it('a press that brings the line to exactly what the card has is taken, without float dust', () => {
    expect(addAmount([{ itemId: 'a', units: 0.1 }], 'a', 0.2, 0.3)).toEqual([
      { itemId: 'a', units: 0.3 },
    ]);
  });

  it('OMS-REG-DIS-12.29, .104: an amount above what is available stops at it, and the line says so', () => {
    expect(setAmount([{ itemId: 'a', units: 10 }], 'a', 500, 120)).toEqual([
      { itemId: 'a', units: 120, capped: true },
    ]);
  });

  it('OMS-REG-DIS-12.105: an amount within the stock drops the stopped-at-stock message', () => {
    expect(
      setAmount([{ itemId: 'a', units: 120, capped: true }], 'a', 50, 120)
    ).toEqual([{ itemId: 'a', units: 50 }]);
    // Exactly the stock is within it.
    expect(
      setAmount([{ itemId: 'a', units: 120, capped: true }], 'a', 120, 120)
    ).toEqual([{ itemId: 'a', units: 120 }]);
  });

  it('OMS-REG-DIS-12.90: with none left, a typed amount leaves the line as it was: it can only be removed', () => {
    const lines: ListLine[] = [{ itemId: 'a', units: 6 }];
    expect(setAmount(lines, 'a', 3, 0)).toEqual(lines);
  });

  it('OMS-REG-DIS-12.58, .100: giving what there is brings a short line within the stock', () => {
    const given = setAmount([{ itemId: 'a', units: 6 }], 'a', 4, 4);
    expect(given).toEqual([{ itemId: 'a', units: 4 }]);
    expect(shortLines(given, () => 4)).toEqual([]);
  });

  it('an amount of zero, or none, leaves the line as it was', () => {
    const lines: ListLine[] = [{ itemId: 'a', units: 10 }];
    expect(setAmount(lines, 'a', 0, 100)).toEqual(lines);
    expect(setAmount(lines, 'a', -3, 100)).toEqual(lines);
    expect(setAmount(lines, 'a', undefined, 100)).toEqual(lines);
  });

  it('OMS-REG-DIS-12.30: removing a line takes its medicine off the list', () => {
    expect(
      removeLine(
        [
          { itemId: 'a', units: 10 },
          { itemId: 'b', units: 5 },
        ],
        'a'
      )
    ).toEqual([{ itemId: 'b', units: 5 }]);
  });
});

describe('the amount box', () => {
  it('OMS-REG-DIS-12.78: an amount above what is available cannot be added', () => {
    expect(canAddTyped(29, 28)).toBe(false);
    expect(canAddTyped(28, 28)).toBe(true);
  });

  it('OMS-REG-DIS-12.79: nothing typed, or zero, cannot be added', () => {
    expect(canAddTyped(undefined, 28)).toBe(false);
    expect(canAddTyped(0, 28)).toBe(false);
  });

  it('OMS-REG-DIS-12.86: with none available, nothing can be added', () => {
    expect(canAddTyped(1, 0)).toBe(false);
  });

  it('OMS-REG-DIS-12.78: with nothing on the list, the limit is the stock and none is selected', () => {
    expect(amountLimit(28, 28)).toEqual({ stock: 28, selected: 0, upTo: 28 });
  });

  it('OMS-REG-DIS-12.113: with some on the list, says what is selected and what can still be added', () => {
    expect(amountLimit(28, 16)).toEqual({ stock: 28, selected: 12, upTo: 16 });
    // Without float dust: 0.3 of 0.9 leaves 0.6, not 0.6000000000000001.
    expect(amountLimit(0.9, 0.6).selected).toBe(0.3);
  });
});

describe('stockState', () => {
  it('OMS-REG-DIS-12.12: none available is out', () => {
    expect(stockState(0, [10, 20])).toBe('out');
  });

  it('OMS-REG-DIS-12.10: some, but less than twice the largest usual amount, is low', () => {
    expect(stockState(39, [10, 20])).toBe('low');
    expect(stockState(1, [10, 20])).toBe('low');
  });

  it('OMS-REG-DIS-12.11: at least twice the largest usual amount is plenty', () => {
    expect(stockState(40, [10, 20])).toBe('plenty');
  });

  it('with no usual amounts, is low below two units', () => {
    expect(stockState(1, [])).toBe('low');
    expect(stockState(2, [])).toBe('plenty');
  });
});

describe('stockLine', () => {
  it('OMS-REG-DIS-12.11: plenty shows how much is left', () => {
    expect(stockLine(40, [10, 20], false)).toBe('left');
  });

  it('OMS-REG-DIS-12.10/.12: low and out show their warnings', () => {
    expect(stockLine(39, [10, 20], false)).toBe('low');
    expect(stockLine(0, [10, 20], false)).toBe('out');
  });

  it('OMS-REG-DIS-12.110: on a phone, plenty shows nothing', () => {
    expect(stockLine(40, [10, 20], true)).toBeUndefined();
  });

  it('OMS-REG-DIS-12.111: on a phone, low and out still show', () => {
    expect(stockLine(39, [10, 20], true)).toBe('low');
    expect(stockLine(0, [10, 20], true)).toBe('out');
  });
});

describe('dispensing the visit', () => {
  const cardsFor = (...items: CardItem[]) =>
    buildCards(
      items.map(i => ({ itemId: i.id, amounts: [] })),
      items,
      PREFS,
      TODAY
    );

  it('OMS-REG-DIS-12.57, .59: finds the lines the stock can no longer cover, and leaves their amounts alone', () => {
    const before = cardsFor(item('gone', [batch('g1')]));
    const listed: ListLine[] = [
      { itemId: 'a', units: 30 },
      { itemId: 'b', units: 30 },
      { itemId: 'gone', units: 5 },
    ];
    const checked = stockAtCheck(
      listed,
      cardsFor(
        item('a', [batch('a1', { availableNumberOfPacks: 2, packSize: 10 })]),
        item('b', [batch('b1', { availableNumberOfPacks: 5, packSize: 10 })])
      ),
      id => before.find(card => card.item.id === id)
    );
    const stockOf = (id: string) =>
      checked.find(card => card.item.id === id)?.stock ?? 0;
    expect(checked.map(card => [card.item.id, card.stock])).toEqual([
      ['a', 20],
      ['b', 50],
      // No longer returned: the store can't dispense it, so none available.
      ['gone', 0],
    ]);
    expect(shortLines(listed, stockOf)).toEqual([
      { itemId: 'a', units: 30 },
      { itemId: 'gone', units: 5 },
    ]);
  });

  it('a medicine the check no longer returns, and that never had a card, is left out', () => {
    expect(
      stockAtCheck([{ itemId: 'x', units: 1 }], [], () => undefined)
    ).toEqual([]);
  });

  it('OMS-REG-DIS-12.51-.53: saves one record, a line per batch first expiry first, and saves it as Picked', () => {
    const cards = cardsFor(
      item('a', [
        batch('later', {
          availableNumberOfPacks: 10,
          packSize: 10,
          expiryDate: '2029-01-01',
        }),
        batch('sooner', {
          availableNumberOfPacks: 1,
          packSize: 10,
          expiryDate: '2027-01-01',
        }),
      ])
    );
    let n = 0;
    const input = dispenseInput(
      'rx',
      'patient',
      [{ itemId: 'a', units: 15 }],
      cards,
      () => `line-${++n}`
    );
    expect(input.insertPrescriptions).toEqual([
      { id: 'rx', patientId: 'patient' },
    ]);
    expect(input.insertPrescriptionLines).toEqual([
      {
        id: 'line-1',
        invoiceId: 'rx',
        stockLineId: 'sooner',
        numberOfPacks: 1,
      },
      {
        id: 'line-2',
        invoiceId: 'rx',
        stockLineId: 'later',
        numberOfPacks: 0.5,
      },
    ]);
    expect(input.updatePrescriptions).toEqual([{ id: 'rx', status: 'PICKED' }]);
    expect(input.continueOnError).toBe(false);
  });

  it('OMS-REG-DIS-12.51: saves every medicine on the list, each from its own batches', () => {
    const cards = cardsFor(
      item('a', [batch('a1', { availableNumberOfPacks: 5, packSize: 10 })]),
      item('b', [batch('b1', { availableNumberOfPacks: 5, packSize: 10 })])
    );
    let n = 0;
    const input = dispenseInput(
      'rx',
      'patient',
      [
        { itemId: 'a', units: 20 },
        { itemId: 'b', units: 5 },
      ],
      cards,
      () => `line-${++n}`
    );
    expect(
      input.insertPrescriptionLines.map(line => [
        line.stockLineId,
        line.numberOfPacks,
      ])
    ).toEqual([
      ['a1', 2],
      ['b1', 0.5],
    ]);
  });

  it('OMS-REG-DIS-12.415: saves each charge as a service line before the move to Picked', () => {
    const cards = cardsFor(
      item('a', [batch('a1', { availableNumberOfPacks: 5, packSize: 10 })])
    );
    let n = 0;
    const input = dispenseInput(
      'rx',
      'patient',
      [{ itemId: 'a', units: 10 }],
      cards,
      () => `line-${++n}`,
      [{ itemId: 'fee', name: 'Outpatient fee', price: 5000 }]
    );
    expect(input.insertPrescriptionServiceLines).toEqual([
      {
        id: 'line-2',
        invoiceId: 'rx',
        itemId: 'fee',
        name: 'Outpatient fee',
        totalBeforeTax: 5000,
      },
    ]);
    expect(
      dispenseInput('rx', 'patient', [], cards, () => 'x')
        .insertPrescriptionServiceLines
    ).toEqual([]);
  });

  it('never saves more than the batches hold', () => {
    const cards = cardsFor(
      item('a', [batch('a1', { availableNumberOfPacks: 1, packSize: 10 })])
    );
    const input = dispenseInput(
      'rx',
      'patient',
      [{ itemId: 'a', units: 50 }],
      cards,
      () => 'line'
    );
    expect(input.insertPrescriptionLines.map(l => l.numberOfPacks)).toEqual([
      1,
    ]);
  });
});

describe('dispenseOutcome', () => {
  type Result = SimpleDispenseResult['batchPrescription'];
  const saved = (lines = 2): Result => ({
    insertPrescriptions: [
      { id: 'rx', response: { __typename: 'InvoiceNode' } },
    ],
    insertPrescriptionServiceLines: null,
    insertPrescriptionLines: Array.from({ length: lines }, (_, i) => ({
      id: `l${i}`,
      response: { __typename: 'InvoiceLineNode', id: `l${i}` },
    })),
    updatePrescriptions: [
      { id: 'rx', response: { __typename: 'InvoiceNode' } },
    ],
  });

  it('OMS-REG-DIS-12.51: everything came back saved', () => {
    expect(dispenseOutcome(saved(), 2)).toBe('saved');
  });

  it('OMS-REG-DIS-12.89: a batch refusing its line is worth checking again', () => {
    const result = saved();
    result.insertPrescriptionLines = [
      {
        id: 'l0',
        response: {
          __typename: 'InsertPrescriptionLineError',
          error: {
            __typename: 'NotEnoughStockForReduction',
            description: 'Not enough stock',
          },
        },
      },
    ];
    expect(dispenseOutcome(result, 2)).toBe('line-refused');
  });

  it('OMS-REG-DIS-12.93: a refused move to Picked is not saved', () => {
    const result = saved();
    result.updatePrescriptions = [
      { id: 'rx', response: { __typename: 'UpdatePrescriptionError' } },
    ];
    expect(dispenseOutcome(result, 2)).toBe('refused');
    result.updatePrescriptions = [
      { id: 'rx', response: { __typename: 'NodeError' } },
    ];
    expect(dispenseOutcome(result, 2)).toBe('refused');
  });

  it('OMS-REG-DIS-12.93: a part missing from the reply is not saved', () => {
    expect(dispenseOutcome({ ...saved(), updatePrescriptions: null }, 2)).toBe(
      'refused'
    );
    expect(dispenseOutcome({ ...saved(), insertPrescriptions: null }, 2)).toBe(
      'refused'
    );
    expect(dispenseOutcome(saved(1), 2)).toBe('refused');
  });

  it('a save with no lines is never saved', () => {
    expect(dispenseOutcome(saved(0), 0)).toBe('refused');
  });

  it('OMS-REG-DIS-12.415, .416: is saved only once every charge comes back saved', () => {
    expect(dispenseOutcome(saved(), 2, 1)).toBe('refused');
    expect(
      dispenseOutcome(
        {
          ...saved(),
          insertPrescriptionServiceLines: [
            { id: 's', response: { __typename: 'InvoiceLineNode' } },
          ],
        },
        2,
        1
      )
    ).toBe('saved');
    expect(
      dispenseOutcome(
        {
          ...saved(),
          insertPrescriptionServiceLines: [
            {
              id: 's',
              response: { __typename: 'InsertPrescriptionServiceLineError' },
            },
          ],
        },
        2,
        1
      )
    ).toBe('refused');
  });
});

describe('dispenseVisit', () => {
  const WHO = { id: 'p1', name: 'First' };
  const OTHER = { id: 'p2', name: 'Second' };
  const LIST: ListLine[] = [{ itemId: 'a', units: 5 }];
  const cardWith = (units: number) =>
    buildCards(
      [{ itemId: 'a', amounts: [] }],
      [
        item('a', [
          batch('a1', { availableNumberOfPacks: units, packSize: 1 }),
        ]),
      ],
      PREFS,
      TODAY
    );

  /**
   * A server holding `stock` units of one medicine. A save can be held back
   * on the way: its reply is lost, and it lands when `land()` is called.
   */
  const server = (stock = 10) => {
    const state = {
      stock,
      saved: new Set<string>(),
      saves: [] as string[],
      looks: 0,
      land: () => {},
    };
    const arrive = (input: DispenseInput): SaveReply => {
      const id = input.insertPrescriptions[0]?.id ?? '';
      // A second record with the same id is a plain GraphQL error.
      if (state.saved.has(id)) return { kind: 'reply', outcome: 'refused' };
      const units = input.insertPrescriptionLines.reduce(
        (sum, l) => sum + l.numberOfPacks,
        0
      );
      if (units > state.stock)
        return { kind: 'reply', outcome: 'line-refused' };
      state.stock -= units;
      state.saved.add(id);
      return { kind: 'reply', outcome: 'saved' };
    };
    const send = (input: DispenseInput): SaveReply => {
      state.saves.push(input.insertPrescriptions[0]?.id ?? '');
      return arrive(input);
    };
    let n = 0;
    const calls = (over: Partial<DispenseCalls> = {}): DispenseCalls => ({
      look: async id => {
        state.looks++;
        return state.saved.has(id);
      },
      check: async () => cardWith(state.stock),
      save: async input => send(input),
      before: () => undefined,
      newId: () => `id-${++n}`,
      ...over,
    });
    const heldBack: DispenseCalls['save'] = async input => {
      state.saves.push(input.insertPrescriptions[0]?.id ?? '');
      state.land = () => void arrive(input);
      return { kind: 'lost' };
    };
    return { state, calls, send, heldBack };
  };

  it('OMS-REG-DIS-12.51: saves the visit once when everything is there', async () => {
    const { state, calls } = server();
    expect(await dispenseVisit({}, WHO, LIST, calls())).toEqual({
      kind: 'saved',
      patient: WHO,
    });
    expect(state.saves).toEqual(['id-1']);
    expect(state.looks).toBe(0);
  });

  it('OMS-REG-DIS-12.92: a lost reply with nothing saved is unsure, and marks the id as possibly saved', async () => {
    const { state, calls, heldBack } = server();
    const visit: { current?: VisitRecord } = {};
    expect(
      await dispenseVisit(visit, WHO, LIST, calls({ save: heldBack }))
    ).toEqual({ kind: 'unsure' });
    expect(visit.current).toEqual({ id: 'id-1', sentFor: WHO });
    expect(state.looks).toBe(1);
  });

  it('OMS-REG-DIS-12.97: a lost reply whose save went through is saved, without saving again', async () => {
    const { state, calls, send } = server();
    const lostReply: DispenseCalls['save'] = async input => {
      send(input);
      return { kind: 'lost' };
    };
    expect(
      await dispenseVisit({}, WHO, LIST, calls({ save: lostReply }))
    ).toEqual({ kind: 'saved', patient: WHO });
    expect(state.saves).toEqual(['id-1']);
  });

  it('OMS-REG-DIS-12.150: a lost save landing between the look and the check is finished, not shown short', async () => {
    const { state, calls, heldBack } = server(5);
    const visit: { current?: VisitRecord } = {};
    await dispenseVisit(visit, WHO, LIST, calls({ save: heldBack }));
    // Dispense again: the look finds nothing, then the lost save lands, so
    // the check finds the visit's own stock gone.
    const landsFirst = calls({
      check: async listed => {
        state.land();
        return calls().check(listed);
      },
    });
    expect(await dispenseVisit(visit, WHO, LIST, landsFirst)).toEqual({
      kind: 'saved',
      patient: WHO,
    });
    expect(state.saves).toEqual(['id-1']);
    expect([...state.saved]).toEqual(['id-1']);
  });

  it('OMS-REG-DIS-12.98: a lost save landing while saving again is found after the refusal', async () => {
    const { state, calls, heldBack } = server();
    const visit: { current?: VisitRecord } = {};
    await dispenseVisit(visit, WHO, LIST, calls({ save: heldBack }));
    const landsFirst = calls({
      save: async input => {
        state.land();
        return calls().save(input);
      },
    });
    expect(await dispenseVisit(visit, WHO, LIST, landsFirst)).toEqual({
      kind: 'saved',
      patient: WHO,
    });
    expect([...state.saved]).toEqual(['id-1']);
  });

  it('OMS-REG-DIS-12.150: after a lost reply, a short line then a refused save still look, so the visit is neither failed nor saved twice', async () => {
    const { state, calls, heldBack } = server(5);
    const visit: { current?: VisitRecord } = {};
    await dispenseVisit(visit, WHO, LIST, calls({ save: heldBack }));
    // Someone else takes 2 before Dispense again: genuinely short.
    state.stock = 3;
    expect((await dispenseVisit(visit, WHO, LIST, calls())).kind).toBe(
      'stopped'
    );
    // Staff give what there is. More stock arrives, and the lost save lands
    // just before this save, which the server refuses as a second record.
    state.stock = 8;
    const landsFirst = calls({
      save: async input => {
        state.land();
        return calls().save(input);
      },
    });
    expect(
      await dispenseVisit(visit, WHO, [{ itemId: 'a', units: 3 }], landsFirst)
    ).toEqual({ kind: 'saved', patient: WHO });
    expect([...state.saved]).toEqual(['id-1']);
  });

  it('OMS-REG-DIS-12.155: a visit found saved after someone else was chosen is saved for the person it was sent for', async () => {
    const { state, calls, heldBack } = server();
    const visit: { current?: VisitRecord } = {};
    await dispenseVisit(visit, WHO, LIST, calls({ save: heldBack }));
    state.land();
    expect(await dispenseVisit(visit, OTHER, LIST, calls())).toEqual({
      kind: 'saved',
      patient: WHO,
    });
  });

  it('OMS-REG-DIS-12.153: a check that fails after a lost reply looks again, and holds the visit when it cannot', async () => {
    const { calls, heldBack } = server();
    const visit: { current?: VisitRecord } = {};
    await dispenseVisit(visit, WHO, LIST, calls({ save: heldBack }));
    // Nothing can be read: unsure.
    expect(
      await dispenseVisit(
        visit,
        WHO,
        LIST,
        calls({ check: async () => undefined, look: async () => undefined })
      )
    ).toEqual({ kind: 'unsure' });
    // The look works but the check doesn't: nothing saved yet, and the id
    // stays marked for the next try.
    expect(
      await dispenseVisit(
        visit,
        WHO,
        LIST,
        calls({ check: async () => undefined })
      )
    ).toEqual({ kind: 'failed' });
    expect(visit.current?.sentFor).toEqual(WHO);
  });

  it('OMS-REG-DIS-12.153: a check that fails with no save sent fails without looking', async () => {
    const { state, calls } = server();
    expect(
      await dispenseVisit(
        {},
        WHO,
        LIST,
        calls({ check: async () => undefined })
      )
    ).toEqual({ kind: 'failed' });
    expect(state.looks).toBe(0);
    expect(state.saves).toEqual([]);
  });

  it('OMS-REG-DIS-12.93, .96: a definite refusal of the only save fails without looking, and leaves the id unmarked', async () => {
    const { state, calls } = server();
    const visit: { current?: VisitRecord } = {};
    const refused = await dispenseVisit(
      visit,
      WHO,
      LIST,
      calls({
        save: async () => ({ kind: 'reply', outcome: 'refused', missing: [] }),
      })
    );
    expect(refused).toMatchObject({ kind: 'failed', missing: [] });
    expect(state.looks).toBe(0);
    expect(visit.current).toEqual({ id: 'id-1' });
  });

  it('OMS-REG-DIS-12.89: a line refused at the save checks again once, with the same id, then fails', async () => {
    const { state, calls } = server();
    let checks = 0;
    const end = await dispenseVisit(
      {},
      WHO,
      LIST,
      calls({
        check: async listed => {
          checks++;
          return calls().check(listed);
        },
        save: async input => {
          state.saves.push(input.insertPrescriptions[0]?.id ?? '');
          return { kind: 'reply', outcome: 'line-refused' };
        },
      })
    );
    expect(end.kind).toBe('failed');
    expect(checks).toBe(2);
    expect(state.saves).toEqual(['id-1', 'id-1']);
  });

  it('never sends a save with no lines', async () => {
    const { state, calls } = server();
    const end = await dispenseVisit(
      {},
      WHO,
      [{ itemId: 'a', units: 0 }],
      calls()
    );
    expect(end.kind).toBe('failed');
    expect(state.saves).toEqual([]);
  });
});

describe('visitWasSaved', () => {
  it('OMS-REG-DIS-12.92: a visit whose record exists past New was saved, even if it has moved on since', () => {
    for (const status of ['PICKED', 'VERIFIED', 'CANCELLED'] as const)
      expect(
        visitWasSaved({ __typename: 'InvoiceNode', id: 'rx', status })
      ).toBe(true);
    expect(
      visitWasSaved({ __typename: 'InvoiceNode', id: 'rx', status: 'NEW' })
    ).toBe(false);
  });

  it('OMS-REG-DIS-12.92: a visit with no record was not saved', () => {
    expect(
      visitWasSaved({
        __typename: 'NodeError',
        error: { __typename: 'RecordNotFound' },
      })
    ).toBe(false);
  });
});

describe('the price check', () => {
  // Whole-unit batches, so a batch's sell price per pack is its price per
  // unit.
  const unitBatch = (
    id: string,
    units: number,
    perUnit: number,
    expiryDate = '2030-01-01'
  ) =>
    batch(id, {
      availableNumberOfPacks: units,
      packSize: 1,
      sellPricePerPack: perUnit,
      expiryDate,
    });
  const cardsFor = (items: CardItem[], prices: Record<string, number> = {}) =>
    buildCards(
      items.map(i => ({ itemId: i.id, amounts: [] })),
      items.map(i => ({ ...i, defaultPricePerUnit: prices[i.id] ?? null })),
      PREFS,
      TODAY
    );
  const shownFor = (lines: ListLine[], cards: ReturnType<typeof cardsFor>) =>
    new Map(
      lines.map(line => [
        line.itemId,
        linePrice(
          cards.find(card => card.item.id === line.itemId),
          line.units
        ),
      ])
    );
  const LINE: ListLine[] = [{ itemId: 'a', units: 3 }];
  // What the screen showed: 3 units of a batch at 2 each.
  const BEFORE = cardsFor([item('a', [unitBatch('a1', 5, 2)])]);
  // Since then, a batch expiring sooner at 4 a unit, which dispensing takes
  // first.
  const SOONER = cardsFor([
    item('a', [unitBatch('a1', 5, 2), unitBatch('a0', 5, 4, '2029-01-01')]),
  ]);

  it("OMS-REG-DIS-12.170: a batch expiring sooner at another sell price changes the line's price", () => {
    expect(linePrice(BEFORE[0], 3)).toBe(6);
    expect(linePrice(SOONER[0], 3)).toBe(12);
    expect(repricedLines(LINE, shownFor(LINE, BEFORE), SOONER, 2)).toEqual(
      LINE
    );
  });

  it("OMS-REG-DIS-12.175: a changed default price changes the line's price, whatever the batches", () => {
    const was = cardsFor([item('a', [unitBatch('a1', 5, 2)])], { a: 5 });
    const now = cardsFor([item('a', [unitBatch('a1', 5, 2)])], { a: 6 });
    expect(repricedLines(LINE, shownFor(LINE, was), now, 2)).toEqual(LINE);
  });

  it('OMS-REG-DIS-12.173: equal prices change nothing, from other batches too', () => {
    expect(repricedLines(LINE, shownFor(LINE, BEFORE), BEFORE, 2)).toEqual([]);
    // A sooner batch at the same price: other stock, the same price.
    const samePrice = cardsFor([
      item('a', [unitBatch('a1', 5, 2), unitBatch('a0', 5, 2, '2029-01-01')]),
    ]);
    expect(repricedLines(LINE, shownFor(LINE, BEFORE), samePrice, 2)).toEqual(
      []
    );
    // On the default price list, sooner batches at their own prices cost the
    // default price all the same.
    const listed = cardsFor([item('a', [unitBatch('a1', 5, 2)])], { a: 5 });
    const soonerListed = cardsFor(
      [item('a', [unitBatch('a1', 5, 2), unitBatch('a0', 5, 4, '2029-01-01')])],
      { a: 5 }
    );
    expect(
      repricedLines(LINE, shownFor(LINE, listed), soonerListed, 2)
    ).toEqual([]);
  });

  it("OMS-REG-DIS-12.178: a difference smaller than the currency's smallest unit is not a change", () => {
    expect(priceDiffers(6.001, 6.004, 2)).toBe(false);
    expect(priceDiffers(0.1 + 0.2, 0.3, 2)).toBe(false);
    expect(priceDiffers(6, 6.01, 2)).toBe(true);
    // A currency with no minor unit (kip): whole units only.
    expect(priceDiffers(4000.2, 4000.4, 0)).toBe(false);
    expect(priceDiffers(4000, 4001, 0)).toBe(true);
    const tiny = cardsFor([item('a', [unitBatch('a1', 5, 2.0001)])]);
    expect(repricedLines(LINE, shownFor(LINE, BEFORE), tiny, 2)).toEqual([]);
  });

  it('OMS-REG-DIS-12.176: a short line is not repriced: its short warning takes precedence', () => {
    const six: ListLine[] = [{ itemId: 'a', units: 6 }];
    const was = cardsFor([item('a', [unitBatch('a1', 6, 2)])]);
    // 4 left, now at 4 a unit: short, and dearer.
    const now = cardsFor([item('a', [unitBatch('a1', 4, 4)])]);
    expect(repricedLines(six, shownFor(six, was), now, 2)).toEqual([]);
    expect(shortLines(six, () => 4)).toEqual(six);
  });

  it('a line the screen had no price for is not compared', () => {
    expect(repricedLines(LINE, new Map(), SOONER, 2)).toEqual([]);
  });

  it("OMS-REG-DIS-12.174: a repriced line's mark goes once its amount changes", () => {
    const marked: ListLine[] = [{ itemId: 'a', units: 3, repriced: true }];
    expect(setAmount(marked, 'a', 2, 10)).toEqual([{ itemId: 'a', units: 2 }]);
    expect(addAmount(marked, 'a', 1, 10)).toEqual([{ itemId: 'a', units: 4 }]);
  });

  describe('Dispense', () => {
    const WHO = { id: 'p1', name: 'First' };
    const calls = (
      over: Partial<DispenseCalls> & { saves?: string[] } = {}
    ): DispenseCalls => {
      let n = 0;
      return {
        look: async () => false,
        check: async () => SOONER,
        save: async input => {
          over.saves?.push(input.insertPrescriptions[0]?.id ?? '');
          return { kind: 'reply', outcome: 'saved' };
        },
        before: id => BEFORE.find(card => card.item.id === id),
        newId: () => `id-${++n}`,
        ...over,
      };
    };

    it('OMS-REG-DIS-12.170, .171: a changed price saves nothing, and the check is the stock the screen then shows', async () => {
      const saves: string[] = [];
      expect(await dispenseVisit({}, WHO, LINE, calls({ saves }))).toEqual({
        kind: 'stopped',
        checked: SOONER,
        repriced: ['a'],
      });
      expect(saves).toEqual([]);
    });

    it('OMS-REG-DIS-12.173: pressed again with the price the screen now shows, the visit is saved', async () => {
      const saves: string[] = [];
      const visit: { current?: VisitRecord } = {};
      const end = await dispenseVisit(
        visit,
        WHO,
        LINE,
        calls({ saves, before: id => SOONER.find(c => c.item.id === id) })
      );
      expect(end).toEqual({ kind: 'saved', patient: WHO });
      expect(saves).toEqual(['id-1']);
    });

    it('OMS-REG-DIS-12.175: a default price changed by sync stops Dispense the same way', async () => {
      const was = cardsFor([item('a', [unitBatch('a1', 5, 2)])], { a: 5 });
      const now = cardsFor([item('a', [unitBatch('a1', 5, 2)])], { a: 6 });
      const saves: string[] = [];
      expect(
        await dispenseVisit(
          {},
          WHO,
          LINE,
          calls({
            saves,
            before: id => was.find(c => c.item.id === id),
            check: async () => now,
          })
        )
      ).toMatchObject({ kind: 'stopped', repriced: ['a'] });
      expect(saves).toEqual([]);
    });

    it('OMS-REG-DIS-12.177: one line short and another repriced stop together, the short one named only as short', async () => {
      const lines: ListLine[] = [
        { itemId: 'a', units: 3 },
        { itemId: 'b', units: 6 },
      ];
      const was = cardsFor([
        item('a', [unitBatch('a1', 5, 2)]),
        item('b', [unitBatch('b1', 6, 2)]),
      ]);
      const now = cardsFor([
        item('a', [unitBatch('a1', 5, 2), unitBatch('a0', 5, 4, '2029-01-01')]),
        item('b', [unitBatch('b1', 4, 3)]),
      ]);
      const end = await dispenseVisit(
        {},
        WHO,
        lines,
        calls({
          before: id => was.find(c => c.item.id === id),
          check: async () => now,
        })
      );
      expect(end).toMatchObject({ kind: 'stopped', repriced: ['a'] });
      if (end.kind !== 'stopped') return;
      const stockOf = (id: string) =>
        end.checked.find(c => c.item.id === id)?.stock ?? 0;
      expect(shortLines(lines, stockOf)).toEqual([lines[1]]);
    });

    it('OMS-REG-DIS-12.179: after a lost reply, a visit found saved is not shown as repriced', async () => {
      let landed = false;
      const visit: { current?: VisitRecord } = {};
      const lost = await dispenseVisit(
        visit,
        WHO,
        LINE,
        calls({
          before: id => SOONER.find(c => c.item.id === id),
          save: async () => ({ kind: 'lost' }),
        })
      );
      expect(lost).toEqual({ kind: 'unsure' });
      // Dispense again: the look finds nothing, then the lost save lands and
      // the check reads a price the screen didn't show.
      const saves: string[] = [];
      const end = await dispenseVisit(
        visit,
        WHO,
        LINE,
        calls({
          saves,
          look: async () => landed,
          check: async () => {
            landed = true;
            return cardsFor([item('a', [unitBatch('a1', 5, 9)])]);
          },
          before: id => SOONER.find(c => c.item.id === id),
        })
      );
      expect(end).toEqual({ kind: 'saved', patient: WHO });
      expect(saves).toEqual([]);
    });
  });
});

// rules › the unnamed patient
describe('who a visit starts with', () => {
  const prefs = (
    useUnnamedPatient: boolean,
    startWithUnnamedPatient: boolean
  ) => ({
    useUnnamedPatient,
    startWithUnnamedPatient,
  });

  it('starts with the unnamed patient only where both preferences are on (OMS-REG-DIS-12.200, .206)', () => {
    expect(startsWithUnnamed(prefs(true, true))).toBe(true);
    expect(startsWithUnnamed(prefs(true, false))).toBe(false);
    // "Start with" does nothing while "Use" is off
    expect(startsWithUnnamed(prefs(false, true))).toBe(false);
    expect(startsWithUnnamed(prefs(false, false))).toBe(false);
  });

  const unnamed = { id: 'unnamed_patient_s1', name: 'Unnamed patient' };
  const registered = { id: 'p1', name: 'Smith, Jo' };

  it('keeps the unnamed patient chosen after a visit to it, even without "Start with" (OMS-REG-DIS-12.204)', () => {
    expect(unnamedAfterDispense(unnamed, prefs(true, false))).toBe(true);
    expect(unnamedAfterDispense(unnamed, prefs(true, true))).toBe(true);
  });

  it('after a registered patient, starts as a new visit does (OMS-REG-DIS-12.207)', () => {
    expect(unnamedAfterDispense(registered, prefs(true, true))).toBe(true);
    expect(unnamedAfterDispense(registered, prefs(true, false))).toBe(false);
  });

  it('stops counting the unnamed patient as chosen once the store stops using it (OMS-REG-DIS-12.214)', () => {
    expect(unnamedStillChosen(true, prefs(true, false))).toBe(true);
    // Sync turned "Use the unnamed patient" off while it was chosen
    expect(unnamedStillChosen(true, prefs(false, false))).toBe(false);
    expect(unnamedStillChosen(true, prefs(false, true))).toBe(false);
    expect(unnamedStillChosen(false, prefs(true, true))).toBe(false);
  });

  it('never chooses the unnamed patient once the store stops using it', () => {
    expect(unnamedAfterDispense(unnamed, prefs(false, true))).toBe(false);
    expect(unnamedAfterDispense(registered, prefs(false, true))).toBe(false);
  });
});

describe('correcting the stock', () => {
  // Batches as Correct the stock reads them: every batch, empty ones too.
  it('OMS-REG-DIS-12.251: the figure is the stock in batches dispensing may take, before the list', () => {
    const figure = systemFigure(
      [
        batch('clean', { availableNumberOfPacks: 2, packSize: 10 }),
        batch('held', { onHold: true }),
        batch('in-held-place', { location: { onHold: true } }),
        batch('expired', { expiryDate: '2026-11-01' }),
        batch('empty', { availableNumberOfPacks: 0 }),
      ],
      PREFS,
      TODAY
    );
    expect(figure).toBe(20);
  });

  it('OMS-REG-DIS-12.252: the count goes to the batch dispensing may take with the nearest expiry', () => {
    const target = correctionBatch(
      [
        batch('later', { expiryDate: '2028-01-01' }),
        batch('none', { expiryDate: null }),
        batch('sooner', { expiryDate: '2027-01-01' }),
      ],
      PREFS,
      TODAY
    );
    expect(target?.id).toBe('sooner');
  });

  it('OMS-REG-DIS-12.252: by expiry even where the store fills by VVM status first', () => {
    const target = correctionBatch(
      [
        batch('better-vvm', {
          expiryDate: '2028-01-01',
          vvmStatus: { unusable: false, priority: 1 },
        }),
        batch('sooner', {
          expiryDate: '2027-01-01',
          vvmStatus: { unusable: false, priority: 2 },
        }),
      ],
      { ...PREFS, sortByVvmStatusThenExpiry: true },
      TODAY
    );
    expect(target?.id).toBe('sooner');
  });

  it('a batch with no expiry takes the count only when none has one', () => {
    const target = correctionBatch(
      [batch('none', { expiryDate: null })],
      PREFS,
      TODAY
    );
    expect(target?.id).toBe('none');
  });

  it('OMS-REG-DIS-12.253: an empty batch dispensing may take still takes the count', () => {
    const target = correctionBatch(
      [batch('empty', { availableNumberOfPacks: 0 })],
      PREFS,
      TODAY
    );
    expect(target?.id).toBe('empty');
  });

  it('OMS-REG-DIS-12.254: a batch on hold, in a place on hold, expired or of unusable VVM never takes the count', () => {
    const target = correctionBatch(
      [
        batch('held', { expiryDate: '2026-12-01', onHold: true }),
        batch('in-held-place', {
          expiryDate: '2026-12-02',
          location: { onHold: true },
        }),
        batch('expired', { expiryDate: '2026-11-01' }),
        batch('unusable', {
          expiryDate: '2026-12-03',
          vvmStatus: { unusable: true, priority: 9 },
        }),
      ],
      PREFS,
      TODAY
    );
    expect(target).toBeUndefined();
  });

  it('OMS-REG-DIS-12.429: with none in stock and no batch to add to, it says to receive the stock, for anyone', () => {
    const held = [batch('held', { availableNumberOfPacks: 5, onHold: true })];
    expect(correctOffer(0, [], true, PREFS, TODAY)).toBe('receive-first');
    expect(correctOffer(0, held, true, PREFS, TODAY)).toBe('receive-first');
    expect(correctOffer(0, held, false, PREFS, TODAY)).toBe('receive-first');
  });

  it('OMS-REG-DIS-12.429: an expired batch, empty or not, gives none to add to either', () => {
    const expired = [
      batch('expired', { availableNumberOfPacks: 5, expiryDate: '2026-11-01' }),
      batch('expired-empty', {
        availableNumberOfPacks: 0,
        expiryDate: '2026-10-01',
      }),
    ];
    expect(correctOffer(0, expired, true, PREFS, TODAY)).toBe('receive-first');
  });

  it('OMS-REG-DIS-12.429: with none in stock, Correct the stock waits for the batches, and an empty batch still takes the count', () => {
    const empty = [batch('empty', { availableNumberOfPacks: 0 })];
    expect(correctOffer(0, undefined, true, PREFS, TODAY)).toBe('checking');
    expect(correctOffer(0, empty, true, PREFS, TODAY)).toBe('correct');
    expect(correctOffer(0, empty, false, PREFS, TODAY)).toBe('ask-someone');
  });

  it('OMS-REG-DIS-12.429: batches that could not be read still offer Correct the stock, whose dialog says why', () => {
    expect(correctOffer(0, null, true, PREFS, TODAY)).toBe('correct');
  });

  it('OMS-REG-DIS-12.250: with some in stock there is a batch to add to, so no read is needed', () => {
    expect(correctOffer(12, null, true, PREFS, TODAY)).toBe('correct');
    expect(correctOffer(12, null, false, PREFS, TODAY)).toBe('ask-someone');
  });

  it('OMS-REG-DIS-12.255: only a count above the figure can be saved', () => {
    expect(canSaveCount(undefined, 20)).toBe(false);
    expect(canSaveCount(19, 20)).toBe(false);
    expect(canSaveCount(20, 20)).toBe(false);
    expect(canSaveCount(21, 20)).toBe(true);
    // 0.1 + 0.2 counted against a figure of 0.3 is the same figure.
    expect(canSaveCount(0.1 + 0.2, 0.3)).toBe(false);
  });

  it('OMS-REG-DIS-12.255: a count below the figure is refused; the same figure is not an error', () => {
    expect(countTooLow(undefined, 20)).toBe(false);
    expect(countTooLow(19, 20)).toBe(true);
    expect(countTooLow(20, 20)).toBe(false);
    expect(countTooLow(25, 20)).toBe(false);
  });

  it('OMS-REG-DIS-12.255: a count the same as the figure says there is nothing to correct', () => {
    expect(countSame(undefined, 20)).toBe(false);
    expect(countSame(20, 20)).toBe(true);
    expect(countSame(19, 20)).toBe(false);
    expect(countSame(21, 20)).toBe(false);
    expect(countSame(0, 0)).toBe(true);
    expect(countSame(0.1 + 0.2, 0.3)).toBe(true);
  });

  it("OMS-REG-DIS-12.252: the difference is added in the batch's packs, splitting a pack where it must", () => {
    expect(correctionPacks(50, 20, 10)).toBe(3);
    expect(correctionPacks(25, 20, 10)).toBe(0.5);
    expect(correctionPacks(0.3, 0.1, 0.1)).toBe(2);
  });

  it('OMS-REG-DIS-12.252: the stock afterwards is the count exactly, even where the pack size does not divide the difference', () => {
    // [count, figure, pack size]: packs of 30 or 28 tablets are common, and
    // a fractional pack size leaves the batch holding fractional packs.
    const cases: [number, number, number][] = [
      [10, 0, 30],
      [50, 40, 30],
      [1, 0, 3],
      [5, 0, 6],
      [7, 2.5, 28],
      [13, 0, 7],
      [100, 0, 0.5],
      [1.05, 1, 1.5],
      [316.52, 145, 1.5],
      [12.3, 4.1, 2.5],
      [9.9, 2.2, 1.1],
    ];
    for (const [count, figure, packSize] of cases) {
      const packs = correctionPacks(count, figure, packSize);
      // What the screen then works out: the batch's packs (what it held, plus
      // what was added) back in units, as the server stores them.
      const held = figure / packSize;
      expect(round9((held + packs) * packSize)).toBe(count);
    }
  });

  it('OMS-REG-DIS-12.256: with several positive reasons, staff choose', () => {
    expect(correctionReason([{ id: 'a' }, { id: 'b' }])).toEqual({
      ask: true,
    });
  });

  it('OMS-REG-DIS-12.257: with one positive reason, it is used without asking', () => {
    expect(correctionReason([{ id: 'a' }])).toEqual({
      ask: false,
      reasonId: 'a',
    });
  });

  it('with no positive reason, the correction carries none', () => {
    expect(correctionReason([])).toEqual({ ask: false, reasonId: null });
  });

  it("OMS-REG-DIS-12.261: lower the amount while this patient's is still more than the count", () => {
    expect(
      correctedNext({ count: 15, listed: 20, typed: 0, stopped: false })
    ).toBe('lower');
    // An amount typed in the box counts as this patient's too.
    expect(
      correctedNext({ count: 30, listed: 12, typed: 20, stopped: false })
    ).toBe('lower');
  });

  it('OMS-REG-DIS-12.258: from the amount box with the typed amount now covered, nothing more to say', () => {
    expect(
      correctedNext({ count: 40, listed: 12, typed: 20, stopped: false })
    ).toBe('none');
  });

  it('OMS-REG-DIS-12.260: raise the amount on a line that had stopped at the stock', () => {
    expect(
      correctedNext({ count: 50, listed: 28, typed: 0, stopped: true })
    ).toBe('raise');
  });

  it('OMS-REG-DIS-12.259: press Dispense once the list holds the medicine within the count', () => {
    expect(
      correctedNext({ count: 20, listed: 20, typed: 0, stopped: false })
    ).toBe('dispense');
    expect(
      correctedNext({ count: 20, listed: 0, typed: 0, stopped: false })
    ).toBe('none');
  });

  it('withItem replaces the item read again and keeps the others', () => {
    const a = item('a');
    const b = item('b');
    const fresh = item('b', [batch('new')]);
    const next = withItem([a, b], fresh);
    expect(next?.[0]).toBe(a);
    expect(next?.[1]).toBe(fresh);
    const items = [a];
    expect(withItem(items, fresh)).toBe(items);
    expect(withItem(undefined, fresh)).toBeUndefined();
  });
});

describe('vaccines in doses (spec/prescriptions rules › vaccines in doses)', () => {
  const DOSES = { ...PREFS, manageVaccinesInDoses: true };
  // A 10-dose vial, three vials on the shelf, in one batch of single vials.
  const vaccine = (): CardItem => ({
    ...item('bcg', [
      batch('vials', { availableNumberOfPacks: 3, packSize: 1 }),
    ]),
    unitName: 'Vial',
    isVaccine: true,
    doses: 10,
  });
  // Usual amounts are saved in the item's unit: 1 and 2 doses.
  const medicine = { itemId: 'bcg', amounts: [0.1, 0.2] };
  const cardOf = (prefs: CardPreferences = DOSES) => {
    const [card] = buildCards([medicine], [vaccine()], prefs, TODAY);
    if (!card) throw new Error('no card');
    return card;
  };

  it('OMS-REG-DIS-12.398: a vaccine card reads its stock and usual amounts in doses', () => {
    const card = cardOf();
    expect(card.lens).toEqual({ kind: 'doses', dosesPerUnit: 10 });
    expect(countsInDoses(card)).toBe(true);
    expect(shownAmount(card, card.stock)).toBe(30);
    expect(card.medicine.amounts.map(a => shownAmount(card, a))).toEqual([
      1, 2,
    ]);
  });

  it('OMS-REG-DIS-12.399: a press puts that many doses on the list, and the figure falls by them', () => {
    const card = cardOf();
    const listed = addAmount([], 'bcg', 0.1, card.stock);
    expect(listed).toEqual([{ itemId: 'bcg', units: 0.1 }]);
    expect(shownAmount(card, unitsListed(listed, 'bcg'))).toBe(1);
    expect(shownAmount(card, round9(card.stock - 0.1))).toBe(29);
  });

  it('OMS-REG-DIS-12.400: the record gives the doses’ worth of the unit, without float dust', () => {
    const card = cardOf();
    // Three presses of one dose.
    let lines: ListLine[] = [];
    for (let i = 0; i < 3; i++)
      lines = addAmount(lines, 'bcg', 0.1, card.stock);
    const input = dispenseInput('rx', 'p', lines, [card], () => 'line');
    expect(input.insertPrescriptionLines).toEqual([
      { id: 'line', invoiceId: 'rx', stockLineId: 'vials', numberOfPacks: 0.3 },
    ]);
  });

  it('OMS-REG-DIS-12.401: the amount box takes doses, and refuses more doses than are available', () => {
    const card = cardOf();
    expect(enteredUnits(card, 3)).toBe(0.3);
    expect(enteredUnits(card, undefined)).toBeUndefined();
    expect(canAddTyped(enteredUnits(card, 30), card.stock)).toBe(true);
    expect(canAddTyped(enteredUnits(card, 31), card.stock)).toBe(false);
    const limit = amountLimit(card.stock, round9(card.stock - 0.5));
    expect(shownAmount(card, limit.stock)).toBe(30);
    expect(shownAmount(card, limit.selected)).toBe(5);
    expect(shownAmount(card, limit.upTo)).toBe(25);
  });

  it('OMS-REG-DIS-12.402: a line typed above the stock in doses stops at the stock, in doses', () => {
    const card = cardOf();
    const [line] = setAmount(
      [{ itemId: 'bcg', units: 0.1 }],
      'bcg',
      enteredUnits(card, 40),
      card.stock
    );
    expect(line).toEqual({ itemId: 'bcg', units: 3, capped: true });
    expect(shownAmount(card, line?.units ?? 0)).toBe(30);
  });

  it('OMS-REG-DIS-12.403: a short line gives what there is, in doses', () => {
    const card = cardOf();
    const short: ListLine[] = [{ itemId: 'bcg', units: 3.5 }];
    expect(shortLines(short, () => card.stock)).toEqual(short);
    const given = setAmount(short, 'bcg', card.stock, card.stock);
    expect(shownAmount(card, given[0]?.units ?? 0)).toBe(30);
    expect(shortLines(given, () => card.stock)).toEqual([]);
  });

  it('OMS-REG-DIS-12.404: a count typed in doses is the system figure in units', () => {
    const card = cardOf();
    const count = enteredUnits(card, 35);
    expect(count).toBe(3.5);
    expect(canSaveCount(count, card.stock)).toBe(true);
    expect(correctionPacks(count ?? 0, card.stock, 1)).toBe(0.5);
  });

  it('OMS-REG-DIS-12.406: with the preference off, a vaccine counts in its unit, and the same amount gives the same units', () => {
    const on = cardOf();
    const off = cardOf(PREFS);
    expect(off.lens).toEqual({ kind: 'units' });
    expect(shownAmount(off, off.stock)).toBe(3);
    expect(shownAmount(off, 0.1)).toBe(0.1);
    expect(addAmount([], 'bcg', 0.1, off.stock)).toEqual(
      addAmount([], 'bcg', 0.1, on.stock)
    );
  });

  it('OMS-REG-DIS-12.407: with the preference on, a medicine that is not a vaccine counts in its unit', () => {
    const [card] = buildCards(
      [{ itemId: 'a', amounts: [10] }],
      [item('a', [batch('b')])],
      DOSES,
      TODAY
    );
    expect(card?.lens).toEqual({ kind: 'units' });
    expect(enteredUnits(card, 10)).toBe(10);
  });

  it('OMS-REG-DIS-12.409: doses pressed one at a time add up exactly: the sixth dose of a 6-dose vial can be added, and the record gives the whole vial', () => {
    const six: CardItem = {
      ...item('six', [
        batch('vial', { availableNumberOfPacks: 1, packSize: 1 }),
      ]),
      isVaccine: true,
      doses: 6,
    };
    // One dose, as the editor saves it: a sixth of a vial, rounded.
    const [card] = buildCards(
      [{ itemId: 'six', amounts: [round9(1 / 6)] }],
      [six],
      DOSES,
      TODAY
    );
    if (!card) throw new Error('no card');
    const dose = card.medicine.amounts[0] ?? 0;
    expect(shownAmount(card, dose)).toBe(1);
    let lines: ListLine[] = [];
    for (let i = 0; i < 6; i++) {
      const available = round9(card.stock - unitsListed(lines, 'six'));
      // The button is offered and the press is taken, every time.
      expect(dose > available, `dose ${i + 1}`).toBe(false);
      const next = addAmount(lines, 'six', dose, card.stock, card.lens);
      expect(next, `dose ${i + 1}`).not.toEqual(lines);
      lines = next;
    }
    expect(unitsListed(lines, 'six')).toBe(1);
    expect(shownAmount(card, unitsListed(lines, 'six'))).toBe(6);
    // A seventh is refused: there is none left.
    expect(addAmount(lines, 'six', dose, card.stock, card.lens)).toEqual(lines);
    const input = dispenseInput('rx', 'p', lines, [card], () => 'line');
    expect(input.insertPrescriptionLines[0]?.numberOfPacks).toBe(1);
    // Typed as 6 at once, the same.
    expect(
      setAmount(
        [{ itemId: 'six', units: dose }],
        'six',
        enteredUnits(card, 6),
        card.stock,
        card.lens
      )
    ).toEqual([{ itemId: 'six', units: 1 }]);
  });

  it('a line stops at the whole doses within a stock that is part of a dose (rules › vaccines in doses)', () => {
    const lens = { kind: 'doses', dosesPerUnit: 10 } as const;
    // 2.55 vials: 25.5 doses, of which 25 can be given.
    expect(wholeWithin(2.55, lens)).toBe(2.5);
    expect(
      setAmount([{ itemId: 'bcg', units: 0.1 }], 'bcg', 4, 2.55, lens)
    ).toEqual([{ itemId: 'bcg', units: 2.5, capped: true }]);
    // In its unit, the stock as it is.
    expect(wholeWithin(2.55, { kind: 'units' })).toBe(2.55);
  });

  it('a vaccine with no doses per unit counts one dose per unit', () => {
    expect(countLens({ isVaccine: true, doses: 0 }, true)).toEqual({
      kind: 'doses',
      dosesPerUnit: 1,
    });
  });
});
