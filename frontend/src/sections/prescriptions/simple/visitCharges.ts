import { round9 } from '@/domain/allocation';
import type { VisitCharge } from '@/plugin-sdk/types';

// A visit's charges on the Simple screen (spec/prescriptions rules ›
// charges): what a plugin says the visit is charged on top of its medicines,
// saved as the record's service lines in the visit's one save. The host holds
// them, by the contribution that set them, so a kept visit and a form that
// mounts again see the same ones.

/**
 * The visit's charges, by the contribution that set them. `SAVED` holds an
 * edited record's service lines that no contribution manages: a contribution
 * that sets charges takes over the saved lines for the items it manages, and
 * leaves every other line as the record has it. With no plugin they all stay.
 */
export type ChargesBy = Readonly<Record<string, readonly VisitCharge[]>>;

export const SAVED = '';

/** Every charge on the visit: the saved ones, then each contribution's. */
export const allCharges = (by: ChargesBy): VisitCharge[] =>
  Object.values(by).flat();

/** The charges' prices added up. */
export const chargesTotal = (charges: readonly VisitCharge[]): number =>
  charges.reduce((sum, charge) => sum + charge.price, 0);

/**
 * One contribution's charges set. The record's saved lines for the items it
 * manages, and for the items it now charges, are its to replace and go; the
 * rest stay. It keeps its place, so the charges stay in the order the
 * contributions first set them.
 */
export const withCharges = (
  by: ChargesBy,
  key: string,
  charges: readonly VisitCharge[],
  manages: readonly string[] = []
): ChargesBy => {
  const owned = new Set([...manages, ...charges.map(c => c.itemId)]);
  const next: Record<string, readonly VisitCharge[]> = {};
  for (const [k, v] of Object.entries(by)) {
    if (k === SAVED) {
      const kept = v.filter(charge => !owned.has(charge.itemId));
      if (kept.length > 0) next[SAVED] = kept;
    } else next[k] = k === key ? [...charges] : v;
  }
  if (!(key in next)) next[key] = [...charges];
  return next;
};

/**
 * One contribution's charges dropped (its form threw). While a visit is being
 * edited, `saved` is its record's service lines: the ones no remaining
 * contribution charges come back, so a form that fails never deletes a
 * charge the visit was saved with.
 */
export const withoutCharges = (
  by: ChargesBy,
  key: string,
  saved?: ChargesBy
): ChargesBy => {
  if (!(key in by)) return by;
  const { [key]: _gone, [SAVED]: _saved, ...others } = by;
  if (!saved) {
    const kept = by[SAVED];
    return kept ? { [SAVED]: kept, ...others } : others;
  }
  const charged = new Set(
    Object.values(others)
      .flat()
      .map(charge => charge.itemId)
  );
  const back = (saved[SAVED] ?? []).filter(c => !charged.has(c.itemId));
  return back.length > 0 ? { [SAVED]: back, ...others } : others;
};

/** A service line of the record, as the Simple screen reads it. */
interface ServiceLine {
  id: string;
  type: string;
  itemId: string;
  itemName: string;
  totalBeforeTax: number;
}

const serviceLines = <L extends ServiceLine>(lines: readonly L[]): L[] =>
  lines.filter(line => line.type === 'SERVICE');

/** An edit starts with the record's service lines as its charges. */
export const chargesOfRecord = (lines: readonly ServiceLine[]): ChargesBy => {
  const saved = serviceLines(lines).map(line => ({
    itemId: line.itemId,
    name: line.itemName,
    price: line.totalBeforeTax,
  }));
  return saved.length > 0 ? { [SAVED]: saved } : {};
};

/**
 * Dispense's service lines (contract › charges): one per charge, at the price
 * the list showed, with no tax, since the price is the charge.
 */
export const chargesInput = (
  recordId: string,
  charges: readonly VisitCharge[],
  newId: () => string
) =>
  charges.map(charge => ({
    id: newId(),
    invoiceId: recordId,
    itemId: charge.itemId,
    name: charge.name,
    totalBeforeTax: charge.price,
  }));

/**
 * Save changes' service lines (contract › charges): the record's matched to
 * the charges by item. A line with no charge for its item is deleted, a
 * charge with no line is added, and a line whose price or name differs from
 * its charge is updated. `lineIdFor` gives a new line its id, made once per
 * item for the edit, so a save repeated after a lost reply is refused rather
 * than charging twice.
 */
export const chargeChanges = (
  recordId: string,
  lines: readonly ServiceLine[],
  charges: readonly VisitCharge[],
  lineIdFor: (itemId: string) => string
) => {
  const unmatched = [...serviceLines(lines)];
  const insertPrescriptionServiceLines: ReturnType<typeof chargesInput> = [];
  const updatePrescriptionServiceLines: {
    id: string;
    name: string;
    totalBeforeTax: number;
  }[] = [];
  for (const charge of charges) {
    const at = unmatched.findIndex(line => line.itemId === charge.itemId);
    if (at < 0) {
      insertPrescriptionServiceLines.push({
        id: lineIdFor(charge.itemId),
        invoiceId: recordId,
        itemId: charge.itemId,
        name: charge.name,
        totalBeforeTax: charge.price,
      });
      continue;
    }
    const [line] = unmatched.splice(at, 1);
    if (
      round9(line.totalBeforeTax) !== round9(charge.price) ||
      line.itemName !== charge.name
    )
      updatePrescriptionServiceLines.push({
        id: line.id,
        name: charge.name,
        totalBeforeTax: charge.price,
      });
  }
  return {
    insertPrescriptionServiceLines,
    updatePrescriptionServiceLines,
    deletePrescriptionServiceLines: unmatched.map(line => ({ id: line.id })),
  };
};

/** Whether the record charges what the visit's charges say. */
export const chargesSaved = (
  lines: readonly ServiceLine[],
  charges: readonly VisitCharge[]
): boolean => {
  const changes = chargeChanges('', lines, charges, () => '');
  return (
    changes.insertPrescriptionServiceLines.length === 0 &&
    changes.updatePrescriptionServiceLines.length === 0 &&
    changes.deletePrescriptionServiceLines.length === 0
  );
};
