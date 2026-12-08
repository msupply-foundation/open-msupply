import { t } from '../../intl';
import { viewReportsReason } from './reportPermission';
import type { SplitButtonOption } from '../../ui/elements/buttons/SplitButton';

/*
 * The list Export menu's entries (spec/ui-standards/list-views § regions).
 * CSV is built in the browser from rows the user can already see; Excel sends
 * that CSV to the server's `csvToExcel`, which needs the report permission
 * (reports › contract). Without it, Excel stays in the menu greyed out with
 * the reason, instead of failing with the server's Forbidden error.
 */
export const listExportOptions = (labels?: {
  csv: string;
  excel: string;
}): SplitButtonOption[] => {
  const reason = viewReportsReason();
  return [
    { value: 'csv', label: labels?.csv ?? t('button.export-csv') },
    {
      value: 'excel',
      label: labels?.excel ?? t('button.export-excel'),
      disabled: reason !== undefined,
      disabledReason: reason,
    },
  ];
};
