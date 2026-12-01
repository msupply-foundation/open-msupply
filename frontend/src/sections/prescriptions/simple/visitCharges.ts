import { round9 } from '@/domain/allocation';
import type { VisitCharge, VisitChargesEvaluation } from '@/plugin-sdk/types';

// A visit's charges on the Simple screen (spec/prescriptions rules ›
// charges): what plugins say the visit is charged on top of its medicines,
// saved as the record's service lines in the visit's one save. Never held:
// worked out afresh from each plugin's evaluation and the record's saved lines
// whenever they're needed.

/** One plugin's part in the visit's charges, as the host has it now. */
export type ChargesPart =
  /** Reading what it needs: Dispense waits. */
  | { kind: 'loading' }
  /** Its read, its evaluation or its form failed: it charges nothing. */
  | { kind: 'failed' }
  | { kind: 'ready'; evaluation: VisitChargesEvaluation };

/** Why Dispense waits for a plugin, if it does. */
export type ChargesBlock =
  { kind: 'loading' } | { kind: 'plugin'; message: string } | undefined;

/**
 * The visit's charges: an edited record's saved lines that no ready plugin
 * manages or charges for, then each ready plugin's own, in contribution
 * order. A plugin still loading, or one that failed, claims nothing, so the
 * saved lines stay; one still loading holds Dispense, before any plugin's
 * own reason.
 */
export const combineCharges = (
  saved: readonly VisitCharge[],
  parts: readonly ChargesPart[]
): { charges: VisitCharge[]; blocked: ChargesBlock } => {
  const ready = parts.flatMap(part =>
    part.kind === 'ready' ? [part.evaluation] : []
  );
  const claimed = new Set(
    ready.flatMap(evaluation => [
      ...evaluation.manages,
      ...evaluation.charges.map(charge => charge.itemId),
    ])
  );
  const message = ready.find(evaluation => evaluation.blocked)?.blocked;
  return {
    charges: [
      ...saved.filter(charge => !claimed.has(charge.itemId)),
      ...ready.flatMap(evaluation => evaluation.charges),
    ],
    blocked: parts.some(part => part.kind === 'loading')
      ? { kind: 'loading' }
      : message
        ? { kind: 'plugin', message }
        : undefined,
  };
};

/** The charges' prices added up. */
export const chargesTotal = (charges: readonly VisitCharge[]): number =>
  charges.reduce((sum, charge) => sum + charge.price, 0);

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

/** An edited record's service lines, as charges. */
export const chargesOfRecord = (lines: readonly ServiceLine[]): VisitCharge[] =>
  serviceLines(lines).map(line => ({
    itemId: line.itemId,
    name: line.itemName,
    price: line.totalBeforeTax,
  }));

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
