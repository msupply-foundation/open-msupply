import type { InsertTenderVariables } from './createTender.generated';

// Pure logic behind the New tender window (spec/procurement/overview S2).

export type TenderSourcing = InsertTenderVariables['input']['sourcingType'];
export type TenderMethodChoice = 'RFQ' | 'RFT';

export type CreateTenderForm = {
  description: string;
  sourcing: TenderSourcing;
  /** Empty until chosen: a competitive tender starts with no method. */
  method: TenderMethodChoice | '';
};

/** The window opens empty, Competitive chosen and no method. */
export const EMPTY_CREATE_FORM: CreateTenderForm = {
  description: '',
  sourcing: 'COMPETITIVE',
  method: '',
};

/**
 * Create is open once there is a description and, for a competitive tender, a
 * method. A direct-contracting tender has no method to choose.
 */
export const canCreateTender = (form: CreateTenderForm): boolean =>
  form.description.trim() !== '' &&
  (form.sourcing === 'DIRECT_CONTRACTING' || form.method !== '');

/**
 * The mutation input. A direct-contracting tender is sent with no method even
 * if one was chosen before switching, since the server rejects one.
 */
export const createTenderInput = (
  id: string,
  form: CreateTenderForm
): InsertTenderVariables['input'] => ({
  id,
  description: form.description.trim(),
  sourcingType: form.sourcing,
  method: form.sourcing === 'COMPETITIVE' && form.method ? form.method : null,
});

/** Where a new tender opens: its Plan step. */
export const newTenderPath = (storeId: string, tenderId: string): string =>
  `/${storeId}/replenishment/procurement/${tenderId}?tab=plan`;
