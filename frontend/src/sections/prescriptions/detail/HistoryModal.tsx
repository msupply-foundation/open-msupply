import { createResource, Show, type Component } from 'solid-js';
import { t } from '../../../intl';
import { graphqlFetch } from '../../../api/graphql';
import { gated } from '../../../api/gated';
import { Dialog } from '../../../ui/elements/feedback/Dialog';
import { Button } from '../../../ui/elements/buttons/Button';
import { StatusBadge } from '../../../ui/elements/feedback/StatusBadge';
import { XCircleIcon } from '../../../ui/icons';
import { DataTable, type Column } from '../../../ui/elements/table/DataTable';
import {
  getDateCell,
  getFlagCell,
  getNumberCell,
} from '../../../ui/elements/table/tableHelpers';
import { PrescriptionHistory } from './history.generated';
import { historyRows, type HistoryRow } from './historyMerge';

// The recently-prescribed history (spec/prescriptions/ui-surface.md S6;
// OMS-REG-DIS-03.46): every other prescription of the patient past NEW, newest
// first (capped at 20 by the query), one row per item with the lines merged. A
// read-only table in a dialog; OK closes. A cancelled record's rows are muted
// and carry a "Cancelled" badge beside the item name (OMS-REG-DIS-03.85): they
// stay listed — the dispenser sees what was attempted — but never read as
// medicine given.

export interface HistoryModalProps {
  storeId: string;
  patientId: string;
  /** The open prescription — excluded from its own history. */
  excludeInvoiceId: string;
  onClose: () => void;
}

export const HistoryModal: Component<HistoryModalProps> = props => {
  const [data] = createResource(async () => {
    const result = await graphqlFetch(PrescriptionHistory, {
      storeId: props.storeId,
      patientId: props.patientId,
      // Past NEW (rules § history): the equal-any set, CANCELLED included —
      // a cancelled dispense is still history, marked as such on its rows.
      statuses: ['PICKED', 'VERIFIED', 'CANCELLED'],
    });
    if (result.kind !== 'success') return undefined;
    return historyRows(
      result.data.invoices.nodes.filter(
        invoice => invoice.id !== props.excludeInvoiceId
      )
    );
  });
  // Never suspends: this resource FIRST-fetches while the modal is already
  // open over the detail — a suspending read would remount the page under it.
  const rows = (): HistoryRow[] => gated(data) ?? [];

  const columns = (): Column<HistoryRow, never>[] => [
    {
      c: { key: 'itemName' },
      header: () => t('report.item-name'),
      // The card's title, so the Cancelled chip reads right after the name —
      // and a card with no chip still has a header, not an empty strip.
      meta: { headerPosition: 'primary' },
      // TABLE view: the badge sits beside the name the shared row-badge way
      // (see [data-row-badges-label] in DataTable.module.css), which cards
      // hide — the card-only flag column below carries it there. The word
      // carries the meaning; the quantity beside it was never given.
      cell: info => (
        <>
          <span data-row-badges-label>{info.row.original.itemName}</span>
          <Show when={info.row.original.cancelled}>
            <span data-row-badges>
              <StatusBadge
                label={t('status.cancelled')}
                testId="row-badge-cancelled"
                icon={<XCircleIcon />}
              />
            </span>
          </Show>
        </>
      ),
    },
    {
      c: { key: 'units' },
      header: () => t('label.unit-quantity'),
      ...getNumberCell(),
    },
    { c: { key: 'directions' }, header: () => t('label.directions') },
    { c: { key: 'date' }, header: () => t('label.date'), ...getDateCell() },
    { c: { key: 'prescriber' }, header: () => t('label.prescriber') },
    {
      // Cancelled flag, CARD-ONLY: the table's badge beside the item name
      // carries the state, and the card hides that cluster — without this
      // chip a phone would show a cancelled record's row as given.
      c: { key: 'cancelled' },
      header: () => t('status.cancelled'),
      ...getFlagCell(
        t('status.cancelled'),
        {
          headerPosition: 'badge',
          hideOnTable: true,
          hideFromColumnSettings: true,
        },
        undefined,
        () => <XCircleIcon />
      ),
    },
  ];

  return (
    <Dialog
      open
      onClose={props.onClose}
      size="large"
      title={t('heading.recently-prescribed')}
      testId="prescription-history-modal"
      actions={
        <Button
          confirms="plain"
          data-testid="dialog-button-ok"
          onClick={props.onClose}
        >
          {t('button.ok')}
        </Button>
      }
    >
      <DataTable
        columns={columns()}
        rows={rows()}
        rowKey={row => row.id}
        // A cancelled record's rows take the muted read-only treatment — grey
        // fill, secondary text, on cards too (CARD_TABLE_MODEL § rowState) —
        // so a reader running down the quantities doesn't add them in. The
        // Cancelled badge states it in words (never colour alone).
        rowState={row => (row.cancelled ? 'disabled' : undefined)}
        loading={data.loading}
        showFullScreen={false}
        emptyMessage={t('error.no-results')}
      />
    </Dialog>
  );
};
