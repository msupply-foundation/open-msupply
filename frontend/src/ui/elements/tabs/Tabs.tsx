import {
  For,
  Match,
  Show,
  Switch,
  createEffect,
  createSignal,
  on,
  onCleanup,
  onMount,
  type JSX,
} from 'solid-js';
import * as KTabs from '@kobalte/core/tabs';
import { CheckIcon } from '../../icons';
import type { StepMark } from './stepTabName';
import { createTabViews } from './tabViews';
import styles from './Tabs.module.css';

export type { StepMark } from './stepTabName';

export interface TabDef {
  value: string;
  label: string;
  /**
   * Disable the tab (Kobalte removes it from the roving tabindex and marks it
   * aria-disabled) — e.g. the initialisation mode chooser locks its tabs while
   * a submit is in flight, keeping the strip visible rather than hiding it.
   */
  disabled?: boolean;
  /**
   * Override the auto `tab-<value>` test id (locale-stable e2e hook,
   * e2e/TESTIDS.md). Use when a strip already has a contracted id scheme of
   * its own — e.g. the location picker's `location-fullness-*` filter.
   */
  testId?: string;
  /**
   * Make the tab a step in a record's fixed sequence (a tender's Plan → Items
   * → Source …). `mark` is how far the record has got, worked out by the
   * consumer from its status: it sets aria-current and the connectors.
   * The marker shows a tick once the step's work is done — when it is
   * `done`, or `finished` ahead of the status (a planned tender's Plan with
   * every required field filled in) — and its number otherwise. The open
   * step is ringed. `attention` says what must be fixed before the record
   * can move on, in the tab's accessible name and hover title. `flagged`
   * shows it on the strip: an amber "!" in an amber ring in place of the
   * number (not on a ticked step). The consumer decides when: a tender
   * leaves it off the open step, whose page already says what is missing.
   * The step is still an ordinary tab: it can be opened whatever its mark.
   * Tabs without `step` (a Summary) sit before the steps, set apart.
   */
  step?: {
    mark: StepMark;
    finished?: boolean;
    attention?: string;
    flagged?: boolean;
  };
}

interface TabsProps {
  /** Controlled active tab value. */
  value?: string;
  onValueChange?: (value: string) => void;
  /** Uncontrolled alternative: the tab active on first render. */
  defaultValue?: string;
  class?: string;
  children: JSX.Element;
}

/*
 * Tabs — Kobalte Tabs (headless). We own all the markup + CSS; Kobalte
 * supplies the parts that are tedious to hand-roll correctly and that
 * WCAG 2.2 grades (the same buy the prototype made with Radix Tabs):
 *
 *   - The full WAI-ARIA tabs pattern: role="tablist" / "tab" / "tabpanel",
 *     aria-selected on the active tab, and the tab↔panel aria-controls / id
 *     wiring generated automatically (easy to get subtly wrong by hand).
 *   - Roving tabindex + keyboard nav: ←/→ move between tabs, Home/End jump
 *     to first/last, direction-aware so the arrows flip in RTL. Activation
 *     is automatic (focus selects), the pattern's recommended default.
 *   - Focus management: Tab moves from the selected tab into its panel —
 *     and the panel is only made focusable when it contains no tabbable
 *     element of its own (an upgrade over Radix's always-tabbable panel).
 *   - Inactive panels are unmounted from the DOM (cheap; no hidden work).
 *
 * The primitive is tiny — no positioning / Floating UI — so the cost is
 * minimal; we're buying the a11y contract, not a look. The look is entirely
 * our CSS, including the sliding underline (below).
 */
export const Tabs = (props: TabsProps) => (
  <KTabs.Root
    value={props.value}
    defaultValue={props.defaultValue}
    onChange={props.onValueChange}
    // The root is a STATE boundary, not a layout box — display: contents
    // (styles.root) removes its div from layout so the strip and panels
    // participate directly in the surrounding flex/grid. This is what lets a
    // <Tabs> wrap a <Page> frame from outside (TabList in the header, panels
    // in the body) without breaking the shell column's flex chain.
    class={props.class ? `${styles.root} ${props.class}` : styles.root}
  >
    {props.children}
  </KTabs.Root>
);

/*
 * TabList renders a single underline indicator that SLIDES between labels.
 * Kobalte ships a Tabs.Indicator, but it only re-measures when the selection
 * changes or the selected tab's own box resizes — our strip is centred, so a
 * window resize shifts every tab's offset without changing any tab's size and
 * would strand the underline. So we keep the prototype's approach: measure the
 * active tab's geometry ourselves (the one legit px use — computed layout, not
 * a design token) and translate the bar, re-measuring on tab change and on
 * window resize (which also covers the root-size change at the phone
 * breakpoint).
 *
 * Must render inside a <Tabs> (it reads Kobalte's tabs context). Rendered as
 * the LAST child of a <Header>, it claims the header's bottom edge — see
 * Header.module.css.
 *
 * A strip wider than its box scrolls sideways rather than wrapping, and the
 * selected tab is scrolled into view, so every label stays readable at phone
 * width.
 *
 * Step tabs (TabDef.step) are numbered in order among the steps, and two
 * steps side by side are joined by a connector — solid into a step the record
 * has reached, dotted into one it hasn't. Connectors are aria-hidden siblings
 * of the triggers, like the underline, so the underline spans only the tab.
 * Each step's mark rides its accessible name (stepTabName) and aria-current
 * marks the current step; the marker itself is decoration.
 */
export const TabList = (props: {
  tabs: TabDef[];
  /**
   * Accessible name for the tablist — set it when the strip isn't a page's
   * primary navigation but a labelled control (e.g. the location picker's
   * fullness filter reads "Filter locations by available space").
   */
  label?: string;
}) => {
  const context = KTabs.useTabsContext();
  let listEl: HTMLDivElement | undefined;
  const [pos, setPos] = createSignal<{ left: number; width: number }>();

  const { values, view } = createTabViews(() => props.tabs);

  // Whether the strip runs on past its start or end edge, so the edge fades
  // to say there are more tabs to scroll to. Measured along the reading
  // direction: scrollLeft runs negative right to left.
  const [more, setMore] = createSignal({ start: false, end: false });
  const measureOverflow = () => {
    if (!listEl?.isConnected) return;
    const max = listEl.scrollWidth - listEl.clientWidth;
    const along = Math.abs(listEl.scrollLeft);
    const start = along > 1;
    const end = along < max - 1;
    setMore(now =>
      now.start === start && now.end === end ? now : { start, end }
    );
  };

  // Query the DOM rather than trusting context.selectedTab(): if the tabs
  // array is swapped the context can briefly hold a detached element.
  const measure = () => {
    if (!listEl?.isConnected) return;
    const active = listEl.querySelector<HTMLElement>(
      "[role='tab'][data-selected]"
    );
    if (active) setPos({ left: active.offsetLeft, width: active.offsetWidth });
    measureOverflow();
  };

  // Bring the selected tab into view when the strip overflows, scrolling the
  // strip alone: scrollIntoView would also scroll every box around it, so a
  // strip mounted below the fold would pull the page down to it. Measured
  // from screen positions rather than offsetLeft, so the same arithmetic
  // holds right to left; the tab stops clear of the edge by the strip's
  // scroll-padding.
  const revealSelected = () => {
    if (!listEl?.isConnected || listEl.scrollWidth <= listEl.clientWidth)
      return;
    const tab = listEl.querySelector<HTMLElement>(
      "[role='tab'][data-selected]"
    );
    if (!tab) return;
    const pad =
      parseFloat(getComputedStyle(listEl).scrollPaddingInlineStart) || 0;
    const strip = listEl.getBoundingClientRect();
    const box = tab.getBoundingClientRect();
    if (box.left < strip.left + pad)
      listEl.scrollLeft += box.left - strip.left - pad;
    else if (box.right > strip.right - pad)
      listEl.scrollLeft += box.right - strip.right + pad;
  };

  onMount(() => {
    // Kobalte sets selectedTab in an effect of its own; measure after it.
    queueMicrotask(() => {
      measure();
      revealSelected();
    });
    // Labels reflow when the webfont lands (the prototype's underline sat
    // 1px off until the first interaction) — measure again then.
    document.fonts?.ready.then(measure);
    // Re-measure whenever the strip's own box changes — a ResizeObserver on
    // the list, not a window resize listener: a window listener fires BEFORE
    // sibling which-element swaps it triggers (e.g. the AppShell menu bar
    // docking/undocking at the nav-overlay breakpoint), so it would measure
    // the pre-reflow layout and strand the underline. The observer fires
    // after any reflow of the strip, whatever caused it.
    const observer = new ResizeObserver(measure);
    if (listEl) observer.observe(listEl);
    onCleanup(() => observer.disconnect());
  });
  createEffect(
    on([context.selectedTab, () => props.tabs], measure, { defer: true })
  );
  createEffect(on(context.selectedTab, revealSelected, { defer: true }));

  return (
    <KTabs.List
      ref={listEl}
      class={styles.list}
      data-tab-bar=""
      data-more-start={more().start ? '' : undefined}
      data-more-end={more().end ? '' : undefined}
      aria-label={props.label}
      onScroll={measureOverflow}
    >
      <For each={values()}>
        {value => {
          const tab = () => view(value).tab;
          return (
            <>
              <Show when={view(value).connector}>
                {connector => (
                  <span
                    class={styles.connector}
                    data-reached={connector().reached || undefined}
                    aria-hidden="true"
                  />
                )}
              </Show>
              <KTabs.Trigger
                value={value}
                disabled={tab().disabled}
                class={styles.trigger}
                // Custom id when the strip has its own contracted scheme;
                // otherwise tab-<value> per e2e/TESTIDS.md (value lowercased,
                // spaces → '-').
                data-testid={
                  tab().testId ??
                  `tab-${value.toLowerCase().replace(/\s+/g, '-')}`
                }
                data-step-mark={view(value).stepMark}
                data-step-ticked={view(value).ticked ? '' : undefined}
                data-attention={tab().step?.attention ? '' : undefined}
                data-flagged={view(value).flagged ? '' : undefined}
                aria-current={view(value).ariaCurrent}
                aria-label={view(value).ariaLabel}
              >
                <Show
                  when={tab().step}
                  fallback={
                    <span class={styles.label} data-text={tab().label}>
                      {tab().label}
                    </span>
                  }
                >
                  {/* The note's hover text sits on the step's visible content,
                      hidden from assistive tech: the trigger's aria-label
                      already ends with the note, and a `title` on the trigger
                      would be read again as its description. */}
                  <span
                    class={styles.step}
                    title={tab().step?.attention}
                    aria-hidden="true"
                  >
                    <span class={styles.marker} data-step-marker="">
                      <Switch fallback={view(value).number}>
                        <Match when={view(value).ticked}>
                          <CheckIcon />
                        </Match>
                        <Match when={view(value).flagged}>!</Match>
                      </Switch>
                    </span>
                    <span class={styles.label} data-text={tab().label}>
                      {tab().label}
                    </span>
                  </span>
                </Show>
              </KTabs.Trigger>
            </>
          );
        }}
      </For>
      <span
        class={styles.indicator}
        aria-hidden="true"
        style={
          pos()
            ? {
                transform: `translateX(${pos()!.left}px)`,
                width: `${pos()!.width}px`,
              }
            : { opacity: 0 }
        }
      />
    </KTabs.List>
  );
};

export const TabPanel = (props: {
  value: string;
  /**
   * Extra class for the panel box — e.g. the initialisation chooser, whose
   * strip sits inline in a form column and needs its own gap to the fields
   * below rather than the surrounding page frame's.
   */
  class?: string;
  children: JSX.Element;
}) => {
  const context = KTabs.useTabsContext();
  return (
    // aria-labelledby is passed explicitly: Kobalte fills its trigger-id map
    // in an effect that runs after the initially selected panel renders, so
    // that panel (the one every visit starts on) would get no accessible
    // name (verified against @kobalte/core 0.13.12). Its id scheme is
    // exposed as generateTriggerId, and an explicit prop wins the merge.
    <KTabs.Content
      value={props.value}
      aria-labelledby={context.generateTriggerId(props.value)}
      class={props.class ? `${styles.panel} ${props.class}` : styles.panel}
    >
      {props.children}
    </KTabs.Content>
  );
};
