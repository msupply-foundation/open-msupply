import { createSignal } from 'solid-js';
import { t } from '@/intl';
import type { SaveOutcome } from '../shared/saveOutcome';

/*
 * The one message a master list editor shows after a rejected change, and
 * where: beside one of its fields, or its banner ('form'). Each card of the
 * list's page (Details, Items, Stores) holds one; the Add dialog keeps its own
 * as Units does.
 */
export const createFieldErrors = <F extends string>() => {
  const [error, setError] = createSignal<
    { field: F | 'form'; message: string } | undefined
  >();

  /** The message beside `field` (or in the banner, for 'form'), if any. */
  const errorOn = (field: F | 'form'): string | undefined =>
    error()?.field === field ? error()?.message : undefined;

  /**
   * Shows what a change came back as and answers whether it was saved. A
   * rule the server named shows its message where it belongs (`place` moves
   * one the editor has no field for to the banner); a rule with no message
   * here shows the server's own description in the banner. A failed call is
   * already shown by the global error modal.
   */
  const show = (
    outcome: SaveOutcome<F>,
    place: (field: F | 'form') => F | 'form' = field => field
  ): boolean => {
    switch (outcome.kind) {
      case 'saved':
        setError(undefined);
        return true;
      case 'rejected':
        setError({
          field: place(outcome.field),
          message: t(outcome.messageKey),
        });
        return false;
      case 'rejected-unknown':
        setError({
          field: 'form',
          message: `${t('configure.master-lists.error.saving')} ${outcome.description}`,
        });
        return false;
      case 'failed':
        return false;
    }
  };

  /** Clears the message; with a field, only a message about that field. */
  const clear = (field?: string) => {
    if (field === undefined || error()?.field === field) setError(undefined);
  };

  return { errorOn, show, clear };
};
