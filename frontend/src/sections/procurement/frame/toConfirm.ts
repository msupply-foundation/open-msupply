import { listSeparators, tAround, type LocaleKey } from '@/intl';
import { labelLead } from './pageNotice';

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
 * What a page's "To confirm" notice says: a sentence opening with its label
 * ("To confirm, fill in:" on Plan, "To confirm:" elsewhere), the gaps where
 * its `{{gaps}}` token is, joined as the language joins a list, and an
 * optional sentence after it (Plan's deadline order).
 */
export type ToConfirmContent = {
  sentence: LocaleKey;
  gaps: readonly ToConfirmGap[];
  after?: ToConfirmGap;
};

const GAPS_TOKEN = 'gaps';

/**
 * The sentence's words around its gaps: the bold label, the words after it
 * up to the gaps, and the words after them. A sentence with no `{{gaps}}`
 * token (Source's) is all label and rest.
 */
export const toConfirmWords = (
  sentence: LocaleKey
): { lead: string; rest: string; tail: string } => {
  const [before, tail] = tAround(sentence, GAPS_TOKEN);
  return { ...labelLead(before), tail };
};

/** The notice's whole text, as it reads. */
export const toConfirmText = (content: ToConfirmContent): string => {
  const words = toConfirmWords(content.sentence);
  const separators = listSeparators(content.gaps.length);
  return [
    words.lead ? `${words.lead} ` : '',
    words.rest,
    ...content.gaps.map((gap, index) => `${separators[index]}${gap.text}`),
    words.tail,
    content.after ? ` ${content.after.text}` : '',
  ].join('');
};
