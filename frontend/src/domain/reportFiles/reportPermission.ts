import { t } from '../../intl';
import { hasPermission } from '../../store/storeContext';

/*
 * Why a report action is withheld, or undefined when it isn't. The server
 * checks the View reports permission in the logged-in store for listing
 * forms, generating one and building an Excel file (reports › contract), so
 * without it every form is refused. The record screens' Export/Print and the
 * list Export menu's Excel option show this reason, disabled, instead of
 * failing after the click (ui-standards/validation § permission gating).
 *
 * Read in a tracked scope (a JSX prop), so it follows a store switch.
 */
export const viewReportsReason = (): string | undefined =>
  hasPermission('REPORT') ? undefined : t('messages.view-reports-not-allowed');
