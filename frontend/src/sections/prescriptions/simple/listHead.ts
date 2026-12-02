import type { LocaleKey } from '@/intl';

/*
 * The line under the list's heading, saying who the list is for
 * (spec/prescriptions ui-surface S9 › the list). A visit in progress is a new
 * dispense for whoever is chosen, or for nobody yet; a dispensed visit being
 * edited, like one open on the screen, says who it was for.
 */
export const whoTheListIsFor = (list: {
  /** Who a visit being edited was for (and their code), when one is. */
  editing?: { forName: string | undefined };
  /** Who is chosen for the visit in progress. */
  forName: string | undefined;
}): { key: LocaleKey; name?: string } => {
  if (list.editing)
    return { key: 'label.for-patient', name: list.editing.forName ?? '' };
  if (list.forName === undefined) return { key: 'label.for-not-chosen-yet' };
  return { key: 'label.new-dispense-for', name: list.forName };
};

/**
 * Whether the list's Dispense (or Save changes) can't be pressed
 * (spec/prescriptions rules › dispensing the visit, › charges): nothing to
 * save, nobody to save it for, Clear still looking, or a plugin's block. A
 * block never stops deleting an edited visit, which charges nothing.
 */
export const dispenseDisabled = (list: {
  hasLines: boolean;
  editing: boolean;
  canDispense: boolean;
  looking: boolean;
  blocked: string | undefined;
}): boolean => {
  const deletes = list.editing && !list.hasLines;
  return (
    (!list.hasLines && !list.editing) ||
    !list.canDispense ||
    list.looking ||
    (list.blocked !== undefined && !deletes)
  );
};

/**
 * Whether the list's foot holds the charges plugins' forms: a visit in
 * progress or being edited with something on it, never a dispensed visit
 * open in the list's place (rules › charges).
 */
export const showsChargesForm = (list: {
  hasLines: boolean;
  openVisit: boolean;
}): boolean => list.hasLines && !list.openVisit;
