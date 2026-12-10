import {
  formatNumber,
  localisedDate,
  localisedDateTime,
  t,
  tPlural,
  type LocaleKey,
} from '@/intl';
import type { TenderFrameFragment } from '../tender.generated';
import { TENDER_STATUSES } from './tenderStatus';

// The tender's details as the page header shows them (spec/procurement
// ui-surface S1 § header), and as the tenders list's columns read them,
// formatted the same way.

type Tender = TenderFrameFragment;
type TenderTerm = NonNullable<Tender['term']>;

// Each term's own name — the Plan tab's Term radios, and the term wherever
// it reads as just its name (One-off purchase, No term). The one place a new
// term value needs a label in sections/; the activity log keeps its own map,
// since domain/ can't import from here.
const TERM_LABEL: Record<TenderTerm, LocaleKey> = {
  ONE_OFF: 'label.one-off-purchase',
  CONTRACT_PERIOD: 'tender.plan.term-contract-period',
  CONTRACT_END_DATE: 'tender.plan.term-contract-end-date',
  NO_TERM: 'tender.plan.term-none',
};

/** The term's own name: "One-off purchase", "No term"… */
export const termLabel = (term: TenderTerm): string => t(TERM_LABEL[term]);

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

type PeriodFields = Pick<
  Tender,
  'contractPeriodYears' | 'contractPeriodMonths'
>;

/**
 * The contract period in whole months, or undefined while it has none. Years,
 * where a row has them, count as 12 months each; days are left out because
 * months can't hold them exactly (as the server's `contract_period_months`).
 */
export const contractPeriodMonths = (
  tender: PeriodFields
): number | undefined => {
  const months =
    (tender.contractPeriodYears ?? 0) * 12 + (tender.contractPeriodMonths ?? 0);
  return months > 0 ? months : undefined;
};

export type PeriodPart = { unit: 'years' | 'months'; count: number };

/** A number of months as years and months, leaving out a part that is 0. */
export const periodParts = (months: number): PeriodPart[] => {
  const parts: PeriodPart[] = [];
  const years = Math.floor(months / 12);
  if (years > 0) parts.push({ unit: 'years', count: years });
  if (months % 12 > 0) parts.push({ unit: 'months', count: months % 12 });
  return parts;
};

const PERIOD_KEY = {
  years: 'label.contract-years',
  months: 'label.contract-months',
} as const;

/**
 * A number of months as "2 years 6 months", "1 year" or "8 months", in the
 * language's own digits.
 */
export const periodText = (months: number): string =>
  periodParts(months)
    .map(part =>
      tPlural(PERIOD_KEY[part.unit], part.count, {
        count: formatNumber(part.count),
      })
    )
    .join(' ');

/** The tender's contract period as years and months; empty while it has none. */
export const contractPeriodText = (tender: PeriodFields): string => {
  const months = contractPeriodMonths(tender);
  return months ? periodText(months) : '';
};

/**
 * "One-off purchase", the contract period ("2 years"), "Until" and the end
 * date, or "No term". Empty while no term is chosen yet.
 */
export const termText = (
  tender: Pick<
    Tender,
    'term' | 'contractPeriodYears' | 'contractPeriodMonths' | 'contractEndDate'
  >
): string => {
  switch (tender.term) {
    case 'CONTRACT_PERIOD':
      return contractPeriodText(tender);
    case 'CONTRACT_END_DATE':
      return tender.contractEndDate
        ? t('label.until-date', { date: localisedDate(tender.contractEndDate) })
        : '';
    case null:
      return '';
    default:
      // One-off purchase and No term read as just their name.
      return termLabel(tender.term);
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

/** "Advertised 17/11/2026": the date the tender went out, with no time. */
const advertisedText = (datetime: string): string =>
  t('tender.details.advertised-date', { date: localisedDate(datetime) });

// The day it went out, as the tenders list shows it; until then the day it is
// planned to.
const advertisementDetail = (tender: FactsTender): string | undefined => {
  if (tender.advertisedDatetime)
    return advertisedText(tender.advertisedDatetime);
  if (tender.plannedAdvertisementDatetime)
    return t('tender.details.advertising-from-date', {
      date: localisedDate(tender.plannedAdvertisementDatetime),
    });
  return undefined;
};

// The deadline still to come, or "closed" once it has passed. Only an
// advertised tender's quotes closed; one never sent out has no stage detail.
const deadlineDetail = (tender: FactsTender, now: Date): string | undefined => {
  if (!tender.responseDeadlineDatetime) return undefined;
  const due = new Date(tender.responseDeadlineDatetime);
  if (due > now)
    return t('tender.details.quotes-due-datetime', {
      datetime: deadlineValue(tender, due, now),
    });
  if (!advertised(tender)) return undefined;
  return t('tender.details.quotes-closed-date', { date: localisedDate(due) });
};

/**
 * The one detail beside the status chip, the one that matters at this stage,
 * as one phrase from one key, so each language chooses the order ("Quotes due
 * 12/11/2026 10:00"): none while planning, the advertisement date once
 * confirmed, then the deadline. None for a tender finalised before it was
 * advertised: it never asked for quotes.
 */
export const stageFact = (
  tender: FactsTender,
  now: Date
): string | undefined => {
  if (tender.status === 'PLANNING') return undefined;
  if (tender.status === 'FINALISED' && !advertised(tender)) return undefined;
  return tender.status === 'CONFIRMED'
    ? advertisementDetail(tender)
    : deadlineDetail(tender, now);
};

export type TenderTag = { kind: 'method' | 'term'; label: string };

/**
 * What kind of tender it is, as a tag on the title's line: the method, or
 * "Direct contracting" for a direct-contracting tender, which has no method.
 * No "Competitive" beside the method: an RFQ or an RFT already means a
 * competitive tender.
 */
export const kindTags = (
  tender: Pick<Tender, 'sourcingType' | 'method'>
): TenderTag[] => {
  if (tender.sourcingType === 'DIRECT_CONTRACTING')
    return [{ kind: 'method', label: t('label.direct-contracting') }];
  return tender.method ? [{ kind: 'method', label: tender.method }] : [];
};

/** A contract period as a tag says it: "2-year contract" in whole years,
 *  else in months, "18-month contract". */
const contractTagText = (tender: PeriodFields): string => {
  const months = contractPeriodMonths(tender);
  if (!months) return '';
  return months % 12 === 0
    ? tPlural('tender.details.n-year-contract', months / 12, {
        count: formatNumber(months / 12),
      })
    : tPlural('tender.details.n-month-contract', months, {
        count: formatNumber(months),
      });
};

/**
 * The term as a tag says it, with no label beside it: "One-off purchase",
 * "3-year contract" or "Contract until 31/12/2027". Empty while the
 * tender has no term, No term included: a tag saying so would tell nothing.
 */
export const termTagText = (tender: FactsTender): string => {
  switch (tender.term) {
    case 'ONE_OFF':
      return termLabel(tender.term);
    case 'CONTRACT_PERIOD':
      return contractTagText(tender);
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
 * The line under the title: the term tag, "Advertised" and the date the tender
 * went out, and our reference, each only when it has a value. None while
 * planning, when they are still drafts on Plan, or when none has a value.
 */
export const termLine = (
  tender: FactsTender
): { term: string; advertised: string; reference: string } | undefined => {
  if (tender.status === 'PLANNING') return undefined;
  const term = termTagText(tender);
  const advertisedDate =
    advertised(tender) && tender.advertisedDatetime
      ? advertisedText(tender.advertisedDatetime)
      : '';
  const reference = tender.reference ?? '';
  return term || advertisedDate || reference
    ? { term, advertised: advertisedDate, reference }
    : undefined;
};

/**
 * The tender's crumb, the page title: its number, a middle dot, then its
 * description, or "Untitled tender" while it has none (S1 § header).
 */
export const tenderCrumbLabel = (
  tender: Pick<Tender, 'number' | 'description'>
): string =>
  `${String(tender.number)} · ${tender.description || t('tender.untitled')}`;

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
 * Once a tender is uploaded, Health Supply Hub owns its dates (spec/procurement
 * hsh rules § checking HSH): where the closing date shows, a note says it is
 * changed there, with HSH's Extend Closing Date. That works only on a
 * published tender, so the note shows from Advertised on (the status a check
 * moves the tender to once HSH publishes it), and not once it is finalised.
 * At Confirmed an uploaded tender is a draft on HSH, whose details HSH
 * doesn't change.
 */
export const closingDateOnHshNote = (
  tender:
    | Pick<Tender, 'status' | 'hshUploadedDatetime' | 'advertisingRoute'>
    | undefined
): string | undefined =>
  tender?.advertisingRoute === 'HSH' &&
  tender.hshUploadedDatetime &&
  reached(tender.status, 'ADVERTISED') &&
  tender.status !== 'FINALISED'
    ? t('tender.details.closing-date-on-hsh')
    : undefined;
