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

/**
 * A flag on a step's tab: something on it must be fixed before the tender can
 * be confirmed. `count` is how many things, `note` the words on the tab
 * ("Plan · 2 to fix"). The stepper shows a flag during Planning only.
 */
export type StepFlag = { count: number; note?: string };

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
 * confirmed. …"), or after uploading to Health Supply Hub: at the top of the
 * page body, or in the Source tab's own flow on Source. It shows while the
 * tender is at `atStatus`, the status the move reached, so the next status
 * move clears it, and until the user dismisses it.
 */
export type PageNotice = {
  text: string;
  testId: string;
  atStatus: TenderStatus;
};

/**
 * What the tender page gives every stage tab, through `useTenderPage()`:
 *
 * - `storeId`, `tenderId`: the route's store and tender.
 * - `tender`: the frame's tender data (status, details, finalise reasons,
 *   status history). `undefined` until loaded; read it reactively.
 * - `refetch()`: re-reads the frame's tender after a change that alters it (a
 *   status move, a detail the header shows).
 * - `setStepFlag(step, flag | undefined)`: sets or clears a step's flag. A tab
 *   calls it from an effect, and clears it when it has nothing to fix. A call
 *   with an equal flag changes nothing.
 * - `stepFlags()`: the flags set so far, read by the stepper.
 * - `setNextAction(step, action | undefined)`: sets or clears the step's Next
 *   action, which the page shows in its footer while the step's tab is open. A
 *   tab calls it from an effect, and clears it when the action isn't shown and
 *   when the tab closes. A call with an equal action changes nothing.
 * - `setLineCrumb(label | undefined)`: while the Evaluate tab's line page is
 *   open, its "Line n" crumb, after the tender's; the tender's crumb then
 *   returns to the Evaluate list. The line page clears it when it closes.
 * - `priceBlind()`, `setPriceBlind(update)`: the Evaluate line page's Show
 *   prices choice, kept here so it lasts until the user leaves the tender,
 *   across tab switches (rules § price blind evaluation).
 * - `setNotice(notice | undefined)`: sets or clears the success message after
 *   a status move.
 * - `notice()`: that message while it shows (the tender is still at the
 *   status it names). The page draws it on every tab but Source, which draws
 *   it in its own flow.
 */
export interface TenderPage {
  storeId: string;
  tenderId: string;
  tender: Accessor<TenderFrameFragment | undefined>;
  refetch: () => void;
  setStepFlag: (step: StepKey, flag: StepFlag | undefined) => void;
  stepFlags: Accessor<Partial<Record<StepKey, StepFlag>>>;
  setNextAction: (step: StepKey, action: NextAction | undefined) => void;
  setLineCrumb: (label: string | undefined) => void;
  priceBlind: Accessor<PriceBlindState>;
  setPriceBlind: (update: (state: PriceBlindState) => PriceBlindState) => void;
  setNotice: (notice: PageNotice | undefined) => void;
  notice: Accessor<PageNotice | undefined>;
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
    tab === 'summary' || tab === 'log' ? undefined : actions()[tab];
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
