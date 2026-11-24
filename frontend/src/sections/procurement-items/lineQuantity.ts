import type { TenderLine } from './itemsList';
import type { InsertTenderLineVariables } from './tenderItems.generated';

// A tender line's quantity as the line window edits it (spec/procurement/items
// rules § Quantity): each value fills in the others while editing (front end
// only), and the draft becomes the quantity the server saves. Pure, so node
// vitest covers it directly.

/** A line's quantity as the insert and update operations take it. */
export type TenderLineQuantityInput = NonNullable<
  InsertTenderLineVariables['input']['quantity']
>;

/**
 * The quantity being edited. With no pack size the line asks for a total only,
 * at any pack size. `roundedTo` is set when rounding up to whole packs changed
 * the total the user entered, and is the total it became.
 *
 * `enteredTotal` is the total as the user last gave it, by the total or by the
 * packs, or as the line was saved. A pack size change works the packs out from
 * it rather than from the total shown, which an earlier pack size may have
 * rounded up: the pack size field commits on every keystroke, so typing 35
 * over 10 × 7 = 70 passes through 3, whose rounding (72) must not carry into
 * 35's packs.
 */
export type QuantityDraft = {
  packSize: number | undefined;
  numberOfPacks: number | undefined;
  totalQuantity: number | undefined;
  enteredTotal: number | undefined;
  roundedTo: number | undefined;
};

/** The four states a line's quantity is saved in (rules § Quantity). */
export type QuantityState = 'none' | 'packSizeOnly' | 'packs' | 'totalOnly';

/**
 * Within a millionth of a whole number counts as that number, so a pack size
 * of 0.1 divides a total of 1.1 into 11 packs, not 12.
 */
const TOLERANCE = 1e-6;

/**
 * The total ÷ the pack size, rounded up to whole packs. A positive total is at
 * least one pack, however small a part of a pack it is.
 */
export const wholePacks = (total: number, packSize: number): number => {
  const packs = total / packSize;
  const nearest = Math.round(packs);
  const whole =
    Math.abs(packs - nearest) <= TOLERANCE ? nearest : Math.ceil(packs);
  return total > 0 ? Math.max(1, whole) : whole;
};

/**
 * The pack size × the number of packs, rounded to a billionth so the binary
 * noise of a fractional pack size (11 × 0.1 is 1.1000000000000001) isn't
 * shown or sent.
 */
export const packsTotal = (packSize: number, packs: number): number =>
  Math.round(packSize * packs * 1e9) / 1e9;

/** Two totals within a millionth of their size are the same total. */
const sameTotal = (a: number, b: number): boolean =>
  Math.abs(a - b) <= TOLERANCE * Math.max(Math.abs(a), Math.abs(b), 1);

/** A line's quantity as the window opens it. */
export const quantityFromLine = (
  line: Pick<TenderLine, 'packSize' | 'numberOfPacks' | 'totalQuantity'>
): QuantityDraft => ({
  packSize: line.packSize ?? undefined,
  numberOfPacks: line.numberOfPacks ?? undefined,
  totalQuantity: line.totalQuantity ?? undefined,
  enteredTotal: line.totalQuantity ?? undefined,
  roundedTo: undefined,
});

/** A new line has no quantity. */
export const emptyQuantity = (): QuantityDraft => ({
  packSize: undefined,
  numberOfPacks: undefined,
  totalQuantity: undefined,
  enteredTotal: undefined,
  roundedTo: undefined,
});

/**
 * Packs from a total at a pack size, rounded up, with the total made whole
 * packs. `roundedTo` says so when that changed the total. The entered total is
 * the caller's to set.
 */
const fromTotal = (
  draft: QuantityDraft,
  packSize: number,
  total: number
): QuantityDraft => {
  // A pack size of zero divides into nothing: the packs and total stay as they
  // were, and the server refuses the pack size on its field.
  if (packSize <= 0)
    return { ...draft, packSize, totalQuantity: total, roundedTo: undefined };
  const packs = wholePacks(total, packSize);
  const worked = packsTotal(packSize, packs);
  return {
    ...draft,
    packSize,
    numberOfPacks: packs,
    totalQuantity: worked,
    roundedTo: sameTotal(worked, total) ? undefined : worked,
  };
};

/**
 * Entering the number of packs sets the total to the pack size × the packs
 * (OMS-REG-PRCM-ITM-03.4). Clearing them clears the total, leaving a pack size
 * only.
 */
export const packsEntered = (
  draft: QuantityDraft,
  packs: number | undefined
): QuantityDraft => {
  if (draft.packSize === undefined) return draft;
  const total =
    packs === undefined ? undefined : packsTotal(draft.packSize, packs);
  return {
    ...draft,
    numberOfPacks: packs,
    totalQuantity: total,
    enteredTotal: total,
    roundedTo: undefined,
  };
};

/**
 * Entering the total sets the packs to the total ÷ the pack size, rounded up,
 * and the total to those whole packs (OMS-REG-PRCM-ITM-03.5, .6). With no pack
 * size, the total stands alone.
 */
export const totalEntered = (
  draft: QuantityDraft,
  total: number | undefined
): QuantityDraft => {
  if (total === undefined)
    return {
      ...draft,
      numberOfPacks: undefined,
      totalQuantity: undefined,
      enteredTotal: undefined,
      roundedTo: undefined,
    };
  if (draft.packSize === undefined)
    return {
      ...draft,
      totalQuantity: total,
      enteredTotal: total,
      roundedTo: undefined,
    };
  return { ...fromTotal(draft, draft.packSize, total), enteredTotal: total };
};

/**
 * Changing the pack size works the packs out again from the total as the user
 * entered it (`enteredTotal`), so a pack size typed one key at a time gives
 * the same packs as one typed at once. Clearing it clears the packs, since a
 * line with no pack size has none, and leaves the total as entered: with no
 * pack size there is nothing to round it to (OMS-REG-PRCM-ITM-03.3).
 */
export const packSizeEntered = (
  draft: QuantityDraft,
  packSize: number | undefined
): QuantityDraft => {
  if (packSize === undefined)
    return {
      ...draft,
      packSize: undefined,
      numberOfPacks: undefined,
      totalQuantity: draft.enteredTotal ?? draft.totalQuantity,
      roundedTo: undefined,
    };
  const total = draft.enteredTotal ?? draft.totalQuantity;
  if (total === undefined) return { ...draft, packSize, roundedTo: undefined };
  return fromTotal(draft, packSize, total);
};

/** What the rounding note under the quantity says. */
export type RoundingNote = {
  /** The total as the user typed it. */
  from: number;
  /** The total it was rounded up to, which the Total box shows. */
  to: number;
  packs: number;
  packSize: number;
};

/**
 * The rounding note, when rounding up to whole packs changed the total typed
 * (OMS-REG-PRCM-ITM-03.6): "Rounded up from 2,001 to 2,100, to make 21 full
 * packs of 100."
 */
export const roundingNote = (
  draft: QuantityDraft
): RoundingNote | undefined => {
  const { roundedTo, enteredTotal, numberOfPacks, packSize } = draft;
  if (
    roundedTo === undefined ||
    enteredTotal === undefined ||
    numberOfPacks === undefined ||
    packSize === undefined
  )
    return undefined;
  return { from: enteredTotal, to: roundedTo, packs: numberOfPacks, packSize };
};

/**
 * The rounding note as shown: it waits for the cursor to leave Total, as the
 * box does before it shows the rounded total (OMS-REG-PRCM-ITM-03.6).
 */
export const shownRoundingNote = (
  draft: QuantityDraft,
  typingTotal: boolean
): RoundingNote | undefined => (typingTotal ? undefined : roundingNote(draft));

/**
 * The number of packs can't be entered until there is a pack size
 * (OMS-REG-PRCM-ITM-03.12).
 */
export const packsEnabled = (draft: QuantityDraft): boolean =>
  draft.packSize !== undefined;

/**
 * The quantity as it is sent. A pack size with a total always carries its
 * worked-out number of packs, which the server requires.
 */
export const quantityInput = (
  draft: QuantityDraft
): TenderLineQuantityInput => {
  const { packSize, totalQuantity } = draft;
  const numberOfPacks =
    draft.numberOfPacks ??
    (packSize !== undefined && packSize > 0 && totalQuantity !== undefined
      ? wholePacks(totalQuantity, packSize)
      : undefined);
  return {
    packSize: packSize ?? null,
    numberOfPacks: packSize === undefined ? null : (numberOfPacks ?? null),
    totalQuantity:
      packSize !== undefined && numberOfPacks !== undefined
        ? packsTotal(packSize, numberOfPacks)
        : (totalQuantity ?? null),
  };
};

/** Which of the four save states a quantity is in. */
export const quantityState = (
  input: TenderLineQuantityInput
): QuantityState => {
  const { packSize, numberOfPacks, totalQuantity } = input;
  if (packSize != null) return numberOfPacks != null ? 'packs' : 'packSizeOnly';
  return totalQuantity != null ? 'totalOnly' : 'none';
};

/** Whether two quantities save the same values. */
export const sameQuantity = (
  a: TenderLineQuantityInput,
  b: TenderLineQuantityInput
): boolean =>
  (a.packSize ?? null) === (b.packSize ?? null) &&
  (a.numberOfPacks ?? null) === (b.numberOfPacks ?? null) &&
  (a.totalQuantity ?? null) === (b.totalQuantity ?? null);
