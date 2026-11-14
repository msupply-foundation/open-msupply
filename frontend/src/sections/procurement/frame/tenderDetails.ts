import { localisedDate, t, tPlural } from '@/intl';
import { EMPTY_FIELD_VALUE } from '@/domain/customFields/display';
import type { TenderFrameFragment } from '../tender.generated';

// The details row's values (spec/procurement ui-surface S1 § header): the same
// details as the tenders list's default columns, formatted the same way.

type Tender = TenderFrameFragment;

/** RFQ, RFT, or Direct contracting for a direct-contracting tender. */
export const methodText = (
  tender: Pick<Tender, 'sourcingType' | 'method'>
): string => {
  if (tender.sourcingType === 'DIRECT_CONTRACTING')
    return t('label.direct-contracting');
  return tender.method ?? '';
};

export const sourcingTypeText = (
  tender: Pick<Tender, 'sourcingType'>
): string =>
  tender.sourcingType === 'DIRECT_CONTRACTING'
    ? t('label.direct')
    : t('label.competitive');

export type PeriodPart = { unit: 'years' | 'months' | 'days'; count: number };

/** The parts of the contract period it has, largest unit first. */
export const contractPeriodParts = (
  tender: Pick<
    Tender,
    'contractPeriodYears' | 'contractPeriodMonths' | 'contractPeriodDays'
  >
): PeriodPart[] => {
  const parts: PeriodPart[] = [];
  if (tender.contractPeriodYears)
    parts.push({ unit: 'years', count: tender.contractPeriodYears });
  if (tender.contractPeriodMonths)
    parts.push({ unit: 'months', count: tender.contractPeriodMonths });
  if (tender.contractPeriodDays)
    parts.push({ unit: 'days', count: tender.contractPeriodDays });
  return parts;
};

const PERIOD_KEY = {
  years: 'label.contract-years',
  months: 'label.contract-months',
  days: 'label.contract-days',
} as const;

/** The contract period as "2 years 6 months", the parts it has. */
export const contractPeriodText = (
  tender: Pick<
    Tender,
    'contractPeriodYears' | 'contractPeriodMonths' | 'contractPeriodDays'
  >
): string =>
  contractPeriodParts(tender)
    .map(part => tPlural(PERIOD_KEY[part.unit], part.count))
    .join(' ');

/**
 * "One-off purchase", the contract period ("2 years"), or "Until" and the end
 * date. Empty while the tender has no term.
 */
export const termText = (
  tender: Pick<
    Tender,
    | 'term'
    | 'contractPeriodYears'
    | 'contractPeriodMonths'
    | 'contractPeriodDays'
    | 'contractEndDate'
  >
): string => {
  switch (tender.term) {
    case 'ONE_OFF':
      return t('label.one-off-purchase');
    case 'CONTRACT_PERIOD':
      return contractPeriodText(tender);
    case 'CONTRACT_END_DATE':
      return tender.contractEndDate
        ? t('label.until-date', { date: localisedDate(tender.contractEndDate) })
        : '';
    default:
      return '';
  }
};

export const dateText = (value: string | null | undefined): string =>
  value ? localisedDate(value) : '';

/**
 * A details-row value as read: the value, or a dash when it is empty, since a
 * blank beside a label reads as a rendering fault (spec/ui-standards
 * detail-views). The tenders list's cells stay blank, as table cells do.
 */
export const detailText = (value: string | null | undefined): string =>
  value || EMPTY_FIELD_VALUE;

/**
 * The tender's crumb, the page title: its number, then its description when it
 * has one (S1 § header).
 */
export const tenderCrumbLabel = (
  tender: Pick<Tender, 'number' | 'description'>
): string =>
  [String(tender.number), tender.description].filter(Boolean).join(' ');

/**
 * The tender the page shows: the one read, when it belongs to the route's
 * store. A tender belongs to the store it was created in, so another store's
 * reads as not found. The server already answers a tender of another store
 * with a not-found error; this holds the page to the same rule should a read
 * ever return one.
 */
export const tenderOfStore = <T extends Pick<Tender, 'storeId'>>(
  tender: T | undefined,
  storeId: string
): T | undefined => (tender?.storeId === storeId ? tender : undefined);
