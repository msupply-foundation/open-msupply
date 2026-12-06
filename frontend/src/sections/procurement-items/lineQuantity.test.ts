import { describe, expect, it } from 'vitest';
import {
  emptyQuantity,
  packSizeEntered,
  packsEnabled,
  packsEntered,
  quantityFromLine,
  quantityInput,
  quantityState,
  roundingNote,
  shownRoundingNote,
  totalEntered,
  wholePacks,
  type QuantityDraft,
} from './lineQuantity';

const draft = (overrides: Partial<QuantityDraft> = {}): QuantityDraft => ({
  ...emptyQuantity(),
  ...overrides,
});

describe('OMS-REG-PRCM-ITM-03.1 packs with a total of pack size × packs are saved', () => {
  it('sends the pack size, the whole packs and their product', () => {
    const entered = packsEntered(packSizeEntered(draft(), 10), 5);
    expect(quantityInput(entered)).toEqual({
      packSize: 10,
      numberOfPacks: 5,
      totalQuantity: 50,
    });
    expect(quantityState(quantityInput(entered))).toBe('packs');
  });

  it('always sends the worked-out packs with a pack size and a total', () => {
    // A total with a pack size and no packs is refused by the server
    // (TOTAL_QUANTITY_WITHOUT_NUMBER_OF_PACKS), so the packs go with it.
    expect(quantityInput(draft({ packSize: 12, totalQuantity: 132 }))).toEqual({
      packSize: 12,
      numberOfPacks: 11,
      totalQuantity: 132,
    });
  });
});

describe('OMS-REG-PRCM-ITM-03.2 a total with no pack size and no packs is saved', () => {
  it('sends the total alone', () => {
    const entered = totalEntered(draft(), 100);
    expect(quantityInput(entered)).toEqual({
      packSize: null,
      numberOfPacks: null,
      totalQuantity: 100,
    });
    expect(quantityState(quantityInput(entered))).toBe('totalOnly');
  });
});

describe('OMS-REG-PRCM-ITM-03.29 clearing the pack size leaves a total only', () => {
  it('drops the packs and keeps the total as entered', () => {
    const packs = packsEntered(packSizeEntered(draft(), 10), 5);
    const cleared = packSizeEntered(packs, undefined);
    expect(cleared.packSize).toBeUndefined();
    expect(cleared.numberOfPacks).toBeUndefined();
    expect(cleared.totalQuantity).toBe(50);
    expect(quantityInput(cleared)).toEqual({
      packSize: null,
      numberOfPacks: null,
      totalQuantity: 50,
    });
  });

  it('goes back to the total typed, not the one rounded up, and drops the note', () => {
    const rounded = totalEntered(draft({ packSize: 12 }), 125);
    expect(rounded.roundedTo).toBe(132);
    const cleared = packSizeEntered(rounded, undefined);
    expect(cleared.totalQuantity).toBe(125);
    expect(cleared.roundedTo).toBeUndefined();
    expect(roundingNote(cleared)).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-ITM-03.4 entering the packs sets the total', () => {
  it('is the pack size × the packs', () => {
    expect(packsEntered(draft({ packSize: 10 }), 5).totalQuantity).toBe(50);
    expect(packsEntered(draft({ packSize: 2.5 }), 3).totalQuantity).toBe(7.5);
  });

  it('carries no binary noise from a fractional pack size', () => {
    expect(packsEntered(draft({ packSize: 0.1 }), 7).totalQuantity).toBe(0.7);
  });

  it('clears the total when the packs are cleared', () => {
    const packs = draft({ packSize: 10, numberOfPacks: 5, totalQuantity: 50 });
    expect(packsEntered(packs, undefined).totalQuantity).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-ITM-03.5 entering a total sets the packs, rounded up', () => {
  it('divides by the pack size and rounds up to whole packs', () => {
    const entered = totalEntered(draft({ packSize: 12 }), 125);
    expect(entered.numberOfPacks).toBe(11);
    expect(entered.totalQuantity).toBe(132);
  });

  it('works the packs out again when the pack size changes', () => {
    const entered = packSizeEntered(
      draft({ packSize: 10, numberOfPacks: 5, totalQuantity: 50 }),
      12
    );
    expect(entered.numberOfPacks).toBe(5);
    expect(entered.totalQuantity).toBe(60);
  });

  it('keeps an exact division as it is', () => {
    const entered = totalEntered(draft({ packSize: 10 }), 50);
    expect(entered.numberOfPacks).toBe(5);
    expect(entered.totalQuantity).toBe(50);
  });

  it('works a pack size typed one key at a time from the total as entered', () => {
    // The pack size field commits on every keystroke: typing 35 over
    // 10 × 7 = 70 commits 3 (24 packs, 72), then 35, which divides 70, not 72.
    const line = quantityFromLine({
      packSize: 10,
      numberOfPacks: 7,
      totalQuantity: 70,
    });
    const three = packSizeEntered(line, 3);
    expect(three.totalQuantity).toBe(72);
    const typed = packSizeEntered(three, 35);
    expect(typed.numberOfPacks).toBe(2);
    expect(typed.totalQuantity).toBe(70);
    expect(typed.roundedTo).toBeUndefined();
  });

  it('works a typed pack size from a total the user entered or set by the packs', () => {
    const byTotal = totalEntered(draft({ packSize: 10 }), 70);
    expect(packSizeEntered(packSizeEntered(byTotal, 3), 35).totalQuantity).toBe(
      70
    );
    const byPacks = packsEntered(draft({ packSize: 10 }), 7);
    expect(packSizeEntered(packSizeEntered(byPacks, 3), 35).totalQuantity).toBe(
      70
    );
  });
});

describe('OMS-REG-PRCM-ITM-03.9 a pack size of zero is left for the server to refuse', () => {
  it('keeps the packs and total, and sends the zero as entered', () => {
    const zero = packSizeEntered(
      draft({ packSize: 10, numberOfPacks: 5, totalQuantity: 50 }),
      0
    );
    expect(zero.numberOfPacks).toBe(5);
    expect(zero.totalQuantity).toBe(50);
    expect(zero.roundedTo).toBeUndefined();
    expect(quantityInput(zero).packSize).toBe(0);
    expect(
      quantityInput(draft({ packSize: 0, totalQuantity: 50 })).numberOfPacks
    ).toBeNull();
  });
});

describe('OMS-REG-PRCM-ITM-03.6 rounding up says what the total was rounded from and to', () => {
  it('sets the notice to the rounded total', () => {
    expect(totalEntered(draft({ packSize: 12 }), 125).roundedTo).toBe(132);
  });

  it('gives the total typed, the rounded total, and the packs it makes', () => {
    expect(roundingNote(totalEntered(draft({ packSize: 100 }), 2001))).toEqual({
      from: 2001,
      to: 2100,
      packs: 21,
      packSize: 100,
    });
  });

  it('is worked from the total typed when the pack size changes after', () => {
    const rounded = totalEntered(draft({ packSize: 12 }), 125);
    expect(roundingNote(packSizeEntered(rounded, 50))).toEqual({
      from: 125,
      to: 150,
      packs: 3,
      packSize: 50,
    });
  });

  it('gives no notice when the total divides exactly', () => {
    expect(totalEntered(draft({ packSize: 12 }), 132).roundedTo).toBe(
      undefined
    );
  });

  it('waits until the cursor leaves Total', () => {
    const rounded = totalEntered(draft({ packSize: 100 }), 2001);
    // Still in the box, which keeps 2,001 as typed: no note yet.
    expect(shownRoundingNote(rounded, true)).toBeUndefined();
    expect(shownRoundingNote(rounded, false)).toEqual({
      from: 2001,
      to: 2100,
      packs: 21,
      packSize: 100,
    });
  });

  it('clears the notice on the next change', () => {
    const rounded = totalEntered(draft({ packSize: 12 }), 125);
    expect(packsEntered(rounded, 2).roundedTo).toBeUndefined();
    expect(roundingNote(packsEntered(rounded, 2))).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-ITM-03.12 the packs wait for a pack size', () => {
  it('is disabled until there is a pack size', () => {
    expect(packsEnabled(draft())).toBe(false);
    expect(packsEnabled(draft({ packSize: 10 }))).toBe(true);
  });

  it('ignores packs entered with no pack size', () => {
    expect(packsEntered(draft(), 5)).toEqual(draft());
  });

  it('clears the packs when the pack size is cleared', () => {
    const cleared = packSizeEntered(
      draft({ packSize: 10, numberOfPacks: 5, totalQuantity: 50 }),
      undefined
    );
    expect(cleared.numberOfPacks).toBeUndefined();
    expect(quantityInput(cleared).numberOfPacks).toBeNull();
  });
});

describe('OMS-REG-PRCM-ITM-03.19 a line with no quantity is saved', () => {
  it('sends no pack size, no packs and no total', () => {
    const input = quantityInput(emptyQuantity());
    expect(input).toEqual({
      packSize: null,
      numberOfPacks: null,
      totalQuantity: null,
    });
    expect(quantityState(input)).toBe('none');
  });
});

describe('OMS-REG-PRCM-ITM-03.20 a pack size with no packs is saved with no total', () => {
  it('sends the pack size alone', () => {
    const input = quantityInput(packSizeEntered(draft(), 10));
    expect(input).toEqual({
      packSize: 10,
      numberOfPacks: null,
      totalQuantity: null,
    });
    expect(quantityState(input)).toBe('packSizeOnly');
  });
});

describe('OMS-REG-PRCM-ITM-03.21 a total of 1.1 at a pack size of 0.1 is 11 packs', () => {
  it('counts a division within a millionth of a whole number as that number', () => {
    expect(wholePacks(1.1, 0.1)).toBe(11);
    const entered = totalEntered(draft({ packSize: 0.1 }), 1.1);
    expect(entered.numberOfPacks).toBe(11);
    expect(entered.totalQuantity).toBe(1.1);
    expect(entered.roundedTo).toBeUndefined();
  });

  it('does not round up the binary noise of a fractional pack size', () => {
    // 2.1 ÷ 0.3 is 7.000000000000001 in floating point.
    expect(2.1 / 0.3).toBeGreaterThan(7);
    expect(wholePacks(2.1, 0.3)).toBe(7);
    const entered = totalEntered(draft({ packSize: 0.3 }), 2.1);
    expect(entered.numberOfPacks).toBe(7);
    expect(entered.roundedTo).toBeUndefined();
  });

  it('still rounds up a real remainder', () => {
    expect(wholePacks(1.15, 0.1)).toBe(12);
  });

  it('gives a positive total at least one pack', () => {
    // 0.5 ÷ 1,000,000 is within a millionth of 0.
    expect(wholePacks(0.5, 1_000_000)).toBe(1);
    expect(wholePacks(0, 10)).toBe(0);
    const entered = totalEntered(draft({ packSize: 1_000_000 }), 0.5);
    expect(entered.numberOfPacks).toBe(1);
    expect(entered.totalQuantity).toBe(1_000_000);
  });
});

describe('OMS-REG-PRCM-ITM-03.30 what is saved is the total the box shows', () => {
  it('sends the rounded total, not the one typed', () => {
    const entered = totalEntered(draft({ packSize: 100 }), 2001);
    expect(entered.totalQuantity).toBe(2100);
    expect(quantityInput(entered)).toEqual({
      packSize: 100,
      numberOfPacks: 21,
      totalQuantity: 2100,
    });
  });
});
