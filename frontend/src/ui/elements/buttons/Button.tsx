import { children, createUniqueId, Show, splitProps, type JSX } from 'solid-js';
import { createRipple } from '../../utils/createRipple';
import { DisabledReason } from '../feedback/DisabledReason';
import reasonStyles from '../feedback/DisabledReason.module.css';
import { Ripple } from './Ripple';
import { ShortcutBadge } from '../keyboard/ShortcutBadge';
import {
  ALT_S,
  ESCAPE,
  ariaKeyshortcuts,
  type Shortcut,
} from '../../utils/shortcuts';
import { createConfirmClaim } from './createConfirmClaim';
import type { ConfirmRole } from '../feedback/dialogConfirm';
// The collapse tiers, shared with <SplitButton> so the two can't drift.
import { collapseTier, type Collapsible } from './collapsible';
import styles from './Button.module.css';

export interface ButtonProps extends JSX.ButtonHTMLAttributes<HTMLButtonElement> {
  icon?: JSX.Element;
  /**
   * Semantic tone (ui-standards #btn-variants). Never named after a colour —
   * the variant maps to palette tokens in the CSS (Carl, 2026-07-09):
   *   'primary'   (default) — the single most important action; filled.
   *   'secondary' — supporting actions (Print, Export, Cancel…); outlined.
   *   'ghost'     — optional/low-priority + inline table actions; text only.
   *   'danger'    — a strong "be careful with this" action (delete, void);
   *                 filled brand-orange tone, not a hard error-red.
   */
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  /**
   * Size (ui-standards #btn-sizes): 'medium' (default) for page/toolbar
   * actions, 'small' for dense tables and compact panels. Medium grows to the
   * touch target at tablet widths; small stays dense.
   */
  size?: 'medium' | 'small';
  /** Which side of the label the icon sits on (mirrors in RTL). */
  iconPosition?: 'start' | 'end';
  /**
   * Busy state: shows a spinner in place of the icon, disables the button and
   * marks it
   *  aria-busy (so a click can't re-fire an in-flight action). */
  loading?: boolean;
  /**
   * Collapse to just the icon to save toolbar space (ui-standards #btn-icons).
   * Opt-in, and only meaningful with an `icon`. The label stays in the DOM
   * (visually hidden), so the button keeps its accessible name — no aria-label
   * needed; pass `title` too, since the standard asks an icon-only button to
   * carry a tooltip.
   *
   *   true     — phone widths (<600px, breakpoints.compact).
   *   'narrow' — the whole narrow-viewport range (≤1023px, breakpoints
   *              .navOverlay). For a header whose action cluster would
   *              otherwise wrap onto a row of its own on a tablet: a row of
   *              chrome costs more there than the labels are worth.
   *
   * Omit to use the app default (COLLAPSIBLE_BY_DEFAULT, currently off);
   * `collapsible={false}` always opts out even if that default flips.
   */
  collapsible?: Collapsible;
  /**
   * The key binding this button answers (spec/keyboard KB-H1, S2). ONE prop
   * drives both the accessible name of the binding (`aria-keyshortcuts`) and
   * the hint badge revealed while Alt or Ctrl is held, so the two can never
   * drift apart (OMS-REG-KBD-01.26).
   *
   * The button does NOT dispatch the key — the screen registers the action
   * (`createAction` / `createAddAction`) and the dispatcher runs it. That
   * split is deliberate: a screen may render two controls for one action (the
   * inbound and internal-order details each have a header SplitButton AND a
   * ghost button in the table's empty slot), and the action's `run` is often
   * broader than one button's click (kdd/keyboard-layer).
   */
  shortcut?: Shortcut;
  /**
   * This button's role in a surrounding `<Dialog>`'s footer, which is how the
   * dialog knows what `Enter` should activate (spec/keyboard KB-E2) and what to
   * contribute to the command palette while it is open.
   *
   * The four `StandardButtons` set this for you — prefer those. Set it by hand
   * only for a confirm with a BESPOKE LABEL, which D55 says must stay a plain
   * `<Button>` rather than become a mislabelled standard one: _Create_,
   * _Delete lines_, _Apply_, _Next step_.
   *
   * Read once at setup: a button does not change its footer role at runtime.
   * Outside a `<Dialog>` it does nothing.
   */
  confirms?: ConfirmRole;
  /**
   * Why this action is withheld — for a permission gate, the permission the
   * user lacks ("You don't have permission to create patients"). Set, it
   * disables the button and shows the reason beside it behind an info mark
   * that opens on tap, focus and hover (ui-standards/validation § permission
   * gating). Use this, not `disabled` + `title`: a hover title never shows on
   * a tablet.
   *
   * The info mark gets `<data-testid>-disabled-reason` when the button has a
   * test id (e2e/TESTIDS.md § Shared ids).
   */
  disabledReason?: string | undefined;
  /**
   * Typed so the reason's info mark can derive its id from it. Still spread
   * onto the <button> with the other attributes.
   */
  'data-testid'?: string | undefined;
}

/*
 * Reusable action button — plain <button> + CSS, no component library. Flat
 * per ui-standards (#btn-variants): filled primary/danger, outlined secondary,
 * text-only ghost; two sizes; a subtle ripple on click (createRipple). Tone +
 * shape live entirely in Button.module.css; this file is just structure.
 */
export const Button = (props: ButtonProps) => {
  const [local, rest] = splitProps(props, [
    'icon',
    'variant',
    'size',
    'iconPosition',
    'loading',
    'collapsible',
    'children',
    'class',
    'type',
    'disabled',
    'onPointerDown',
    'shortcut',
    'confirms',
    'disabledReason',
    'aria-describedby',
    // Applied explicitly below: Solid only compiles `ref` specially when it is
    // a STATIC attribute, so a ref arriving through `{...rest}` would be
    // silently dropped. The dialog confirm-claim depends on getting the
    // element.
    'ref',
  ]);
  // The footer-role claim, if this button declares one. Registers on mount and
  // releases on cleanup, so a <Show>-gated Save & next hands its role back when
  // the gate closes.
  const confirmClaim = createConfirmClaim(() => local.confirms, props);

  /*
   * The binding this button advertises. Derived from the claimed ROLE where
   * the role implies one, so claiming the role IS declaring the binding and
   * there is no second prop to forget:
   *
   *   plain  → Alt+S, the dialog tier's Save (KB-1). The <Dialog> registers
   *   that
   *            binding against whichever button holds this role, so a bespoke
   *            confirm (_Create_, _Delete lines_) advertises it too.
   *   cancel → Escape, which the UA's close request already performs.
   *
   * An explicit `shortcut` still wins, for a control whose binding is nothing
   * to do with a dialog footer (the shared add control's Alt+N).
   *
   * Only when the role was actually CLAIMED, which needs a surrounding
   * <Dialog>. A CancelButton in a page form declares `confirms="cancel"` like
   * every other one, but nothing there answers Escape — advertising it on the
   * badge and in `aria-keyshortcuts` would be telling the user, and assistive
   * technology, about a key that does nothing.
   */
  const shortcut = (): Shortcut | undefined => {
    if (local.shortcut) return local.shortcut;
    if (!confirmClaim.claimed) return undefined;
    if (local.confirms === 'plain') return ALT_S;
    if (local.confirms === 'cancel') return ESCAPE;
    return undefined;
  };
  const ripple = createRipple();
  // JSX-element props are lazy getters: each is read twice below (the <Show>
  // test + the insertion), and raw reads would create the passed element twice
  // per evaluation — resolve once (kdd/solid-reactivity-pitfalls §3).
  const icon = children(() => local.icon);
  const label = children(() => local.children);
  const reasonId = createUniqueId();
  // An empty string withholds nothing — a caller passing `cond ? text : ''`.
  const reason = () => local.disabledReason || undefined;
  const describedBy = () =>
    [local['aria-describedby'], reason() ? reasonId : undefined]
      .filter(Boolean)
      .join(' ') || undefined;

  /*
   * A caller that passes `disabledReason` at all — even as undefined, while
   * the permission is held — gets the button and its info mark wrapped as one
   * item, so the mark sits beside the button in a column (the side panel's
   * record actions) and a page header doesn't measure it as a wrapped action.
   * Decided once at setup, not by the reason's current value: the wrapper
   * never comes or goes, so the <button> stays the same node and keeps focus
   * when the reason toggles. A caller that never passes it gets the bare
   * button, and its layout is unchanged.
   */
  const button = (
    <button
      ref={el => {
        confirmClaim.ref(el);
        if (typeof local.ref === 'function')
          (local.ref as (e: HTMLButtonElement) => void)(el);
      }}
      type={local.type ?? 'button'}
      class={local.class ? `${styles.button} ${local.class}` : styles.button}
      data-variant={local.variant ?? 'primary'}
      data-size={local.size ?? 'medium'}
      data-icon-position={local.iconPosition ?? 'start'}
      // '' = the phone tier, 'narrow' = the whole narrow-viewport range; the
      // CSS matches the bare attribute for the first and the value for the
      // second, so 'narrow' collapses at both widths.
      data-collapsible={collapseTier(local.collapsible)}
      disabled={local.disabled || local.loading || reason() !== undefined}
      aria-busy={local.loading || undefined}
      aria-describedby={describedBy()}
      // The ARIA grammar, not the platform spelling — the badge renders the
      // human form from the same value (KB-M1, OMS-REG-KBD-01.26).
      aria-keyshortcuts={shortcut() ? ariaKeyshortcuts(shortcut()!) : undefined}
      // The badge positions itself against this button; `.button` is already
      // `position: relative` for the ripple, so it is already the positioning
      // context. It is also `overflow: hidden` for the same reason, which is
      // why the badge sits just INSIDE the corner rather than outside it.
      onPointerDown={event => {
        if (local.loading) return;
        ripple.onPointerDown(event);
        if (typeof local.onPointerDown === 'function')
          local.onPointerDown(event);
      }}
      {...rest}
    >
      {/* Spinner replaces the icon while loading. */}
      <Show
        when={local.loading}
        fallback={
          <Show when={icon()}>
            <span class={styles.icon}>{icon()}</span>
          </Show>
        }
      >
        <span class={styles.spinner} aria-hidden="true" />
      </Show>
      <Show when={label()}>
        <span class={styles.label}>{label()}</span>
      </Show>
      <Show when={shortcut()}>
        {shortcut => <ShortcutBadge shortcut={shortcut()} />}
      </Show>
      <Ripple ripples={ripple.ripples()} onDone={ripple.dismiss} />
    </button>
  );
  // Read once on purpose: the wrapper must never come or go (see above).
  const wrapped = 'disabledReason' in props;
  return (
    <Show when={wrapped} fallback={button}>
      <span class={reasonStyles.control} data-reason-control>
        {button}
        <Show when={reason()}>
          {text => (
            <DisabledReason
              id={reasonId}
              text={text()}
              testId={
                props['data-testid']
                  ? `${props['data-testid']}-disabled-reason`
                  : undefined
              }
            />
          )}
        </Show>
      </span>
    </Show>
  );
};
