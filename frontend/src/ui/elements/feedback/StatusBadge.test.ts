import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { labelToneAttribute } from './StatusBadge';

/*
 * StatusBadge's `labelTone="body"`: the tone's tint with the label in the
 * normal text colour (the tender Plan tab's "Suppliers see these",
 * OMS-REG-PRCM-PLN-05.15). The default keeps the tone mixed into the label.
 * This node run has no DOM to compute styles in, so the two halves are read
 * separately: the attribute the option sets, and the stylesheet rule that
 * attribute selects.
 */

const css = readFileSync(
  new URL('./StatusBadge.module.css', import.meta.url),
  'utf8'
);

/** Each rule's selector and body, in source order. */
const rules = [
  ...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g),
].map(([, selector, body]) => ({
  selector: selector!.trim(),
  body: body!.trim(),
}));
const colourOf = (selector: string) =>
  rules
    .find(rule => rule.selector === selector)
    ?.body.match(/(?:^|;)\s*color:\s*([^;]+)/)?.[1]
    ?.trim();

describe('StatusBadge labelTone', () => {
  it('sets data-label-tone="body" for labelTone="body"', () => {
    expect(labelToneAttribute('body')).toBe('body');
  });

  it('sets nothing by default or for labelTone="tone"', () => {
    expect(labelToneAttribute(undefined)).toBeUndefined();
    expect(labelToneAttribute('tone')).toBeUndefined();
  });

  it('the body label is the normal text colour', () => {
    expect(colourOf(".badge[data-label-tone='body']")).toBe('var(--text-body)');
  });

  it('by default a tone still mixes into the label', () => {
    expect(colourOf(".badge[data-tone='warning']")).toBe(
      'color-mix(in srgb, var(--warning-main) 40%, var(--text-body))'
    );
  });

  it('the body label wins over every tone and appearance rule', () => {
    // Same specificity (a class and an attribute), so it must come last.
    const index = (selector: string) =>
      rules.findIndex(rule => rule.selector === selector);
    const body = index(".badge[data-label-tone='body']");
    for (const rule of rules.filter(r =>
      /\[data-(tone|appearance)=/.test(r.selector)
    ))
      expect(index(rule.selector)).toBeLessThan(body);
  });
});
