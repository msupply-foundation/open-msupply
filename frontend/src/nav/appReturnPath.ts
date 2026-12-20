/*
 * Where Configure's "Back to app" goes (#3326). Configure takes the whole
 * page — the app's menu and bottom bar are not drawn around it — so it needs
 * its own way out, and that way out returns to the screen the user came from.
 *
 * ONE writer (ShellLayout, on every address outside Configure) and ONE reader
 * (Configure's index), the same shape as ./hostLocation. A plain variable, not
 * a signal: it only changes while Configure is not on screen, so nothing that
 * reads it is mounted when it does.
 */
import { CONFIGURE_LEGACY_PATHS, CONFIGURE_PATH } from './navConfig';
import { storePath } from './storeRelativePath';

/** `relativePath` (store-relative, no leading slash) is inside Configure. */
export const isConfigurePath = (relativePath: string): boolean =>
  relativePath === CONFIGURE_PATH ||
  relativePath.startsWith(`${CONFIGURE_PATH}/`);

/** `relativePath` is an old Settings, Manage or Programs address, which
 *  redirects into Configure: going "back" to it would land in Configure. */
const redirectsIntoConfigure = (relativePath: string): boolean =>
  CONFIGURE_LEGACY_PATHS.includes(relativePath.split('/')[0] ?? '');

let remembered: { storeId: string; href: string } | undefined;

/**
 * Note the address the app is at: `relativePath` in store `storeId`, with its
 * query (`search`, as the router gives it: empty or starting `?`), so a
 * filtered list comes back filtered. An address inside Configure, or an old
 * one that redirects into it, is not one to come back to and changes nothing.
 */
export const rememberAppPath = (
  storeId: string,
  relativePath: string,
  search: string
): void => {
  if (isConfigurePath(relativePath) || redirectsIntoConfigure(relativePath)) {
    return;
  }
  remembered = {
    storeId,
    href: `${storePath(storeId, relativePath)}${search}`,
  };
};

/**
 * The address to leave Configure for (router-space, as `<A href>` takes it):
 * the last one noted in this store, or the store's home when Configure was
 * the first screen opened, or the address noted belongs to another store.
 */
export const appReturnPath = (storeId: string): string =>
  remembered?.storeId === storeId ? remembered.href : storePath(storeId, '');

/** Forget the noted address. For tests. */
export const resetAppReturnPath = (): void => {
  remembered = undefined;
};
