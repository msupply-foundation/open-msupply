import { t, tPlural, type LocaleKey } from '@/intl';
import type {
  AdvertisingRoute,
  InvitedSupplier,
  SourcingType,
  TenderStatus,
} from './invitedSuppliers';

// How the tender reaches suppliers, and what the Source tab shows for each
// route (spec/procurement/sourcing ui-surface SR1, rules § advertising route):
// the question while no route is chosen, the route line and its Change
// window, each route's page while no supplier is listed, and the dates card.

export type Route = NonNullable<AdvertisingRoute>;

/**
 * The route the tab works with: the stored route, as the server reads it to
 * confirm and to mark as sent; null while it isn't chosen. A tender made on a
 * server not connected to HSH is stored as sent yourself. Turning the
 * connection off changes no tender's route, so a tender left with no route,
 * or on HSH, keeps it until it is changed. A direct-contracting tender is
 * always sent yourself.
 */
export const effectiveRoute = (
  stored: AdvertisingRoute | undefined,
  sourcingType: SourcingType
): Route | null => {
  if (sourcingType === 'DIRECT_CONTRACTING') return 'OTHER';
  return stored ?? null;
};

/**
 * The route question shows only while a competitive tender has no route, in
 * Planning: one made while the server was connected to HSH.
 */
export const asksRoute = (route: Route | null, status: TenderStatus): boolean =>
  route === null && status === 'PLANNING';

/**
 * The route line ("Sending through Health Supply Hub · Change") shows where
 * there was a choice, from choosing until the tender is sent: a competitive
 * tender on a server connected to HSH, in Planning or Confirmed (with no
 * Change once confirmed: {@link routeChange}). A tender still on HSH after the
 * connection is turned off keeps its line, so in Planning an approver can
 * change it to sent yourself.
 */
export const showsRouteLine = (
  route: Route | null,
  sourcingType: SourcingType,
  hshConnected: boolean,
  status: TenderStatus
): boolean =>
  route !== null &&
  sourcingType === 'COMPETITIVE' &&
  (hshConnected || route === 'HSH') &&
  (status === 'PLANNING' || status === 'CONFIRMED');

/**
 * What follows the route line: Change, while the route can change (in
 * Planning: the route is part of what is confirmed), with the create-and-edit
 * ability; on HSH only for a user who can confirm tenders, as a procurement
 * approver can, and for anyone else the reason; nothing from confirming on.
 */
export type RouteChange = 'change' | 'approver-only' | 'none';

export const routeChange = (
  route: Route | null,
  status: TenderStatus,
  canMutate: boolean,
  canConfirm: boolean
): RouteChange => {
  if (status !== 'PLANNING' || !canMutate) return 'none';
  if (route === 'HSH' && !canConfirm) return 'approver-only';
  return 'change';
};

/**
 * "Sending through **Health Supply Hub**", or "Sending it **yourself**": one
 * whole sentence per route, its emphasis marked inside it.
 */
export const routeLineKey = (route: Route): LocaleKey =>
  route === 'HSH'
    ? 'tender.sourcing.route-line-hsh'
    : 'tender.sourcing.route-line-yourself';

/**
 * The suppliers moving onto HSH removes: every one a user added. None when
 * the tender is already on HSH or stays off it.
 */
export const suppliersRemovedByMove = (
  from: Route | null,
  to: Route,
  suppliers: readonly Pick<InvitedSupplier, 'addedBy'>[]
): number =>
  to === 'HSH' && from !== 'HSH'
    ? suppliers.filter(row => row.addedBy === 'USER').length
    : 0;

/** "The 2 suppliers added here are removed: …", for the Change window. */
export const removedWarning = (count: number): string =>
  tPlural('tender.sourcing.route-removes-suppliers', count);

/**
 * A user who can't confirm tenders is told, before moving a tender onto HSH,
 * that only a procurement approver can move it back.
 */
export const warnsApproverOnly = (
  from: Route | null,
  to: Route,
  canConfirm: boolean
): boolean => to === 'HSH' && from !== 'HSH' && !canConfirm;

/** The route-change request. */
export const routeVariables = (
  storeId: string,
  tenderId: string,
  route: Route
) => ({ storeId, input: { tenderId, advertisingRoute: route } });

// ── Confirm tender ──────────────────────────────────────────────────────────

/**
 * Where Confirm tender sits while planning: in the page's footer when the
 * user sends it, in the page body under the Health Supply Hub stage line
 * (the footer bar has no button on that route), and nowhere until a route is
 * chosen.
 */
export const confirmPlacement = (
  route: Route | null
): 'footer' | 'body' | 'none' =>
  route === 'OTHER' ? 'footer' : route === 'HSH' ? 'body' : 'none';

// ── Sending it yourself with no supplier ────────────────────────────────────

/**
 * "Press Add suppliers above to choose them from mSupply. Then press Review
 * and confirm below.", the buttons' names filled in from their own labels so
 * the line can't drift from them.
 */
export const yourselfLine = (direct: boolean): string =>
  t(
    direct
      ? 'tender.sourcing.yourself-line-direct'
      : 'tender.sourcing.yourself-line',
    {
      add: t(
        direct
          ? 'tender.sourcing.add-supplier'
          : 'tender.sourcing.add-suppliers'
      ),
      confirm: t('tender.sourcing.review-and-confirm'),
    }
  );

// ── Health Supply Hub, stage by stage ───────────────────────────────────────

export type HshStage =
  | 'planning'
  | 'confirmed'
  | 'resume'
  | 'publish'
  | 'expired'
  | 'stopped'
  | 'waiting'
  | 'ready';

/** How far the tender's upload to HSH has got (hsh rules § uploading). */
export type HshUpload = 'none' | 'started' | 'uploaded';

/**
 * What the last check read of the tender on HSH: still a draft, published
 * (Open, or Closed after HSH published it), withdrawn or cancelled there
 * (`stopped`), or not known, before a check answers or when it can't reach
 * HSH.
 */
export type HshPublication = 'draft' | 'published' | 'stopped' | 'unknown';

/**
 * Until quotes are downloaded there are no suppliers to list, so the page
 * says the one step to take now: confirm; upload; carry on with an upload
 * that stopped part-way (`resume`); publish it on HSH, where the upload left
 * it a draft (`publish`: the user invites suppliers and publishes it there,
 * and the next check makes it Advertised); extend its closing date there,
 * where the deadline passed while it was still a draft (`expired`); wait for
 * the deadline; or download, once it has passed or HSH has closed the
 * tender. A tender withdrawn or cancelled on HSH says so (`stopped`).
 *
 * The stage follows what the check read as well as the status: a check by a
 * user who can't change the tender reads HSH without moving it on, so a
 * tender HSH has published can still be Confirmed here.
 */
export const hshStage = (
  status: TenderStatus,
  deadlinePassed: boolean,
  upload: HshUpload = 'none',
  closedOnHsh = false,
  onHsh: HshPublication = 'unknown'
): HshStage => {
  if (status === 'PLANNING') return 'planning';
  if (onHsh === 'stopped' && (status !== 'CONFIRMED' || upload === 'uploaded'))
    return 'stopped';
  if (status === 'CONFIRMED') {
    if (upload === 'started') return 'resume';
    if (upload === 'none') return 'confirmed';
    if (onHsh !== 'published')
      return onHsh === 'draft' && deadlinePassed ? 'expired' : 'publish';
  }
  return deadlinePassed || closedOnHsh ? 'ready' : 'waiting';
};

export const HSH_STAGE_TEXT: Record<
  HshStage,
  { heading: LocaleKey; line: LocaleKey }
> = {
  planning: {
    heading: 'tender.sourcing.hsh-planning-heading',
    line: 'tender.sourcing.hsh-planning-review-publish-line',
  },
  confirmed: {
    heading: 'tender.sourcing.hsh-confirmed-heading',
    line: 'tender.sourcing.hsh-confirmed-publish-line',
  },
  resume: {
    heading: 'tender.sourcing.hsh-confirmed-heading',
    line: 'tender.sourcing.hsh-resume-line',
  },
  publish: {
    heading: 'tender.sourcing.hsh-draft-heading',
    line: 'tender.sourcing.hsh-draft-line',
  },
  expired: {
    heading: 'tender.sourcing.hsh-expired-heading',
    line: 'tender.sourcing.hsh-expired-line',
  },
  stopped: {
    heading: 'tender.sourcing.hsh-stopped-heading',
    line: 'tender.sourcing.hsh-stopped-line',
  },
  waiting: {
    heading: 'tender.sourcing.hsh-waiting-heading',
    line: 'tender.sourcing.hsh-waiting-line',
  },
  ready: {
    heading: 'tender.sourcing.hsh-ready-heading',
    // Names the button to press, in bold ({{start}}…{{end}}, the button's
    // own label as {{download}}), as the tenders prototype has it.
    line: 'tender.sourcing.hsh-ready-press-line',
  },
};

/**
 * The line under the stage's heading. Once bids are ready to download it
 * names Download bids, the button under it, so a user who isn't shown that
 * button (hsh rules § abilities) reads a line that names none.
 */
export const hshStageLine = (
  stage: HshStage,
  downloadShown: boolean
): LocaleKey =>
  stage === 'ready' && !downloadShown
    ? 'tender.sourcing.hsh-ready-view-line'
    : HSH_STAGE_TEXT[stage].line;

/**
 * Whether the band above the stage page holds only Open on Health Supply Hub
 * (hsh ui-surface H2): once bids are ready to download and none are listed
 * yet, HSH's closing date is already in the dates card. A chip for what the
 * heading can't say (HSH not reachable, withdrawn or cancelled) still
 * shows.
 */
export const bandOnlyOpensHsh = (
  onStagePage: boolean,
  stage: HshStage
): boolean => onStagePage && stage === 'ready';

/** Upload to Health Supply Hub is the stage's step from confirming until
 * every part is on HSH. */
export const stageUploads = (stage: HshStage): boolean =>
  stage === 'confirmed' || stage === 'resume';

/** Open on Health Supply Hub is the stage's step while the tender is a draft
 * there, waiting for the user to invite suppliers and publish it, or to
 * extend its closing date first. */
export const stageOpensHsh = (stage: HshStage): boolean =>
  stage === 'publish' || stage === 'expired';

/** The band's Open on Health Supply Hub, beside the status chip: not while
 * the stage page's own is the step, so the page shows it once. */
export const bandOpensHsh = (
  stagePageShown: boolean,
  stage: HshStage
): boolean => !(stagePageShown && stageOpensHsh(stage));

/** Done, then what comes next: the stages that show the greyed-out
 * Uploaded to Health Supply Hub. */
export const stageShowsUploaded = (stage: HshStage): boolean =>
  stageOpensHsh(stage) ||
  stage === 'stopped' ||
  stage === 'waiting' ||
  stage === 'ready';

// ── The dates card ──────────────────────────────────────────────────────────

/** Whole calendar days from `now` to `deadline`, in the user's time zone. */
export const daysUntil = (deadline: Date, now: Date): number => {
  const day = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((day(deadline) - day(now)) / 86_400_000);
};

/** "in 51 days", "tomorrow", "today": counted as the header counts. */
export const countdown = (days: number): string =>
  days <= 0
    ? t('tender.sourcing.countdown-today')
    : days === 1
      ? t('tender.sourcing.countdown-tomorrow')
      : tPlural('tender.sourcing.countdown-days', days);

/**
 * Quotes close's value, "12 Dec 2026 17:00 (in 51 days)": the brackets are
 * the string's, so a language chooses its own punctuation.
 */
export const closesValue = (datetime: string, days: number): string =>
  t('tender.sourcing.dates-quotes-close-value', {
    datetime,
    countdown: countdown(days),
  });

/**
 * Quotes close's value split around its date, so the card can set the date
 * apart from the countdown. The date is marked inside the language's own
 * string, so the order and punctuation stay the language's.
 */
export const closesParts = (
  datetime: string,
  days: number
): { before: string; datetime: string; after: string } => {
  const [start, end] = ['\u0001', '\u0002'];
  const text = t('tender.sourcing.dates-quotes-close-value', {
    datetime: `${start}${datetime}${end}`,
    countdown: countdown(days),
  });
  const [before = '', rest = ''] = text.split(start);
  const [marked = '', after = ''] = rest.split(end);
  return { before, datetime: marked, after };
};

export type DatesCard =
  | {
      kind: 'open';
      /** The date suppliers see it from; undefined reads "When published on
       * Health Supply Hub". */
      advertisedFrom: string | undefined;
      closes: string | undefined;
      days: number | undefined;
    }
  | { kind: 'closed'; closed: string | undefined };

/**
 * The dates card, from confirming on: Advertised from ("When published on
 * Health Supply Hub" until it is Advertised, as suppliers see it from when the
 * user publishes it there; then the date it was advertised) and Quotes close
 * with a countdown. After the deadline, Quotes closed only.
 */
export const datesCard = (
  tender: {
    status: TenderStatus;
    advertisedDatetime?: string | null;
    responseDeadlineDatetime?: string | null;
  },
  now: Date,
  /** HSH's closing date, once a check has read it: it can be changed on
   * HSH, and HSH's is the one suppliers see. */
  hshClosing?: string | null
): DatesCard => {
  const deadline = hshClosing ?? tender.responseDeadlineDatetime ?? undefined;
  if (deadline && new Date(deadline).getTime() < now.getTime())
    return { kind: 'closed', closed: deadline };
  const advertisedFrom =
    tender.status !== 'CONFIRMED' && tender.advertisedDatetime
      ? tender.advertisedDatetime
      : undefined;
  return {
    kind: 'open',
    advertisedFrom,
    closes: deadline,
    days: deadline ? daysUntil(new Date(deadline), now) : undefined,
  };
};
