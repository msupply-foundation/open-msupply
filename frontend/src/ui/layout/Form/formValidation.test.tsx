/*
 * createFormValidation's `armed` option: a form whose Save button is someone
 * else's (a plugin's settings editor, #3071) is armed by that Save, as its own
 * `arm()` would arm it.
 */
import { describe, expect, it } from 'vitest';
import { createRoot, createSignal } from 'solid-js';
import { createFormValidation, type FieldError } from './formValidation';

const required: FieldError = { id: 'price', label: 'Price', failed: true };

describe('createFormValidation', () => {
  it('holds a required error back until arm()', () => {
    createRoot(() => {
      const validation = createFormValidation(() => [required]);
      expect(validation.valid()).toBe(false);
      expect(validation.errorFor('price')).toBeUndefined();
      validation.arm();
      expect(validation.errorFor('price')).toBeDefined();
    });
  });

  it('shows held-back errors once the outside armed signal turns true', () => {
    createRoot(() => {
      const [saveAttempted, setSaveAttempted] = createSignal(false);
      const validation = createFormValidation(
        () => [{ ...required, message: 'Enter a price', showOnSubmit: true }],
        { armed: saveAttempted }
      );
      expect(validation.armed()).toBe(false);
      expect(validation.errorFor('price')).toBeUndefined();
      setSaveAttempted(true);
      expect(validation.armed()).toBe(true);
      expect(validation.errorFor('price')).toBe('Enter a price');
      expect(validation.visible().map(error => error.id)).toEqual(['price']);
    });
  });
});
