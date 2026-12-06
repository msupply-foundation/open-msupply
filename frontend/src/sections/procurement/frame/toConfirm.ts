import { listSeparators, t, type LocaleKey } from '@/intl';

/**
 * One thing still needed, as the notice names it: its words, and what
 * pressing them does when there is somewhere to go to fix it. Without
 * `onFix` it is plain text.
 */
export type ToConfirmGap = {
  text: string;
  onFix?: () => void;
  testId?: string;
};

/**
 * What a page's "To confirm" notice says: a sentence with its label marked
 * by `{{start}}` and `{{end}}` ("{{start}}To confirm, fill in:{{end}}
 * {{gaps}}." on Plan), so each language places the bold label where its word
 * order puts it, the gaps where its `{{gaps}}` token is, joined as the
 * language joins a list, and an optional sentence after it (Plan's deadline
 * order).
 */
export type ToConfirmContent = {
  sentence: LocaleKey;
  gaps: readonly ToConfirmGap[];
  after?: ToConfirmGap;
};

// Stand in for the marks and the gaps while the sentence is cut up.
const START = '\u0001';
const END = '\u0002';
const GAPS = '\u0003';

/**
 * The sentence's words around its marks: any words before the label, the
 * bold label, the words after it up to the gaps, and the words after them.
 * A sentence with no `{{gaps}}` token (Source's) is all label and rest; one
 * with no marks has no bold label.
 */
export const toConfirmWords = (
  sentence: LocaleKey
): { before: string; lead: string; rest: string; tail: string } => {
  const text = t(sentence, { start: START, end: END, gaps: GAPS });
  const [upToGaps = '', tail = ''] = text.split(GAPS);
  const start = upToGaps.indexOf(START);
  const end = upToGaps.indexOf(END);
  if (start === -1 || end < start)
    return { before: '', lead: '', rest: upToGaps, tail };
  return {
    before: upToGaps.slice(0, start),
    lead: upToGaps.slice(start + 1, end),
    rest: upToGaps.slice(end + 1),
    tail,
  };
};

/** The notice's whole text, as it reads. */
export const toConfirmText = (content: ToConfirmContent): string => {
  const words = toConfirmWords(content.sentence);
  const separators = listSeparators(content.gaps.length);
  return [
    words.before,
    words.lead,
    words.rest,
    ...content.gaps.map((gap, index) => `${separators[index]}${gap.text}`),
    words.tail,
    content.after ? ` ${content.after.text}` : '',
  ].join('');
};
