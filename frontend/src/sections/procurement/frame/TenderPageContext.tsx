import {
  type Component,
  createContext,
  createSignal,
  untrack,
  useContext,
  type Accessor,
  type JSX,
} from 'solid-js';
import type { IconProps } from '@/ui/icons';
import type { PriceBlindState } from '../../procurement-evaluation/priceBlind';
import type { TenderFrameFragment } from '../tender.generated';
import type { StepKey, TabKey, TenderStatus } from './tenderSteps';
import type { SaveTracker } from './saveTracker';

/**
 * A flag on a step's tab: something on it must be fixed before the tender can
 * be confirmed. `count` is how many things, `note` what they are, in words
 * ("Incoterm not filled in"): the step's accessible name and hover title. The
 * strip itself shows an amber "!" in place of the step's number, except on
 * the open step. The stepper shows a flag during Planning only.
 */
export type StepFlag = { count: number; note: string };

/**
 * A stage tab's Next action ("Next: Source"), pinned at the inline end of the
 * page's footer while that tab is open, as the tab's main action. `testId` is
 * the button's test id.
 */
export type NextAction = {
  label: string;
  testId: string;
  onPress: () => void;
  /** The button's icon, as a component so an equal action compares equal. */
  icon?: Component<IconProps>;
};

/**
 * A success message after a status move pressed on any tab ("Tender
 * confirmed. …"), or after uploading to Health Supply Hub, at the top of the
 * page body. It shows while the tender is at `atStatus`, the status the move
 * reached, so the next status move clears it, and until the user dismisses
 * it, where it can be dismissed.
 */
export type PageNotice = {
  /** What happened, in bold ("Tender confirmed."). */
  headline: string;
  /** What that means, after it, if anything. */
  detail?: string;
  testId: string;
  atStatus: TenderStatus;
  /** `warning` when it also lists what didn't happen; `success` otherwise. */
  severity?: 'success' | 'warning';
  /** Lines listed under the text, such as what a download couldn't load. */
  lines?: readonly string[];
  /**
   * Which notice this is, when a tab needs to know: `hshDownload` for a
   * download from Health Supply Hub, whose lines the Source tab's standing
   * warning would otherwise list again.
   */
  kind?: 'hshDownload';
  /** `true` for a message with no Dismiss on Health Supply Hub's stage page:
   * one whose next step is the stage page's own step under it, so there it
   * carries nothing to keep or put away. Every other tab shows it with
   * Dismiss, as it has no such step. */
  keptOnStagePage?: true;
};

/**
 * What the tender page gives every stage tab, through `useTenderPage()`:
 *
 * - `storeId`, `tenderId`: the route's store and tender.
 * - `tender`: the frame's tender data (status, details, finalise reasons).
 *   `undefined` until loaded; read it reactively.
 * - `refetch()`: re-reads the frame's tender after a change that alters it (a
 *   status move, a detail the header shows).
 * - `setStepFlag(step, flag | undefined)`: sets or clears a step's flag. A tab
 *   calls it from an effect, and clears it when it has nothing to fix. A call
 *   with an equal flag changes nothing.
 * - `stepFlags()`: the flags set so far, read by the stepper.
 * - `setStepDone(step, done)`: whether the step's work is done while the
 *   tender is planned (Plan: every required field filled in; Items: at least
 *   one item, none missing anything), so the stepper ticks it without
 *   waiting for confirmation. A tab sets it from an effect once its data has
 *   loaded, so a step never opened has no tick. `stepsDone()` reads them.
 * - `setNextAction(step, action | undefined)`: sets or clears the step's Next
 *   action, which the page shows in its footer while the step's tab is open. A
 *   tab calls it from an effect, and clears it when the action isn't shown and
 *   when the tab closes. A call with an equal action changes nothing.
 * - `setLineCrumb(label | undefined)`: while the Evaluate tab's line page is
 *   open, its "Line n" crumb, after the tender's; the tender's crumb then
 *   returns to the Evaluate list. The line page clears it when it closes.
 * - `setLinePageOpen(open)`: whether the Evaluate tab's line page is open. The
 *   line page sets it as it mounts and clears it when it closes. While it's
 *   open, the line page's own details panel answers Alt+M, so the log's keys
 *   only act while the log is the panel showing.
 * - `priceBlind()`, `setPriceBlind(update)`: the Evaluate line page's Show
 *   prices choice, kept here so it lasts until the user leaves the tender,
 *   across tab switches (rules § price blind evaluation).
 * - `setNotice(notice | undefined)`: sets or clears the success message after
 *   a status move.
 * - `notice()`: that message while it shows (the tender is still at the
 *   status it names).
 * - `logOpen()`, `closeLog()`: whether the log is open in the page's side
 *   panel, and closing it. A tab with a side panel of its own hides it while
 *   the log is open, so the log takes the panel over and closing it returns to
 *   the tab's (S3). Opening the tab's own panel closes the log.
 * - `saves`: each change saved as it is made, straight on the page, goes
 *   through `saves.track`, for the header's save status (saveTracker.ts).
 */
export interface TenderPage {
  storeId: string;
  tenderId: string;
  tender: Accessor<TenderFrameFragment | undefined>;
  refetch: () => void;
  setStepFlag: (step: StepKey, flag: StepFlag | undefined) => void;
  stepFlags: Accessor<Partial<Record<StepKey, StepFlag>>>;
  setStepDone: (step: StepKey, done: boolean) => void;
  stepsDone: Accessor<Partial<Record<StepKey, boolean>>>;
  setNextAction: (step: StepKey, action: NextAction | undefined) => void;
  setLineCrumb: (label: string | undefined) => void;
  setLinePageOpen: (open: boolean) => void;
  priceBlind: Accessor<PriceBlindState>;
  setPriceBlind: (update: (state: PriceBlindState) => PriceBlindState) => void;
  setNotice: (notice: PageNotice | undefined) => void;
  notice: Accessor<PageNotice | undefined>;
  logOpen: Accessor<boolean>;
  closeLog: () => void;
  saves: SaveTracker;
}

const TenderPageContext = createContext<TenderPage>();

/** The page's stage-tab API. Throws outside the tender page. */
export const useTenderPage = (): TenderPage => {
  const page = useContext(TenderPageContext);
  if (!page) throw new Error('useTenderPage is used outside the tender page');
  return page;
};

export const sameFlag = (
  a: StepFlag | undefined,
  b: StepFlag | undefined
): boolean => a?.count === b?.count && a?.note === b?.note;

/** The flags state behind `setStepFlag` and `stepFlags`. */
export const createStepFlags = () => {
  const [stepFlags, setFlags] = createSignal<
    Partial<Record<StepKey, StepFlag>>
  >({});
  // Read untracked: a tab sets its flag from an effect, which must not re-run
  // because another step's flag (or its own) changed.
  const setStepFlag = (step: StepKey, flag: StepFlag | undefined) => {
    const current = untrack(stepFlags);
    if (sameFlag(current[step], flag)) return;
    const { [step]: _removed, ...rest } = current;
    setFlags(flag ? { ...rest, [step]: flag } : rest);
  };
  return { stepFlags, setStepFlag };
};

/** The done state behind `setStepDone` and `stepsDone`. */
export const createStepsDone = () => {
  const [stepsDone, setDone] = createSignal<Partial<Record<StepKey, boolean>>>(
    {}
  );
  // Read untracked, as setStepFlag: a tab sets it from an effect.
  const setStepDone = (step: StepKey, done: boolean) => {
    if (untrack(stepsDone)[step] === done) return;
    setDone(current => ({ ...current, [step]: done }));
  };
  const clearStepsDone = () => setDone({});
  return { stepsDone, setStepDone, clearStepsDone };
};

const sameAction = (
  a: NextAction | undefined,
  b: NextAction | undefined
): boolean =>
  a?.label === b?.label &&
  a?.testId === b?.testId &&
  a?.onPress === b?.onPress &&
  a?.icon === b?.icon;

/**
 * The Next actions behind `setNextAction`, and the open tab's one for the
 * page footer (`nextAction(tab)`): only a step's tab has one.
 */
export const createNextActions = () => {
  const [actions, setActions] = createSignal<
    Partial<Record<StepKey, NextAction>>
  >({});
  const setNextAction = (step: StepKey, action: NextAction | undefined) => {
    const current = actions();
    if (sameAction(current[step], action)) return;
    const { [step]: _removed, ...rest } = current;
    setActions(action ? { ...rest, [step]: action } : rest);
  };
  const nextAction = (tab: TabKey): NextAction | undefined =>
    tab === 'summary' ? undefined : actions()[tab];
  return { setNextAction, nextAction };
};

/** The page's notice shows only while the tender is at the status it names. */
export const visibleNotice = (
  notice: PageNotice | undefined,
  status: TenderStatus | undefined
): PageNotice | undefined =>
  notice && notice.atStatus === status ? notice : undefined;

export const TenderPageProvider = (props: {
  value: TenderPage;
  children: JSX.Element;
}) => (
  <TenderPageContext.Provider value={props.value}>
    {props.children}
  </TenderPageContext.Provider>
);
