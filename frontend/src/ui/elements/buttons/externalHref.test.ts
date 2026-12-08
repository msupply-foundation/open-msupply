import { describe, expect, it } from 'vitest';
import { isExternalHref } from './externalHref';

describe('isExternalHref', () => {
  it('treats any address with a scheme as outside the app', () => {
    expect(isExternalHref('https://www.openstreetmap.org/?mlat=1')).toBe(true);
    // No `//`: the router's own check would miss these and keep the click in
    // the app, so "Show on map" on Android landed on "Not found".
    expect(isExternalHref('geo:-41.2865,174.7762?q=-41.2865,174.7762')).toBe(
      true
    );
    expect(isExternalHref('mailto:support@msupply.foundation')).toBe(true);
  });

  it('keeps app routes in the app', () => {
    expect(isExternalHref('/store-1/manage/stores')).toBe(false);
    expect(isExternalHref('manage/stores')).toBe(false);
    expect(isExternalHref('../list')).toBe(false);
    expect(isExternalHref('?tab=items')).toBe(false);
  });
});
