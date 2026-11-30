/*
 * The host side of the visit-charges slot (spec/plugins sdk-contract § the
 * visit-charges slot): reads each contribution's data once per screen, keeps
 * nothing of what it charges, and works each one's part out afresh from the
 * visit's state whenever it is asked. The state itself is the caller's to
 * keep (with the visit, so a trip away keeps it), and to drop.
 *
 * A contribution's `load`, `initialState` and `evaluate` are PLUGIN code
 * running in the host's own memos, so each is guarded: one that throws or
 * rejects is that contribution failing, named in diagnostics, and charging
 * nothing — never the screen failing.
 */
import {
  createEffect,
  createMemo,
  createSignal,
  untrack,
  type Accessor,
} from 'solid-js';
import type {
  SimpleVisitView,
  VisitCharge,
  VisitChargesEvaluation,
  VisitChargesRender,
} from '../plugin-sdk/types';
import { recordPluginDiagnostic } from './diagnostics';
import { contributionId, visibleContributions } from './PluginSlot';
import type { RegisteredContribution } from './registry';

/** Each contribution's state for the visit, by contribution key. */
export type ChargeStates = Readonly<Record<string, unknown>>;

type Contribution = RegisteredContribution<'prescription.simpleVisitCharges'>;

type Loaded =
  { kind: 'loading' } | { kind: 'ready'; data: unknown } | { kind: 'failed' };

/** A contribution as it stands for this visit. */
export type ChargesEntry =
  | { key: string; render: VisitChargesRender; kind: 'loading' }
  | {
      key: string;
      render: VisitChargesRender;
      kind: 'failed';
      /** Its form threw: the region keeps its place, showing the fallback. */
      formFailed?: true;
    }
  | {
      key: string;
      render: VisitChargesRender;
      kind: 'ready';
      data: unknown;
      state: unknown;
      evaluation: VisitChargesEvaluation;
    };

const isCharge = (value: unknown): value is VisitCharge => {
  if (typeof value !== 'object' || value === null) return false;
  const { itemId, name, price } = value as Record<string, unknown>;
  return (
    typeof itemId === 'string' &&
    typeof name === 'string' &&
    typeof price === 'number' &&
    Number.isFinite(price)
  );
};

/** What `evaluate` returned, if it is the shape the slot publishes. */
const asEvaluation = (value: unknown): VisitChargesEvaluation | undefined => {
  if (typeof value !== 'object' || value === null) return undefined;
  const { charges, manages, blocked } = value as Record<string, unknown>;
  if (!Array.isArray(charges) || !charges.every(isCharge)) return undefined;
  if (!Array.isArray(manages) || !manages.every(m => typeof m === 'string'))
    return undefined;
  if (blocked !== undefined && typeof blocked !== 'string') return undefined;
  return { charges, manages, ...(blocked ? { blocked } : {}) };
};

export const createVisitCharges = (options: {
  storeId: string;
  /** The visit as the plugins see it. */
  visit: Accessor<SimpleVisitView>;
  /** An edited record's service lines; empty for a new visit. */
  saved: Accessor<readonly VisitCharge[]>;
  states: Accessor<ChargeStates>;
  setStates: (update: (states: ChargeStates) => ChargeStates) => void;
  /** A save is out or unconfirmed: the state can't change. */
  locked: Accessor<boolean>;
}) => {
  const contributions = createMemo(() =>
    visibleContributions('prescription.simpleVisitCharges')
  );
  const [loaded, setLoaded] = createSignal<Readonly<Record<string, Loaded>>>(
    {}
  );
  // A form that threw: its contribution charges nothing for the rest of the
  // screen's life.
  const [formFailed, setFormFailed] = createSignal<ReadonlySet<string>>(
    new Set()
  );

  // Named once each: a failing evaluate fails on every recompute.
  const reported = new Set<string>();
  const fail = (contribution: Contribution, what: string, error: unknown) => {
    const id = `${contributionId(contribution)}:${what}`;
    if (reported.has(id)) return;
    reported.add(id);
    recordPluginDiagnostic({
      level: 'error',
      pluginCode: contribution.pluginCode,
      message: `prescription.simpleVisitCharges "${contributionId(contribution)}" ${what} failed (${String(error)}) — it charges nothing`,
    });
  };

  // Each contribution's data, read once per screen.
  createEffect(() => {
    for (const contribution of contributions()) {
      const key = contributionId(contribution);
      if (untrack(loaded)[key]) continue;
      setLoaded(previous => ({ ...previous, [key]: { kind: 'loading' } }));
      const settle = (next: Loaded) =>
        setLoaded(previous => ({ ...previous, [key]: next }));
      try {
        contribution.load({ storeId: options.storeId }).then(
          data => settle({ kind: 'ready', data }),
          error => {
            fail(contribution, 'load', error);
            settle({ kind: 'failed' });
          }
        );
      } catch (error) {
        fail(contribution, 'load', error);
        settle({ kind: 'failed' });
      }
    }
  });

  // A visit's starting state, kept while what it starts from is the same, so
  // a form that hasn't changed it yet is handed the same state on every
  // recompute (an amount typed, a card read again), never a new one.
  // `initialState` is pure, so a state dropped and started again from the
  // same start is the same state.
  const starts = new Map<
    string,
    { data: unknown; editing: boolean; saved: unknown; state: unknown }
  >();
  const startOf = (
    key: string,
    render: VisitChargesRender,
    data: unknown,
    editing: boolean,
    saved: readonly VisitCharge[]
  ): unknown => {
    const start = starts.get(key);
    if (
      start &&
      start.data === data &&
      start.editing === editing &&
      start.saved === saved
    )
      return start.state;
    const state = render.initialState({ data, editing, saved });
    starts.set(key, { data, editing, saved, state });
    return state;
  };

  const entries = createMemo((): ChargesEntry[] =>
    contributions().map((contribution): ChargesEntry => {
      const key = contributionId(contribution);
      const render: VisitChargesRender = contribution;
      const load = loaded()[key] ?? { kind: 'loading' };
      if (formFailed().has(key))
        return { key, render, kind: 'failed', formFailed: true };
      if (load.kind !== 'ready')
        return {
          key,
          render,
          kind: load.kind === 'loading' ? 'loading' : 'failed',
        };
      const visit = options.visit();
      try {
        const states = options.states();
        const state =
          key in states
            ? states[key]
            : startOf(key, render, load.data, visit.editing, options.saved());
        const evaluation = asEvaluation(
          render.evaluate({ data: load.data, state, visit })
        );
        if (!evaluation) throw new Error('evaluate returned no charges');
        return {
          key,
          render,
          kind: 'ready',
          data: load.data,
          state,
          evaluation,
        };
      } catch (error) {
        fail(contribution, 'evaluate', error);
        return { key, render, kind: 'failed' };
      }
    })
  );

  return {
    entries,
    /**
     * Replace one contribution's state for the visit. Ignored while a save
     * is out or unconfirmed, so what is saved is what the list showed.
     */
    setState: (key: string, state: unknown) => {
      if (untrack(options.locked)) return;
      options.setStates(states => ({ ...states, [key]: state }));
    },
    /** A contribution's form threw: it charges nothing from now on. */
    formFailed: (key: string) => {
      const contribution = untrack(contributions).find(
        c => contributionId(c) === key
      );
      if (contribution)
        fail(contribution, 'form', new Error('its form failed to render'));
      setFormFailed(previous => new Set(previous).add(key));
    },
  };
};
