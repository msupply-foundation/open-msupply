import type { TenderStatus } from './invitedSuppliers';

// Documents on the Source tab (spec/procurement/sourcing rules § documents on
// the Source tab, § editing by status, § abilities): an invited supplier's own
// documents on its supplier window's Documents tab, and a quote's photos and
// attachments in its quote window. Seeing either needs "view suppliers'
// quotes", which opens the tab and the window; uploading and removing a
// version need "create and edit tenders".

export type DocumentAccess = { canUpload: boolean; canRemove: boolean };

const QUOTES_EXIST: readonly TenderStatus[] = [
  'RESPONSES_RECEIVED',
  'EVALUATION',
  'NEGOTIATION_AND_AWARD',
];

/**
 * A supplier's documents can be uploaded, and have versions removed, at every
 * status before Finalised.
 */
export const supplierDocumentAccess = (
  status: TenderStatus,
  canMutate: boolean
): DocumentAccess => {
  const open = canMutate && status !== 'FINALISED';
  return { canUpload: open, canRemove: open };
};

/**
 * A quote's photos and attachments can be uploaded, and have versions
 * removed, from Responses Received, when quotes first exist, until the tender
 * is finalised.
 */
export const quoteDocumentAccess = (
  status: TenderStatus,
  canMutate: boolean
): DocumentAccess => {
  const open = canMutate && QUOTES_EXIST.includes(status);
  return { canUpload: open, canRemove: open };
};
