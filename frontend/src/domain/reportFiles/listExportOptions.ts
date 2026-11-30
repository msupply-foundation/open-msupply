import { t } from '../../intl';
import { hasPermission } from '../../store/storeContext';
import type { SplitButtonOption } from '../../ui/elements/buttons/SplitButton';

/*
 * The list Export menu's entries (spec/ui-standards/list-views § regions).
 * CSV is built in the browser from rows the user can already see; Excel sends
 * that CSV to the server's `csvToExcel`, which needs the report permission
 * (reports › contract). Without it, Excel stays in the menu greyed out with
 * the reason, instead of failing with the server's Forbidden error.
 */
export const listExportOptions = (): SplitButtonOption[] => [
  { value: 'csv', label: t('button.export-csv') },
  {
    value: 'excel',
    label: t('button.export-excel'),
    disabledReason: hasPermission('REPORT')
      ? undefined
      : t('error.no-report-permission'),
  },
];
