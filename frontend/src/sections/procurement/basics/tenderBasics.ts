import { t, tPlural } from '@/intl';
import type { SelectOption } from '@/ui/elements/selectors/Select';
import type { FieldError } from '@/ui/layout/Form/formValidation';

// Pure logic behind the New tender and Edit tender window
// (spec/procurement/overview S2): the tender's description and its Method
// choice, asked once and changed in the same window while planning.

/**
 * The Method choice: RFQ, RFT or Direct contracting, one list. The tender
 * keeps the sourcing type and the method apart; a direct-contracting tender
 * has no method.
 */
export type MethodChoice = 'RFQ' | 'RFT' | 'DIRECT_CONTRACTING';
export type SourcingType = 'COMPETITIVE' | 'DIRECT_CONTRACTING';

export type TenderBasics = {
  description: string;
  /** Empty until chosen: the New tender window starts with no method. */
  method: MethodChoice | '';
};

/** The New tender window opens empty, with no method chosen. */
export const EMPTY_BASICS: TenderBasics = { description: '', method: '' };

export type TenderBasicsSource = {
  description: string | null;
  sourcingType: SourcingType;
  method: 'RFQ' | 'RFT' | null;
};

export const methodChoice = (
  tender: Pick<TenderBasicsSource, 'sourcingType' | 'method'>
): MethodChoice | null =>
  tender.sourcingType === 'DIRECT_CONTRACTING'
    ? 'DIRECT_CONTRACTING'
    : tender.method;

/** The Edit tender window starts with the tender's description and method. */
export const basicsOf = (tender: TenderBasicsSource): TenderBasics => ({
  description: tender.description ?? '',
  method: methodChoice(tender) ?? '',
});

/** The sourcing type and method a choice sets. */
export const sourcingAndMethod = (
  choice: MethodChoice
): { sourcingType: SourcingType; method: 'RFQ' | 'RFT' | null } =>
  choice === 'DIRECT_CONTRACTING'
    ? { sourcingType: 'DIRECT_CONTRACTING', method: null }
    : { sourcingType: 'COMPETITIVE', method: choice };

export const methodChoiceLabel = (choice: MethodChoice): string => {
  switch (choice) {
    case 'RFQ':
      return t('tender.plan.method-rfq');
    case 'RFT':
      return t('tender.plan.method-rft');
    case 'DIRECT_CONTRACTING':
      return t('label.direct-contracting');
  }
};

/**
 * RFQ, RFT, then Direct contracting with what it means under it. A
 * direct-contracting tender has one invited supplier at most, so while more
 * are invited the option can't be chosen and its line says why.
 */
export const methodOptions = (invitedSuppliers: number): SelectOption[] => {
  const directBlocked = invitedSuppliers > 1;
  return [
    { value: 'RFQ', label: methodChoiceLabel('RFQ') },
    { value: 'RFT', label: methodChoiceLabel('RFT') },
    {
      value: 'DIRECT_CONTRACTING',
      label: methodChoiceLabel('DIRECT_CONTRACTING'),
      description: directBlocked
        ? tPlural('tender.overview.direct-blocked', invitedSuppliers)
        : t('tender.plan.direct-contracting-helper'),
      disabled: directBlocked,
    },
  ];
};

/**
 * Both fields are required; their messages show once Create or Save is
 * pressed.
 */
export const basicsErrors = (form: TenderBasics): FieldError[] => [
  {
    id: 'description',
    label: t('label.description'),
    failed: form.description.trim() === '',
  },
  { id: 'method', label: t('label.method'), failed: form.method === '' },
];

/** Whether Save would change anything. */
export const basicsChanged = (
  before: TenderBasics,
  after: TenderBasics
): boolean =>
  before.description.trim() !== after.description.trim() ||
  before.method !== after.method;
