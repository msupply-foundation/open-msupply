import type { TabKey } from './tenderSteps';

/**
 * A page notice's text split for display, as the tenders prototype draws it:
 * the first sentence in bold as the headline ("Tender confirmed."), the rest
 * after it as what that means. A notice of one sentence is all headline.
 * A sentence ends at a full stop, question or exclamation mark followed by a
 * space, or at a full-width one (。！？), so a translation splits the same way.
 */
export const noticeHeadline = (
  text: string
): { lead: string; rest: string } => {
  const end = /[.!?؟](?=\s)|[。！？]/.exec(text);
  if (!end) return { lead: text.trim(), rest: '' };
  const cut = end.index + end[0].length;
  return { lead: text.slice(0, cut).trim(), rest: text.slice(cut).trim() };
};

/**
 * The tabs whose body is the shaded page with panels on it (Plan's cards,
 * Summary's): the notice sits on that shade. Every other tab's body is a
 * white table edge to edge, so the notice's row is white too, and the notice
 * reads as part of the page rather than a grey band above it.
 */
const SHADED_TABS: ReadonlySet<TabKey> = new Set(['summary', 'plan']);

export const noticeSurface = (tab: TabKey): 'shaded' | 'white' =>
  SHADED_TABS.has(tab) ? 'shaded' : 'white';

/**
 * A notice that opens with a label ("To confirm: no suppliers added."), split
 * so the label, colon and all, can be bold, as the tenders prototype writes
 * it. With no colon it is all rest. The rest keeps any space at its end, as
 * words that run on into a link ("…: fill in {{gaps}}") need it.
 */
export const labelLead = (text: string): { lead: string; rest: string } => {
  const end = /[:：]/.exec(text);
  if (!end) return { lead: '', rest: text.trimStart() };
  const cut = end.index + end[0].length;
  return {
    lead: text.slice(0, cut).trim(),
    rest: text.slice(cut).trimStart(),
  };
};
