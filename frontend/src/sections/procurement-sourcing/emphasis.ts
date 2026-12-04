/**
 * What `t()` fills `{{start}}` and `{{end}}` with in a sentence with one
 * emphasised stretch: control characters, which no translation holds.
 */
export const EMPHASIS_MARKS = { start: '\u0001', end: '\u0002' } as const;

/** A sentence's text before, inside and after its emphasised stretch. */
export type EmphasisParts = { before: string; strong: string; after: string };

/**
 * A translated sentence split at its emphasis marks, or undefined when it has
 * none, so it is shown as it is.
 */
export const emphasisParts = (text: string): EmphasisParts | undefined => {
  if (!text.includes(EMPHASIS_MARKS.start)) return undefined;
  const [before = '', rest = ''] = text.split(EMPHASIS_MARKS.start);
  const [strong = '', after = ''] = rest.split(EMPHASIS_MARKS.end);
  return { before, strong, after };
};
