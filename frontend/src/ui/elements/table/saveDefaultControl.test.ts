import { describe, expect, it } from 'vitest';
import { saveDefaultControl } from './saveDefaultControl';

// OMS-REG-IMM-01.81 (ui-standards/tables.md § Save as default): the e2e suite
// checks the rendered control; this pins the rule behind it.
describe('saveDefaultControl', () => {
  it('is disabled with its reason when there is one', () => {
    expect(
      saveDefaultControl(
        "You don't have permission to edit central data",
        false
      )
    ).toEqual({
      disabled: true,
      reason: "You don't have permission to edit central data",
    });
  });

  it('is enabled with no reason when the user can save', () => {
    expect(saveDefaultControl(undefined, false)).toEqual({
      disabled: false,
      reason: undefined,
    });
  });

  it('treats an empty reason as none', () => {
    expect(saveDefaultControl('', false)).toEqual({
      disabled: false,
      reason: undefined,
    });
  });

  it('is disabled with no reason while a save runs', () => {
    expect(saveDefaultControl(undefined, true)).toEqual({
      disabled: true,
      reason: undefined,
    });
  });
});
