import { t, tPlural } from '@/intl';
import type { AllocateUnit } from '@/domain/allocation';

/**
 * What a medicine's amounts are counted in, by name (spec/prescriptions rules
 * › vaccines in doses): "dose" or "doses" for a vaccine counted in doses,
 * pluralised on the figure shown, and with no figure the plural; otherwise
 * the unit as the store set it up, never pluralised by the app (#666), and
 * empty for an item with none.
 */
export const countUnit = (
  counted: { lens: AllocateUnit; unitName: string | null | undefined },
  shown?: number
): string => {
  if (counted.lens.kind !== 'doses') return counted.unitName ?? '';
  return shown === undefined
    ? t('label.doses-plural_other')
    : tPlural('label.doses-plural', shown);
};
