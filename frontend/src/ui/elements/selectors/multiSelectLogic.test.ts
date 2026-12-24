import { describe, expect, it } from 'vitest';
import { sameServerOptions, serverModeOptions } from './multiSelectLogic';

const keyOf = (item: { id: string }) => item.id;
const a = { id: 'a' };
const b = { id: 'b' };
const c = { id: 'c' };

describe('serverModeOptions', () => {
  it('passes the page through when every picked item is on it', () => {
    const { options, hidden } = serverModeOptions([a, b], [b], keyOf);
    expect(options).toEqual([a, b]);
    expect([...hidden]).toEqual([]);
  });

  it('adds a picked item missing from the page, so its tag keeps its label', () => {
    const { options } = serverModeOptions([a], [c], keyOf);
    expect(options).toEqual([a, c]);
  });

  it('hides only the added items from the listbox', () => {
    const { hidden } = serverModeOptions([a, b], [b, c], keyOf);
    expect([...hidden]).toEqual(['c']);
  });

  it('matches by key, not by object', () => {
    const { options, hidden } = serverModeOptions([a], [{ id: 'a' }], keyOf);
    expect(options).toEqual([a]);
    expect(hidden.size).toBe(0);
  });

  it('holds the picked items alone while no page has arrived', () => {
    const { options, hidden } = serverModeOptions([], [a, b], keyOf);
    expect(options).toEqual([a, b]);
    expect([...hidden]).toEqual(['a', 'b']);
  });
});

describe('sameServerOptions', () => {
  it('treats a pick on the same page as no change, so the list is kept', () => {
    const page = [a, b];
    expect(
      sameServerOptions(
        serverModeOptions(page, [], keyOf),
        serverModeOptions(page, [a], keyOf)
      )
    ).toBe(true);
  });

  it('treats a pick as no change while a picked item is added off the page', () => {
    const page = [a, b];
    expect(
      sameServerOptions(
        serverModeOptions(page, [c], keyOf),
        serverModeOptions(page, [c, a], keyOf)
      )
    ).toBe(true);
  });

  it('sees a new page as a change, even of the same stores', () => {
    expect(
      sameServerOptions(
        serverModeOptions([a], [], keyOf),
        serverModeOptions([{ id: 'a' }], [], keyOf)
      )
    ).toBe(false);
  });

  it('sees removing a tag added off the page as a change', () => {
    const page = [a];
    expect(
      sameServerOptions(
        serverModeOptions(page, [c], keyOf),
        serverModeOptions(page, [], keyOf)
      )
    ).toBe(false);
  });

  it('sees the same items hidden differently as a change', () => {
    expect(
      sameServerOptions(
        serverModeOptions([a, b], [c], keyOf),
        serverModeOptions([a], [b, c], keyOf)
      )
    ).toBe(false);
  });
});
