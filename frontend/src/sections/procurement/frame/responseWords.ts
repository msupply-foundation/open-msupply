import type { TenderFrameFragment } from '../tender.generated';

/**
 * What suppliers send back on a tender, by its method: a bid on a competitive
 * tender run as an RFT, and a quote on an RFQ, a direct tender, or a
 * competitive tender with no method yet (the tenders prototype's
 * `responseWords`, "Bids on an RFT, quotes otherwise"). Screens that cover
 * every tender, such as the list, stay neutral and don't use it. The data
 * model and code say quote throughout; only the words on screen change.
 */
export type ResponseWord = 'bid' | 'quote';

export const responseWord = (
  tender: Pick<TenderFrameFragment, 'sourcingType' | 'method'> | undefined
): ResponseWord =>
  tender?.sourcingType === 'COMPETITIVE' && tender.method === 'RFT'
    ? 'bid'
    : 'quote';

/**
 * The wording for the tender's word, picked from one string per word. Each is
 * its own translation key, so each language words the whole phrase:
 * `byResponse(tender, { bid: t('…-bids'), quote: t('…-quotes') })`.
 */
export const byResponse = <T>(
  tender: Pick<TenderFrameFragment, 'sourcingType' | 'method'> | undefined,
  words: Record<ResponseWord, T>
): T => words[responseWord(tender)];
