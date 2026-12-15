import { createContext, createEffect, onCleanup, useContext } from 'solid-js';

/*
 * How a <Dialog> learns which of its footer buttons confirms it
 * (spec/keyboard KB-E2, kdd/keyboard-layer decision 8).
 *
 * KB-E2: "In a dialog, Enter activates the dialog's confirming action from
 * anywhere in its form — the user need not tab to the button. Which action it
 * activates follows the footer: where a continuing action (Save & next) is
 * present and enabled, Enter activates THAT; otherwise it activates the plain
 * confirming action."
 *
 * `Dialog` takes `actions` as opaque JSX and must stay layout-only
 * (kdd/explicit-composition), so it cannot inspect its footer. Instead it
 * provides this context and each StandardButton CLAIMS ITS ROLE. The button
 * declares its role in the footer; the Dialog reads that role, not a behaviour.
 *
 * ROLE-KEYED SLOTS, not a list, so ordering is deterministic regardless of mount
 * order — SaveAndNextButton is <Show>-gated in several line editors, so a list
 * would put it first or last depending on when the gate flipped.
 *
 * Rejected alternatives (kdd/keyboard-layer): `<Dialog confirm={…}>` at each
 * call site (duplicates the button's disabled state across ~57 dialogs), and
 * `<Button confirms="plain">` (one more thing every future dialog must remember,
 * failing silently when forgotten).
 *
 * CONSEQUENCE: a dialog whose confirm is a bare <Button> gets no Enter. That is
 * intended and documented — the same enforcement shape as check-page-css.
 */

export type ConfirmRole =
  /** OK / Save — the plain confirming action. */
  | 'plain'
  /** Save & next — the continuing confirm, which wins when enabled. */
  | 'continuing'
  /** Cancel. Claimed for its Escape badge and its palette entry, not for Enter. */
  | 'cancel';

export interface ConfirmClaim {
  /**
   * Run the button's action.
   *
   * Implemented by clicking the real element, never by calling `onClick`: native
   * activation fires exactly once, respects `disabled`, and cannot diverge from
   * what a mouse does. That is KB-E4's "a button already activates on Enter;
   * nothing may re-fire it on top of that" — we route through the one activation
   * path rather than adding a second.
   *
   * `focus` moves focus to the button first, as a mouse press does, so a field
   * still holding focus commits (or refuses) its text before the click. If
   * that field then withholds the button, focus goes back to it. For Alt+S
   * and the palette; Enter needs none, as the field commits on Enter.
   */
  activate: (options?: { focus?: boolean }) => void;
  /**
   * Whether the button is currently inert. An ACCESSOR, read at keypress time,
   * so there is no subscription and no remount risk — and it must fold in
   * `loading`, because Button collapses `disabled || loading` and Enter would
   * otherwise re-fire a pending confirm (OMS-REG-KBD-02.14/.15). A button
   * withheld for a permission (`disabledReason`) is inert too.
   */
  disabled: () => boolean;
  /**
   * Why the button is withheld, when it is (`Button`'s `disabledReason`). The
   * dialog's palette Save carries it, so the palette lists Save as unavailable
   * with the same reason the button shows (KB-P6).
   */
  reason: () => string | undefined;
}

export interface DialogConfirmSlots {
  /** Claim a role. Identity-checked on release, so a <Show> swap is safe. */
  claim: (role: ConfirmRole, claim: ConfirmClaim) => void;
  release: (role: ConfirmRole, claim: ConfirmClaim) => void;
  get: (role: ConfirmRole) => ConfirmClaim | undefined;
  /**
   * A field holding text it refused (a date it can't read) reports it, with
   * the reason the confirms show; `undefined` withdraws it. Keyed by any
   * object the field owns.
   */
  refuse: (entry: object, reason: string | undefined) => void;
  /**
   * The first standing refusal's reason. While there is one, the confirms
   * (plain and continuing) are withheld with it, so a click can't go ahead
   * with the value the field refused (ui-standards/inputs § dates).
   */
  refusal: () => string | undefined;
}

export const DialogConfirmContext = createContext<DialogConfirmSlots>();

type ClaimLookup = (role: ConfirmRole) => ConfirmClaim | undefined;

const available = (claim: ConfirmClaim | undefined) =>
  claim && !claim.disabled() ? claim : undefined;

/**
 * KB-E2's choice for Enter: the continuing confirm when it is present and
 * enabled, otherwise the plain one. A disabled action — a withheld one
 * included — is never activated, and Enter then does nothing
 * (OMS-REG-KBD-02.9/.10, OMS-REG-KBD-02.11).
 */
export const enterTarget = (get: ClaimLookup): ConfirmClaim | undefined =>
  available(get('continuing')) ?? available(get('plain'));

/** Alt+S and the palette's Save run the plain confirm only (see Dialog). */
export const saveTarget = (get: ClaimLookup): ConfirmClaim | undefined =>
  available(get('plain'));

/**
 * Whether the palette leaves Save out. A Save withheld for a permission stays
 * listed, as unavailable with its reason (KB-P6); one that is merely disabled
 * (a form not ready, a save in flight) or absent is left out (KB-R1).
 */
export const saveUnlisted = (get: ClaimLookup): boolean => {
  const plain = get('plain');
  return (
    plain === undefined || (plain.disabled() && plain.reason() === undefined)
  );
};

/**
 * The claim surface for a footer button. `undefined` outside a `<Dialog>` — a
 * SaveButton in a page toolbar claims nothing.
 */
export const useDialogConfirm = () => useContext(DialogConfirmContext);

/**
 * Withhold the surrounding dialog's confirms while `reason` is set: a field
 * holding text it refused, so a click can't go ahead without it
 * (ui-standards/inputs § dates). Outside a dialog it does nothing.
 */
export const createDialogRefusal = (reason: () => string | undefined) => {
  const confirm = useDialogConfirm();
  const entry = {};
  createEffect(() => confirm?.refuse(entry, reason()));
  onCleanup(() => confirm?.refuse(entry, undefined));
};

/** A dialog's refusals with `entry`'s set to `reason`, or withdrawn when it is
 * `undefined`. The same map back when nothing changes, so readers don't wake. */
export const withRefusal = (
  prev: ReadonlyMap<object, string>,
  entry: object,
  reason: string | undefined
): ReadonlyMap<object, string> => {
  if (reason === undefined && !prev.has(entry)) return prev;
  if (reason !== undefined && prev.get(entry) === reason) return prev;
  const next = new Map(prev);
  if (reason === undefined) next.delete(entry);
  else next.set(entry, reason);
  return next;
};

/** The reason the confirms show: the first field still refusing. */
export const firstRefusal = (refusals: ReadonlyMap<object, string>) =>
  refusals.values().next().value;
