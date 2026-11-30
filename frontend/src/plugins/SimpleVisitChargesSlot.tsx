/*
 * The `prescription.simpleVisitCharges` slot region — the forms of the
 * plugins that charge for a visit, in the foot of the Simple screen's list
 * (spec/plugins sdk-contract § the visit-charges slot, spec/prescriptions
 * ui-surface § S9 › charges).
 *
 * A form only edits its plugin's state for the visit; the host keeps the
 * state and works the charges out from it (./visitChargesHost.ts), so a form
 * that mounts, unmounts or never renders changes nothing about them.
 *
 * Composition follows the other slots: ONE `createMemo` over the ready forms,
 * keyed by which forms there are, so a change to the state or the visit
 * reaches a LIVE form through its getter-bound props and never remounts it
 * (kdd/solid-reactivity-pitfalls). The outlet contributes the
 * no-seam/no-remount/error-isolation guarantees (PluginSlotOutlet).
 */
import { createComponent, createMemo, on, type JSX } from 'solid-js';
import type {
  SimpleVisitChargesFormProps,
  SimpleVisitView,
} from '../plugin-sdk/types';
import { t } from '../intl';
import {
  PluginSlotOutlet,
  type PluginSlotContribution,
} from '../ui/elements/plugins/PluginSlotOutlet';
import type { ChargesEntry } from './visitChargesHost';

type SlotProps = { visit: SimpleVisitView };

export interface SimpleVisitChargesSlotProps {
  visit: SimpleVisitView;
  /** Each contribution as it stands for the visit. */
  entries: readonly ChargesEntry[];
  /** Replace one contribution's state. */
  onState: (key: string, state: unknown) => void;
  /** A contribution's form threw. */
  onFailed: (key: string) => void;
}

export const SimpleVisitChargesSlot = (
  props: SimpleVisitChargesSlotProps
): JSX.Element => {
  const entryOf = (key: string) =>
    props.entries.find(entry => entry.key === key);
  // Which ready contributions have a form: the outlet's list changes only
  // when this does, not with every state.
  const formKeys = createMemo(
    () =>
      props.entries
        .filter(entry => entry.kind === 'ready' && entry.render.Component)
        .map(entry => entry.key)
        .join('\n'),
    undefined
  );
  const contributions = createMemo(
    on(formKeys, keys =>
      (keys ? keys.split('\n') : []).flatMap(key => {
        const entry = entryOf(key);
        const Form = entry?.render.Component;
        if (!Form) return [];
        const Bound = (bound: SlotProps): JSX.Element =>
          createComponent<SimpleVisitChargesFormProps>(Form, {
            get visit() {
              return bound.visit;
            },
            get data() {
              const now = entryOf(key);
              return now?.kind === 'ready' ? now.data : undefined;
            },
            get state() {
              const now = entryOf(key);
              return now?.kind === 'ready' ? now.state : undefined;
            },
            setState: state => props.onState(key, state),
          });
        return [
          {
            id: key,
            Component: Bound,
          } satisfies PluginSlotContribution<SlotProps>,
        ];
      })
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
