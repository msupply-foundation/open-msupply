import {
  createContext,
  createSignal,
  useContext,
  type Accessor,
  type JSX,
} from 'solid-js';
import type { TenderFrameFragment } from '../tender.generated';
import type { StepKey } from './tenderSteps';

/**
 * A flag on a step's tab: something on it must be fixed before the tender can
 * be confirmed. `count` is how many things, `note` the words on the tab
 * ("Plan · 2 to fix"). The stepper shows a flag during Planning only.
 */
export type StepFlag = { count: number; note?: string };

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
 */
export interface TenderPage {
  storeId: string;
  tenderId: string;
  tender: Accessor<TenderFrameFragment | undefined>;
  refetch: () => void;
  setStepFlag: (step: StepKey, flag: StepFlag | undefined) => void;
  stepFlags: Accessor<Partial<Record<StepKey, StepFlag>>>;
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
  const setStepFlag = (step: StepKey, flag: StepFlag | undefined) => {
    const current = stepFlags();
    if (sameFlag(current[step], flag)) return;
    const { [step]: _removed, ...rest } = current;
    setFlags(flag ? { ...rest, [step]: flag } : rest);
  };
  return { stepFlags, setStepFlag };
};

export const TenderPageProvider = (props: {
  value: TenderPage;
  children: JSX.Element;
}) => (
  <TenderPageContext.Provider value={props.value}>
    {props.children}
  </TenderPageContext.Provider>
);
