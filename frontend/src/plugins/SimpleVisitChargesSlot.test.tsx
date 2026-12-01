/*
 * eslint-disable solid/reactivity -- this suite drives the host and region by
 * hand (createRoot + resolving their return values) instead of rendering, the
 * only way to observe them without a DOM. Reading props outside a tracked
 * scope is the assertion here, not a mistake.
 */
/* eslint-disable solid/reactivity */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createRoot, createSignal, onMount } from 'solid-js';
import { definePlugin } from '../plugin-sdk/definePlugin';
import { PLUGIN_API_VERSION } from '../plugin-sdk/apiVersion';
import { visitCharges } from '../plugin-sdk/visitCharges';
import type {
  AnyContribution,
  SimpleVisitChargesFormProps,
  SimpleVisitView,
  VisitCharge,
  VisitChargesDefinition,
} from '../plugin-sdk/types';

/*
 * The visit-charges slot (spec/plugins sdk-contract § the visit-charges slot):
 * the host reads each plugin's data once, keeps the visit's state, and works
 * the charges out from it; a plugin that fails anywhere charges nothing; a
 * form edits the state and never remounts for it. The registry runs for real;
 * the session facts `when` reads are the one mocked edge.
 */

vi.mock('./slotContext', () => ({
  slotContext: () => ({
    storeId: 'store-a',
    storeCode: 'GRY',
    permissions: [],
    storeMode: 'dispensary',
    storePreferences: {},
  }),
}));

import { clearPlugins, registerPlugin } from './registry';
import { createVisitCharges, type ChargeStates } from './visitChargesHost';
import { SimpleVisitChargesSlot } from './SimpleVisitChargesSlot';

const fee: VisitCharge = { itemId: 'fee', name: 'Outpatient fee', price: 5000 };

const register = (
  id: string,
  definition: VisitChargesDefinition<string, { chosen?: string }>,
  code = 'laos'
) =>
  registerPlugin({
    code,
    module: definePlugin({
      manifest: {
        code,
        version: '1.0.0',
        pluginApiVersion: PLUGIN_API_VERSION,
      },
      contributions: [
        {
          slot: 'prescription.simpleVisitCharges',
          id,
          ...visitCharges(definition),
        } as AnyContribution,
      ],
    }),
  });

/** Charges the fee once chosen; holds Dispense until then. */
const fees = (
  overrides: Partial<VisitChargesDefinition<string, { chosen?: string }>> = {}
): VisitChargesDefinition<string, { chosen?: string }> => ({
  load: async () => 'settings',
  initialState: ({ saved }) =>
    saved.some(c => c.itemId === 'fee') ? { chosen: 'fee' } : {},
  evaluate: ({ state }) =>
    state.chosen
      ? { charges: [fee], manages: ['fee'] }
      : { charges: [], manages: ['fee'], blocked: 'Choose' },
  ...overrides,
});

const newVisit = (over: Partial<SimpleVisitView> = {}): SimpleVisitView => ({
  patientId: 'patient-1',
  isUnnamedPatient: false,
  editing: false,
  locked: false,
  lines: [{ itemId: 'amox', units: 10, price: 1200 }],
  ...over,
});

const NO_CHARGES: VisitCharge[] = [];

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

const mount = (
  visit: () => SimpleVisitView = () => newVisit(),
  // One list, as the page's memo hands it, so a start can be recognised
  saved: () => VisitCharge[] = () => NO_CHARGES
) => {
  const [states, setStates] = createSignal<ChargeStates>({});
  const [locked, setLocked] = createSignal(false);
  let host!: ReturnType<typeof createVisitCharges>;
  const dispose = createRoot(disposeRoot => {
    host = createVisitCharges({
      storeId: 'store-a',
      visit,
      saved,
      states,
      setStates: update => setStates(update),
      locked,
    });
    return disposeRoot;
  });
  const entry = () => host.entries()[0];
  return { host, entry, states, setStates, setLocked, dispose };
};

beforeEach(() => clearPlugins());

describe('the host (spec/plugins sdk-contract § the visit-charges slot)', () => {
  it('holds Dispense while a plugin loads, then works its charges out', async () => {
    register('fees', fees());
    const { entry, dispose } = mount();
    expect(entry()?.kind).toBe('loading');
    await settle();
    expect(entry()).toMatchObject({
      kind: 'ready',
      data: 'settings',
      evaluation: { charges: [], blocked: 'Choose' },
    });
    dispose();
  });

  it('works the charges out from the state it keeps, never a copy (OMS-REG-DIS-12.413)', async () => {
    register('fees', fees());
    const { host, entry, setStates, dispose } = mount();
    await settle();
    host.setState('laos.fees', { chosen: 'fee' });
    expect(entry()).toMatchObject({ evaluation: { charges: [fee] } });
    // Dropping the state (Clear, Dispense, someone else chosen) starts it
    // afresh, so nothing chosen for one visit is charged to the next.
    setStates({});
    expect(entry()).toMatchObject({
      evaluation: { charges: [], blocked: 'Choose' },
    });
    dispose();
  });

  it('starts an edit from the record’s service lines (OMS-REG-DIS-12.420)', async () => {
    register('fees', fees());
    const { entry, dispose } = mount(
      () => newVisit({ editing: true }),
      () => [fee]
    );
    await settle();
    expect(entry()).toMatchObject({ state: { chosen: 'fee' } });
    dispose();
  });

  it('ignores a new state while a save is out or unconfirmed', async () => {
    register('fees', fees());
    const { host, entry, setLocked, dispose } = mount();
    await settle();
    setLocked(true);
    host.setState('laos.fees', { chosen: 'fee' });
    expect(entry()).toMatchObject({ evaluation: { charges: [] } });
    dispose();
  });

  it('hands an unchanged visit the same starting state, not a new one', async () => {
    register('fees', fees());
    const [visit, setVisit] = createSignal(newVisit());
    const { entry, dispose } = mount(visit);
    await settle();
    const first = entry()?.kind === 'ready' ? entry() : undefined;
    setVisit(newVisit({ lines: [{ itemId: 'amox', units: 20, price: 2400 }] }));
    const second = entry();
    expect(second?.kind === 'ready' && first?.kind === 'ready').toBe(true);
    if (second?.kind === 'ready' && first?.kind === 'ready')
      expect(second.state).toBe(first.state);
    dispose();
  });

  it('reads each plugin’s data once, however often the visit changes', async () => {
    const load = vi.fn(async () => 'settings');
    register('fees', fees({ load }));
    const [visit, setVisit] = createSignal(newVisit());
    const { dispose } = mount(visit);
    await settle();
    setVisit(newVisit({ patientId: 'patient-2' }));
    await settle();
    expect(load).toHaveBeenCalledTimes(1);
    dispose();
  });

  it('fails a plugin whose load rejects, whose evaluate throws or answers nonsense, or whose form threw (OMS-REG-DIS-12.424)', async () => {
    register(
      'rejects',
      fees({ load: () => Promise.reject(new Error('x')) }),
      'a'
    );
    register(
      'throws',
      fees({
        evaluate: () => {
          throw new Error('boom');
        },
      }),
      'b'
    );
    register(
      'nonsense',
      fees({ evaluate: () => ({ charges: 'no' }) as never }),
      'c'
    );
    register('form', fees(), 'd');
    const { host, dispose } = mount();
    await settle();
    expect(host.entries().find(e => e.key === 'd.form')?.kind).toBe('ready');
    host.formFailed('d.form');
    expect(host.entries().map(e => [e.key, e.kind])).toEqual([
      ['a.rejects', 'failed'],
      ['b.throws', 'failed'],
      ['c.nonsense', 'failed'],
      ['d.form', 'failed'],
    ]);
    dispose();
  });
});

const resolve = (value: unknown): unknown =>
  typeof value === 'function'
    ? resolve((value as () => unknown)())
    : Array.isArray(value)
      ? value.map(resolve)
      : value;

describe('the slot region', () => {
  it('keeps a form that threw in its place, showing the fallback, and charges nothing for it (OMS-REG-DIS-12.424)', async () => {
    register(
      'fees',
      fees({
        Component: () => {
          throw new Error('broken form');
        },
      })
    );
    const { host, dispose } = mount();
    await settle();
    let render!: () => unknown;
    const disposeRegion = createRoot(disposeRoot => {
      const region = SimpleVisitChargesSlot({
        visit: newVisit(),
        get entries() {
          return host.entries();
        },
        onState: host.setState,
        onFailed: host.formFailed,
      });
      render = () => resolve(region);
      return disposeRoot;
    });
    const fallback = render();
    expect(host.entries()[0]).toMatchObject({
      kind: 'failed',
      formFailed: true,
    });
    // The fallback stays once the contribution has failed
    expect(render()).toEqual(fallback);
    expect(JSON.stringify(render())).not.toBe('[]');
    disposeRegion();
    dispose();
  });

  it('renders nothing with no plugin (OMS-REG-DIS-12.410)', () => {
    const dispose = createRoot(disposeRoot => {
      const region = SimpleVisitChargesSlot({
        visit: newVisit(),
        entries: [],
        onState: () => {},
        onFailed: () => {},
      });
      expect(resolve(region)).toEqual([]);
      return disposeRoot;
    });
    dispose();
  });

  it('renders a ready plugin’s form with its state, and a new state never remounts it', async () => {
    let mounts = 0;
    let seen!: SimpleVisitChargesFormProps<string, { chosen?: string }>;
    register(
      'fees',
      fees({
        Component: props => {
          onMount(() => mounts++);
          seen = props;
          return 'fees form';
        },
      })
    );
    const { host, dispose } = mount();
    await settle();
    let render!: () => unknown;
    const disposeRegion = createRoot(disposeRoot => {
      const region = SimpleVisitChargesSlot({
        visit: newVisit(),
        get entries() {
          return host.entries();
        },
        onState: host.setState,
        onFailed: host.formFailed,
      });
      render = () => resolve(region);
      return disposeRoot;
    });
    expect(render()).toEqual(['fees form']);
    expect(seen.data).toBe('settings');
    seen.setState({ chosen: 'fee' });
    render();
    expect(seen.state).toEqual({ chosen: 'fee' });
    expect(mounts).toBe(1);
    disposeRegion();
    dispose();
  });
});
