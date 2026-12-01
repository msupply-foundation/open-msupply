import { describe, expect, it } from 'vitest';
import { emptyPageSurfaceAttribute, showsEmptyPage } from './emptyPageState';

const shows = (overrides: Partial<Parameters<typeof showsEmptyPage>[0]> = {}) =>
  showsEmptyPage({
    hasEmptyPage: true,
    loading: false,
    rowCount: 0,
    ...overrides,
  });

describe('showsEmptyPage', () => {
  it('shows once loading has settled with no rows', () => {
    expect(shows()).toBe(true);
  });

  it('does not show while the rows are loading', () => {
    expect(shows({ loading: true })).toBe(false);
  });

  it('does not show once rows arrive', () => {
    expect(shows({ rowCount: 3 })).toBe(false);
  });

  it('does not show without an empty page', () => {
    expect(shows({ hasEmptyPage: false })).toBe(false);
  });
});

describe('emptyPageSurfaceAttribute', () => {
  it('is "page" while the empty page shows on the page surface', () => {
    expect(emptyPageSurfaceAttribute(shows(), 'page')).toBe('page');
  });

  it('is removed once rows arrive', () => {
    expect(
      emptyPageSurfaceAttribute(shows({ rowCount: 1 }), 'page')
    ).toBeUndefined();
  });

  it('is removed while loading', () => {
    expect(
      emptyPageSurfaceAttribute(shows({ loading: true }), 'page')
    ).toBeUndefined();
  });

  it('is left unset by default and for the table surface', () => {
    expect(emptyPageSurfaceAttribute(shows(), undefined)).toBeUndefined();
    expect(emptyPageSurfaceAttribute(shows(), 'table')).toBeUndefined();
  });
});
