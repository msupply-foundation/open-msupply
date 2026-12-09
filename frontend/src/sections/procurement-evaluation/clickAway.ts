/*
 * A click away from the Note's box only closes it (spec/procurement/
 * evaluation ui-surface EV2 › evaluator comment). The box is a light-dismiss
 * popover: a press outside closes it, but the click that follows still lands
 * on what was under the pointer, and on a bid's row that opens the bid's
 * panel. While the box is open, this stops that one click.
 *
 * TO-DO: any Popover over a clickable row has the same problem, so this
 * belongs in the library's Popover (#3234). It stays here for this release.
 */

type Target = EventTarget | null;

/**
 * Starts guarding while a box is open; returns the function to call once it
 * closes. A press outside the box, and not on something that `passes`
 * (another bid's Note, which opens its own box), arms the guard, and the
 * click that follows it is stopped before anything under it hears it. The
 * guard stays until that click once the box has closed, as the box closes on
 * the press, before the click; a later press disarms it.
 */
export const guardClickAway = (
  root: EventTarget,
  inside: (target: Target) => boolean,
  passes: (target: Target) => boolean
): (() => void) => {
  let open = true;
  let armed = false;
  const onPointerDown = (event: Event) => {
    if (!open) {
      // A press after the box closed with no click (a drag): that press's
      // click is the user's, so it goes through.
      armed = false;
      detach();
      return;
    }
    armed = !inside(event.target) && !passes(event.target);
  };
  const onClick = (event: Event) => {
    if (armed) {
      event.stopPropagation();
      event.preventDefault();
    }
    armed = false;
    if (!open) detach();
  };
  const detach = () => {
    root.removeEventListener('pointerdown', onPointerDown, true);
    root.removeEventListener('click', onClick, true);
  };
  root.addEventListener('pointerdown', onPointerDown, true);
  root.addEventListener('click', onClick, true);
  return () => {
    open = false;
    if (!armed) detach();
  };
};
