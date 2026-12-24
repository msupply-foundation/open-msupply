/**
 * The options a server-fed MultiSelect hands Kobalte, and which of them stay
 * out of the listbox.
 *
 * Kobalte draws each tag from its options collection, so a picked item that
 * isn't on the page the server returned for the current search must still be
 * in it, or its tag loses its label. Those items are added for that alone:
 * `hidden` names them so the listbox shows only what the search returned.
 */
export const serverModeOptions = <T>(
  items: readonly T[],
  selected: readonly T[],
  keyOf: (item: T) => string
): { options: T[]; hidden: Set<string> } => {
  const onPage = new Set(items.map(keyOf));
  const extra = selected.filter(item => !onPage.has(keyOf(item)));
  return {
    options: [...items, ...extra],
    hidden: new Set(extra.map(keyOf)),
  };
};

type ServerOptions<T> = ReturnType<typeof serverModeOptions<T>>;

/**
 * The same items, in order, with the same ones hidden: a pick from the list
 * changes neither, so Kobalte's list is kept rather than rebuilt.
 */
export const sameServerOptions = <T>(
  a: ServerOptions<T>,
  b: ServerOptions<T>
): boolean =>
  a.options.length === b.options.length &&
  a.options.every((item, i) => item === b.options[i]) &&
  a.hidden.size === b.hidden.size &&
  [...a.hidden].every(key => b.hidden.has(key));
