/*
 * The `prescription.simpleVisitCharges` slot region — the seam a plugin's
 * charges form renders into, in the foot of the Simple screen's list
 * (spec/plugins sdk-contract § the visit-charges slot, spec/prescriptions
 * ui-surface § S9 › charges).
 *
 * The host owns the charges: each contribution gets its own `setCharges` and
 * `setBlocked`, bound to its key, and the screen keeps what they set with the
 * visit. Composition follows the payment-form slot: ONE `createMemo` over
 * `visibleContributions`, so mounted contributions keep their identity across
 * unrelated updates, and the visit reaches them through the outlet's
 * getter-bound props, so a change to it updates a LIVE form.
 *
 * A contribution's block goes when it leaves. Its charges go only if it
 * throws (`onError`): a form also leaves when staff go elsewhere in the app,
 * and the visit kept meanwhile keeps its charges.
 */
import { createComponent, createMemo, onCleanup, type JSX } from 'solid-js';
import type {
  SimpleVisitChargesProps,
  SimpleVisitView,
  VisitCharge,
} from '../plugin-sdk/types';
import { t } from '../intl';
import {
  PluginSlotOutlet,
  type PluginSlotContribution,
} from '../ui/elements/plugins/PluginSlotOutlet';
import { contributionId, visibleContributions } from './PluginSlot';

type SlotProps = { visit: SimpleVisitView };

export interface SimpleVisitChargesSlotProps {
  visit: SimpleVisitView;
  /** Replace one contribution's charges, and the saved ones it manages. */
  onCharges: (
    key: string,
    charges: readonly VisitCharge[],
    manages?: readonly string[]
  ) => void;
  /** One contribution's block on Dispense, or undefined for none. */
  onBlocked: (key: string, message: string | undefined) => void;
  /** A contribution threw: drop its charges and block. */
  onFailed: (key: string) => void;
}

export const SimpleVisitChargesSlot = (
  props: SimpleVisitChargesSlotProps
): JSX.Element => {
  const contributions = createMemo(() =>
    visibleContributions('prescription.simpleVisitCharges').map(
      contribution => {
        const key = contributionId(contribution);
        /*
         * Binds the contribution's own setters alongside the outlet's shared
         * slot props, at the contribution's OWN mount, so its cleanup clears
         * only its own block.
         */
        const Bound = (bound: SlotProps): JSX.Element => {
          onCleanup(() => props.onBlocked(key, undefined));
          return createComponent<SimpleVisitChargesProps>(
            contribution.Component,
            {
              get visit() {
                return bound.visit;
              },
              setCharges: (charges, manages) =>
                props.onCharges(key, charges, manages),
              setBlocked: message => props.onBlocked(key, message),
            }
          );
        };
        return {
          id: key,
          Component: Bound,
        } satisfies PluginSlotContribution<SlotProps>;
      }
    )
  );

  return (
    <PluginSlotOutlet
      contributions={contributions()}
      slotProps={() => ({ visit: props.visit })}
      errorFallback={t('error.plugin-unavailable')}
      onError={key => props.onFailed(key)}
    />
  );
};
