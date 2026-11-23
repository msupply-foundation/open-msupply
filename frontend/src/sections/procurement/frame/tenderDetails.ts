import { localisedDate, localisedDateTime, t, tPlural } from '@/intl';
import type { TenderFrameFragment } from '../tender.generated';
import { TENDER_STATUSES } from './tenderStatus';

// The tender's details as the page header shows them (spec/procurement
// ui-surface S1 § header), and as the tenders list's columns read them,
// formatted the same way.

type Tender = TenderFrameFragment;

/** RFQ, RFT, or Direct contracting for a direct-contracting tender. */
export const methodText = (
  tender: Pick<Tender, 'sourcingType' | 'method'>
): string => {
  if (tender.sourcingType === 'DIRECT_CONTRACTING')
    return t('label.direct-contracting');
  return tender.method ?? '';
};

/**
 * The word for what a supplier sends back: a bid on a competitive RFT, a
 * quote on an RFQ or a direct-contracting tender. The tender page sets it as
 * the wording context (`setWordingContext`), so every tender string with a
 * `_bid` variant says "bid" on an RFT.
 */
export const responseWording = (
  tender: Pick<Tender, 'sourcingType' | 'method'>
): 'bid' | undefined =>
  tender.sourcingType === 'COMPETITIVE' && tender.method === 'RFT'
    ? 'bid'
    : undefined;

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

const reached = (
  status: Tender['status'],
  milestone: Tender['status']
): boolean =>
  TENDER_STATUSES.indexOf(status) >= TENDER_STATUSES.indexOf(milestone);

/**
 * Whether the tender went out to suppliers. Every status from Advertised on
 * says so, except Finalised: a tender can be finalised before it is ever
 * advertised, and only its advertised date tells.
 */
const advertised = (tender: FactsTender): boolean =>
  tender.status === 'FINALISED'
    ? tender.advertisedDatetime != null
    : reached(tender.status, 'ADVERTISED');

/** Calendar days from `now` to `due`, in the browser's time zone. */
export const calendarDaysUntil = (due: Date, now: Date): number => {
  const day = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((day(due) - day(now)) / 86_400_000);
};

export type TenderFact = {
  kind: 'method' | 'reference' | 'advertisement' | 'deadline' | 'term';
  label: string;
  value: string;
};

export type FactsTender = Pick<
  Tender,
  | 'status'
  | 'sourcingType'
  | 'method'
  | 'reference'
  | 'plannedAdvertisementDatetime'
  | 'advertisedDatetime'
  | 'responseDeadlineDatetime'
  | 'term'
  | 'contractPeriodYears'
  | 'contractPeriodMonths'
  | 'contractPeriodDays'
  | 'contractEndDate'
>;

/** A deadline still to come, with "(in 3 days)" once it is advertised. */
const deadlineValue = (tender: FactsTender, due: Date, now: Date): string => {
  const datetime = localisedDateTime(due);
  if (!advertised(tender)) return datetime;
  const days = calendarDaysUntil(due, now);
  if (days === 0) return t('tender.details.due-today', { datetime });
  if (days === 1) return t('tender.details.due-tomorrow', { datetime });
  if (days < 15)
    return tPlural('tender.details.due-in-days', days, { datetime });
  return datetime;
};

/**
 * A detail that can also stand beside the status, where its label and value
 * read as one phrase from one key, so each language chooses the order. A
 * detail that never stands there (a deadline that passed before the tender
 * went out) has no phrase.
 */
type StageDetail = TenderFact & {
  kind: 'advertisement' | 'deadline';
  text?: string;
};

// The day it went out, as the status history and the tenders list show it;
// until then the day it is planned to.
const advertisementDetail = (tender: FactsTender): StageDetail | undefined => {
  if (tender.advertisedDatetime) {
    const date = localisedDate(tender.advertisedDatetime);
    return {
      kind: 'advertisement',
      label: t('tender.details.advertised'),
      value: date,
      text: t('tender.details.advertised-date', { date }),
    };
  }
  if (tender.plannedAdvertisementDatetime) {
    const date = localisedDate(tender.plannedAdvertisementDatetime);
    return {
      kind: 'advertisement',
      label: t('tender.details.advertising-from'),
      value: date,
      text: t('tender.details.advertising-from-date', { date }),
    };
  }
  return undefined;
};

const deadlineDetail = (
  tender: FactsTender,
  now: Date
): StageDetail | undefined => {
  if (!tender.responseDeadlineDatetime) return undefined;
  const due = new Date(tender.responseDeadlineDatetime);
  if (due > now) {
    const datetime = deadlineValue(tender, due, now);
    return {
      kind: 'deadline',
      label: t('tender.details.quotes-due'),
      value: datetime,
      text: t('tender.details.quotes-due-datetime', { datetime }),
    };
  }
  const date = localisedDate(due);
  // Only an advertised tender's quotes closed; one never sent out just had a
  // deadline.
  return advertised(tender)
    ? {
        kind: 'deadline',
        label: t('tender.details.quotes-closed'),
        value: date,
        text: t('tender.details.quotes-closed-date', { date }),
      }
    : {
        kind: 'deadline',
        label: t('tender.plan.quote-deadline'),
        value: date,
      };
};

/**
 * The tender's details for the status chip's popover, each only when it has a
 * value: method, our reference, advertisement date, deadline and term. Dates
 * have no time, except a deadline still to come.
 */
export const tenderFacts = (tender: FactsTender, now: Date): TenderFact[] => {
  const facts: TenderFact[] = [];
  const method = methodText(tender);
  if (method)
    facts.push({ kind: 'method', label: t('label.method'), value: method });
  if (tender.reference)
    facts.push({
      kind: 'reference',
      label: t('label.our-reference'),
      value: tender.reference,
    });
  for (const detail of [
    advertisementDetail(tender),
    deadlineDetail(tender, now),
  ])
    if (detail)
      facts.push({
        kind: detail.kind,
        label: detail.label,
        value: detail.value,
      });
  const term = termText(tender);
  if (term) facts.push({ kind: 'term', label: t('label.term'), value: term });
  return facts;
};

/**
 * The one detail beside the status chip, the one that matters at this stage,
 * as one phrase ("Quotes due 12/11/2026 10:00"): none while planning, the
 * advertisement date once confirmed, then the deadline. None for a tender
 * finalised before it was advertised: it never asked for quotes.
 */
export const stageFact = (
  tender: FactsTender,
  now: Date
): { kind: StageDetail['kind']; text: string } | undefined => {
  if (tender.status === 'PLANNING') return undefined;
  if (tender.status === 'FINALISED' && !advertised(tender)) return undefined;
  const detail =
    tender.status === 'CONFIRMED'
      ? advertisementDetail(tender)
      : deadlineDetail(tender, now);
  return detail?.text ? { kind: detail.kind, text: detail.text } : undefined;
};

export type TenderTag = { kind: 'method' | 'sourcing' | 'term'; label: string };

/**
 * What kind of tender it is, as tags on the title's line: the method and
 * "Competitive", or "Direct contracting" alone for a direct-contracting
 * tender, which has no method.
 */
export const kindTags = (
  tender: Pick<Tender, 'sourcingType' | 'method'>
): TenderTag[] => {
  if (tender.sourcingType === 'DIRECT_CONTRACTING')
    return [{ kind: 'method', label: t('label.direct-contracting') }];
  const tags: TenderTag[] = [];
  if (tender.method) tags.push({ kind: 'method', label: tender.method });
  tags.push({ kind: 'sourcing', label: t('label.competitive') });
  return tags;
};

/**
 * The term as a tag says it, with no label beside it: "One-off purchase",
 * "Contract for 3 years" or "Contract until 31/12/2027". Empty while the
 * tender has no term.
 */
export const termTagText = (tender: FactsTender): string => {
  switch (tender.term) {
    case 'ONE_OFF':
      return t('label.one-off-purchase');
    case 'CONTRACT_PERIOD': {
      const period = contractPeriodText(tender);
      return period ? t('tender.details.contract-for', { period }) : '';
    }
    case 'CONTRACT_END_DATE':
      return tender.contractEndDate
        ? t('tender.details.contract-until', {
            date: localisedDate(tender.contractEndDate),
          })
        : '';
    default:
      return '';
  }
};

/**
 * The line under the title: the term tag and our reference, each only when it
 * has a value. None while planning, when both are still drafts on Plan, or
 * when neither has a value.
 */
export const termLine = (
  tender: FactsTender
): { term: string; reference: string } | undefined => {
  if (tender.status === 'PLANNING') return undefined;
  const term = termTagText(tender);
  const reference = tender.reference ?? '';
  return term || reference ? { term, reference } : undefined;
};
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

/**
 * A tab's locked notice from Confirmed on: who confirmed the tender and when,
 * then what that tab has locked and what can still change, in the tab's own
 * words (`key`).
 */
export const confirmedNotice = (
  key: 'tender.plan.confirmed-notice' | 'tender.items.confirmed-notice',
  tender: Pick<Tender, 'confirmedBy' | 'confirmedDatetime'> | undefined
): string =>
  t(key, {
    user: tender?.confirmedBy?.username ?? '',
    datetime: tender?.confirmedDatetime
      ? localisedDateTime(tender.confirmedDatetime)
      : '',
  });
