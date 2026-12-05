import { Show, type Component } from 'solid-js';
import { t } from '@/intl';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Button } from '@/ui/elements/buttons/Button';
import { CancelButton } from '@/ui/elements/buttons/StandardButtons';
import { DataTable, type Column } from '@/ui/elements/table/DataTable';
import { getNumberCell, getTextCell } from '@/ui/elements/table/tableHelpers';
import { remToPx } from '@/ui/utils/rem';
import type { EstimateImportRow, Month } from './consumptionEstimateImport';

/*
 * An uploaded consumption estimates file, checked and up for review
 * (spec/settings/ui-surface.md § S5 › Consumption estimates panel).
 *
 * Its own dialog over the store editor, not a state of the tab: in the tab
 * the review's Cancel and Replace estimates scrolled away with a table that
 * runs to thousands of rows, under the editor's own Save and Cancel, which
 * don't touch an upload (#2768). Here the footer holds only the two that do,
 * and the wide, tall dialog gives the month columns room, the table scrolling
 * in its own box.
 *
 * Holds no state: the panel owns the review and the save.
 */
export const ConsumptionEstimatesReviewDialog: Component<{
  months: Month[];
  rows: EstimateImportRow[];
  saving: boolean;
  saveFailed: boolean;
  onCancel: () => void;
  onReplace: () => void;
}> = props => {
  const hasErrors = () => props.rows.some(row => row.errors.length > 0);
  const hasWarnings = () => props.rows.some(row => row.warnings.length > 0);

  const columns = (): Column<EstimateImportRow, never>[] => [
    {
      c: { accessor: row => row.lineNumber, id: 'line' },
      header: () => t('label.line-number'),
      ...getNumberCell(),
      size: remToPx(4),
    },
    {
      c: { accessor: row => row.itemCode, id: 'code' },
      header: () => t('label.code'),
      ...getTextCell(),
      size: remToPx(7),
    },
    {
      c: { accessor: row => row.itemName, id: 'name' },
      header: () => t('label.name'),
      ...getTextCell({ wrapLines: 2 }),
      size: remToPx(14),
    },
    // Before the months and wrapped, not after them and cut off: there's a
    // column per month of the look-back, so the end of the row can be well
    // past the dialog's edge, and the reason a row is highlighted has to be
    // readable without scrolling sideways
    {
      c: {
        accessor: row => [...row.errors, ...row.warnings].join(' '),
        id: 'message',
      },
      header: () => t('label.error-message'),
      ...getTextCell({ wrapLines: 4 }),
      size: remToPx(18),
    },
    ...props.months.map((month): Column<EstimateImportRow, never> => ({
      c: { accessor: row => row.cells[month] ?? '', id: `month-${month}` },
      header: () => month,
      ...getTextCell(),
      size: remToPx(6),
    })),
  ];

  return (
    <Dialog
      open
      onClose={props.onCancel}
      dismissable={!props.saving}
      title={t('label.review-consumption-estimates')}
      width="wide"
      size="large"
      testId="consumption-estimates-review"
      actionsLead={
        <Show when={props.saveFailed}>
          <Alert severity="error" testId="consumption-estimates-save-error">
            {t('error.problem-saving')}
          </Alert>
        </Show>
      }
      actions={
        <>
          <CancelButton
            disabled={props.saving}
            data-testid="consumption-estimates-cancel"
            onClick={props.onCancel}
          />
          <Button
            variant="primary"
            confirms="plain"
            loading={props.saving}
            disabled={hasErrors() || props.saving}
            data-testid="consumption-estimates-save"
            onClick={props.onReplace}
          >
            {t('button.replace-consumption-estimates')}
          </Button>
        </>
      }
    >
      <Show
        when={hasErrors()}
        fallback={
          <Show when={hasWarnings()}>
            <Alert
              severity="warning"
              testId="consumption-estimates-review-warning"
            >
              {t('messages.consumption-estimates-review-warning')}
            </Alert>
          </Show>
        }
      >
        <Alert severity="warning" testId="consumption-estimates-review-error">
          {t('messages.import-error-on-upload')}
        </Alert>
      </Show>
      <DataTable
        columns={columns()}
        rows={props.rows}
        rowKey={row => String(row.lineNumber)}
        loading={props.saving}
        rowTone={row =>
          row.errors.length > 0
            ? 'error'
            : row.warnings.length > 0
              ? 'warning'
              : undefined
        }
        emptyMessage={t('error.no-data')}
        dialogTable
      />
    </Dialog>
  );
};
