/*
 * Whether `href` leaves the app: it starts with a URL scheme (RFC 3986) —
 * `https:`, `geo:`, `mailto:`. Kept apart from LinkButton so it tests without
 * loading the router, which needs a `window`.
 */
export const isExternalHref = (href: string): boolean =>
  /^[a-z][a-z0-9+.-]*:/i.test(href);
