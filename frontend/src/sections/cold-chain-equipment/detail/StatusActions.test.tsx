import { createRoot, type JSX } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StatusActions } from './StatusActions';

/*
 * The detail's status action (spec/cold-chain-equipment ui-surface S2 § page
 * actions; rules › permissions; OMS-REG-CCE-06.49). Recording a status needs
 * ASSET_MUTATE or ASSET_STATUS_MUTATE. Button and SplitButton are stand-ins
 * that record their props, so these run without a DOM. The SplitButton
 * applies `disabledReason` to the main half and the caret alike
 * (splitButtonState.test.ts), so passing it is what closes both halves.
 */

interface ButtonProps {
  'data-testid'?: string;
  disabledReason?: string;
}
interface SplitButtonProps {
  testId?: string;
  disabledReason?: string;
}

const buttons: ButtonProps[] = [];
const splitButtons: SplitButtonProps[] = [];
const held = new Set<string>();

vi.mock('@/store/storeContext', () => ({
  hasPermission: (permission: string) => held.has(permission),
}));
vi.mock('@/intl', () => ({ t: (key: string) => key }));
vi.mock('@/ui/icons', () => ({ PlusCircleIcon: () => null }));
vi.mock('@/ui/elements/buttons/Button', () => ({
  Button: (props: ButtonProps) => {
    buttons.push(props);
    return 'button';
  },
}));
vi.mock('@/ui/elements/buttons/SplitButton', () => ({
  SplitButton: (props: SplitButtonProps) => {
    splitButtons.push(props);
    return 'split-button';
  },
}));
vi.mock('./UpdateStatusModal', () => ({ UpdateStatusModal: () => null }));
vi.mock('./TemperatureMappingModal', () => ({
  TemperatureMappingModal: () => null,
}));

afterEach(() => {
  buttons.length = 0;
  splitButtons.length = 0;
  held.clear();
});

/** What a Show (or any accessor) currently renders. */
const resolve = (value: unknown): unknown =>
  typeof value === 'function' ? resolve((value as () => unknown)()) : value;

const REASON = 'messages.update-equipment-status-not-allowed';

/** Renders the action and returns the reason its control was given. */
const reasonFor = (isColdRoom: boolean, permissions: string[]) => {
  permissions.forEach(p => held.add(p));
  return createRoot(dispose => {
    const rendered = StatusActions({
      storeId: 'store-a',
      assetId: 'asset-a',
      isColdRoom,
      onRecorded: () => {},
    }) as unknown as JSX.Element[];
    const control = resolve(rendered[0]);
    const props = isColdRoom ? splitButtons.at(-1) : buttons.at(-1);
    dispose();
    expect(control).toBe(isColdRoom ? 'split-button' : 'button');
    expect(props).toBeDefined();
    return props!.disabledReason;
  });
};

describe('StatusActions permission gate (OMS-REG-CCE-06.49)', () => {
  for (const [kind, isColdRoom] of [
    ['Update status', false],
    ['the cold room split button', true],
  ] as const) {
    describe(kind, () => {
      it('is enabled with no mark for a user holding only ASSET_STATUS_MUTATE', () => {
        expect(reasonFor(isColdRoom, ['ASSET_STATUS_MUTATE'])).toBeUndefined();
      });

      it('is enabled with no mark for a user holding ASSET_MUTATE', () => {
        expect(reasonFor(isColdRoom, ['ASSET_MUTATE'])).toBeUndefined();
      });

      it('is disabled with the reason for a user holding neither', () => {
        expect(reasonFor(isColdRoom, ['ASSET_QUERY'])).toBe(REASON);
      });
    });
  }
});
