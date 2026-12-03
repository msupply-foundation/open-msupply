import {
  sourcingAndMethod,
  type MethodChoice,
  type TenderBasics,
} from '../../procurement/basics/tenderBasics';
import type { InsertTenderVariables } from './createTender.generated';

// Pure logic behind creating a tender from the New tender window
// (spec/procurement/overview S2).

/**
 * The mutation input. The Method choice sets the sourcing type and method
 * together: a direct-contracting tender is sent with no method, since the
 * server rejects one. The window only saves once a method is chosen.
 */
export const createTenderInput = (
  id: string,
  form: TenderBasics & { method: MethodChoice }
): InsertTenderVariables['input'] => ({
  id,
  description: form.description.trim(),
  ...sourcingAndMethod(form.method),
});

/** Where a new tender opens: its Plan step. */
export const newTenderPath = (storeId: string, tenderId: string): string =>
  `/${storeId}/replenishment/procurement/${tenderId}?tab=plan`;
