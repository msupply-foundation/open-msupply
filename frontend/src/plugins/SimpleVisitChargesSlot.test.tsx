/*
 * eslint-disable solid/reactivity -- this suite drives the region by hand
 * (createRoot + resolving its return value) instead of rendering it, which is
 * the only way to observe what it sets without a DOM. Reading props outside
 * a tracked scope is the assertion here, not a mistake.
 */
/* eslint-disable solid/reactivity */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createRoot, createSignal } from 'solid-js';
import { definePlugin } from '../plugin-sdk/definePlugin';
import { PLUGIN_API_VERSION } from '../plugin-sdk/apiVersion';
import type {
  AnyContribution,
  SimpleVisitChargesProps,
  SimpleVisitView,
  VisitCharge,
} from '../plugin-sdk/types';

/*
 * The visit-charges slot region (spec/plugins sdk-contract § the
 * visit-charges slot): each contribution sets its own charges and block
 * through setters bound to it, the visit reaches a live form, and a form that
 * throws loses its charges and block. The registry runs for real; the session
 * facts `when` reads are the one mocked edge. Fixtures return strings, so
 * this runs without a DOM.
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
import { SimpleVisitChargesSlot } from './SimpleVisitChargesSlot';

const register = (code: string, contributions: readonly AnyContribution[]) =>
  registerPlugin({
    code,
    module: definePlugin({
      manifest: {
        code,
        version: '1.0.0',
        pluginApiVersion: PLUGIN_API_VERSION,
      },
      contributions,
    }),
  });

const charges = (
  id: string,
  Component: (props: SimpleVisitChargesProps) => unknown
): AnyContribution => ({
  slot: 'prescription.simpleVisitCharges',
  id,
  Component: Component as never,
});

const resolve = (value: unknown): unknown =>
  typeof value === 'function'
    ? resolve((value as () => unknown)())
    : Array.isArray(value)
      ? value.map(resolve)
      : value;

const visitWith = (over: Partial<SimpleVisitView> = {}): SimpleVisitView => ({
  patientId: 'patient-1',
  isUnnamedPatient: false,
  editing: false,
  lines: [{ itemId: 'amox', units: 10, price: 1200 }],
  charges: [],
  ...over,
});

const fee: VisitCharge = { itemId: 'fee', name: 'Outpatient fee', price: 5000 };

const mount = (visit: () => SimpleVisitView) => {
  const set: Record<string, readonly VisitCharge[]> = {};
  const blocks: Record<string, string | undefined> = {};
  const failed: string[] = [];
  let render!: () => unknown;
  const dispose = createRoot(disposeRoot => {
    const region = SimpleVisitChargesSlot({
      get visit() {
        return visit();
      },
      onCharges: (key, c) => (set[key] = c),
      onBlocked: (key, message) => (blocks[key] = message),
      onFailed: key => failed.push(key),
    });
    render = () => resolve(region);
    render();
    return disposeRoot;
  });
  return { render, dispose, set, blocks, failed };
};

beforeEach(() => clearPlugins());

describe('SimpleVisitChargesSlot', () => {
  it('renders nothing with no contribution (OMS-REG-DIS-12.410)', () => {
    const { render, dispose, set } = mount(() => visitWith());
    expect(render()).toEqual([]);
    expect(set).toEqual({});
    dispose();
  });

  it('gives each contribution its own setters (OMS-REG-DIS-12.412, .414)', () => {
    register('laos', [
      charges('fees', props => {
        props.setCharges([fee]);
        props.setBlocked('Choose the patient type');
        return 'fees form';
      }),
    ]);
    const { render, dispose, set, blocks } = mount(() => visitWith());
    expect(render()).toEqual(['fees form']);
    expect(set).toEqual({ 'laos.fees': [fee] });
    expect(blocks).toEqual({ 'laos.fees': 'Choose the patient type' });
    dispose();
    // Leaving takes its block away, not its charges: a kept visit keeps them.
    expect(blocks).toEqual({ 'laos.fees': undefined });
    expect(set).toEqual({ 'laos.fees': [fee] });
  });

  it('hands a live form the visit as it changes (OMS-REG-DIS-12.420)', () => {
    let props!: SimpleVisitChargesProps;
    register('laos', [
      charges('fees', p => {
        props = p;
        return 'fees form';
      }),
    ]);
    const [visit, setVisit] = createSignal(visitWith());
    const { dispose } = mount(visit);
    expect(props.visit.charges).toEqual([]);
    setVisit(visitWith({ charges: [fee], editing: true }));
    expect(props.visit.charges).toEqual([fee]);
    expect(props.visit.editing).toBe(true);
    dispose();
  });

  it('drops a form that throws, and only it (OMS-REG-DIS-12.424)', () => {
    register('laos', [
      charges('broken', props => {
        props.setCharges([fee]);
        throw new Error('broken');
      }),
      charges('fine', () => 'fine form'),
    ]);
    const { render, dispose, failed } = mount(() => visitWith());
    const out = render() as unknown[];
    expect(out).toContain('fine form');
    expect(failed).toEqual(['laos.broken']);
    dispose();
  });
});
