import { createSignal, For, Show, type Component } from 'solid-js';
import { t, tPlural } from '@/intl';
import {
  graphqlFetch,
  isForbidden,
  missingPermissions,
  reportPermissionDenied,
} from '@/api/graphql';
import { Alert } from '@/ui/elements/feedback/Alert';
import { ConfirmDialog } from '@/ui/elements/feedback/ConfirmDialog';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { Button } from '@/ui/elements/buttons/Button';
import { DialogCloseButton } from '@/ui/elements/buttons/StandardButtons';
import { Stack } from '@/ui/layout/Stack/Stack';
import { Text } from '@/ui/elements/typography/Text';
import { CopyIcon, TrashIcon } from '@/ui/icons';
import {
  canDeleteSelection,
  summariseBatch,
  type BatchSummary,
  type TenderSelection,
} from '../tenderOverview';
import { DeleteTenders, DuplicateTenders } from './tenders.generated';

export interface TenderBulkActionsProps {
  storeId: string;
  selection: () => TenderSelection[];
  /** Re-query the list so deleted and copied tenders show correctly. */
  refetchList: () => void;
  clearSelection: () => void;
}

type Report = {
  kind: 'delete' | 'duplicate';
  summary: BatchSummary;
};

const REASON_ID = 'tender-delete-disabled-reason';

// The tenders list's bulk actions (spec/procurement/overview S1): Duplicate and
// Delete. Both go through one batch mutation that answers per tender, so a
// refused tender never stops the others. A clean sweep closes with nothing to
// announce (the rows change, the selection clears); any refusal opens a report
// naming the tenders refused, and the selection clears when it is dismissed.
//
// Delete is open only while every selected tender can be deleted, and says why
// when it is not; it then asks first.
export const TenderBulkActions: Component<TenderBulkActionsProps> = props => {
  const [confirmOpen, setConfirmOpen] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [report, setReport] = createSignal<Report>();

  const numberOf = (id: string): string => {
    const number = props.selection().find(s => s.id === id)?.number;
    return number === undefined ? id : String(number);
  };

  // The ids and numbers the report names, kept after the selection clears.
  const [labels, setLabels] = createSignal<Record<string, string>>({});
  const snapshotLabels = () =>
    setLabels(
      Object.fromEntries(props.selection().map(s => [s.id, numberOf(s.id)]))
    );

  const finish = (kind: Report['kind'], summary: BatchSummary) => {
    props.refetchList();
    if (summary.refused.length === 0) {
      props.clearSelection();
      return;
    }
    setReport({ kind, summary });
  };

  const duplicate = async () => {
    if (busy()) return;
    setBusy(true);
    snapshotLabels();
    const result = await graphqlFetch(
      DuplicateTenders,
      { storeId: props.storeId, ids: props.selection().map(s => s.id) },
      { returnGraphqlErrors: true }
    );
    setBusy(false);
    if (result.kind === 'graphqlError') {
      if (isForbidden(result.errors))
        reportPermissionDenied(missingPermissions(result.errors));
      return;
    }
    if (result.kind !== 'success') return;
    finish(
      'duplicate',
      summariseBatch(result.data.duplicateTenders, 'DuplicateTenderError')
    );
  };

  const remove = async () => {
    setConfirmOpen(false);
    if (busy()) return;
    setBusy(true);
    snapshotLabels();
    const result = await graphqlFetch(
      DeleteTenders,
      { storeId: props.storeId, ids: props.selection().map(s => s.id) },
      { returnGraphqlErrors: true }
    );
    setBusy(false);
    if (result.kind === 'graphqlError') {
      if (isForbidden(result.errors))
        reportPermissionDenied(missingPermissions(result.errors));
      return;
    }
    if (result.kind !== 'success') return;
    finish(
      'delete',
      summariseBatch(result.data.deleteTenders, 'DeleteTenderError')
    );
  };

  const dismissReport = () => {
    setReport(undefined);
    props.clearSelection();
  };

  const deleteBlocked = () => !canDeleteSelection(props.selection());

  return (
    <>
      <Button
        variant="secondary"
        icon={<CopyIcon />}
        data-testid="duplicate-tenders-button"
        loading={busy()}
        onClick={() => void duplicate()}
      >
        {t('tender.overview.duplicate')}
      </Button>
      <Button
        variant="danger"
        icon={<TrashIcon />}
        data-testid="delete-tenders-button"
        disabled={deleteBlocked() || busy()}
        aria-describedby={deleteBlocked() ? REASON_ID : undefined}
        onClick={() => setConfirmOpen(true)}
      >
        {t('button.delete')}
      </Button>
      {/* A disabled button can't carry its reason itself, so it sits beside the
          button as text the button is described by. */}
      <Show when={deleteBlocked()}>
        <Text
          as="span"
          variant="bodySmall"
          id={REASON_ID}
          data-testid="delete-tenders-disabled-reason"
        >
          {t('tender.overview.delete-disabled-reason')}
        </Text>
      </Show>
      <Show when={confirmOpen()}>
        <ConfirmDialog
          open
          title={t('tender.overview.delete-confirm-title')}
          icon={<TrashIcon />}
          message={tPlural(
            'tender.overview.delete-confirm',
            props.selection().length
          )}
          confirmLabel={t('button.delete')}
          confirmVariant="danger"
          onClose={() => setConfirmOpen(false)}
          onConfirm={() => void remove()}
        />
      </Show>
      <Show when={report()}>
        {current => (
          <Dialog
            open
            dismissable={false}
            testId="tender-bulk-report"
            title={t(
              current().kind === 'delete'
                ? 'tender.overview.delete-confirm-title'
                : 'tender.overview.duplicate'
            )}
            onClose={dismissReport}
            actions={
              <DialogCloseButton
                data-testid="dialog-button-close"
                onClick={dismissReport}
              />
            }
          >
            <Stack gap="sm">
              <Show when={current().summary.doneCount > 0}>
                <p>
                  {tPlural(
                    current().kind === 'delete'
                      ? 'tender.overview.deleted'
                      : 'tender.overview.duplicated',
                    current().summary.doneCount
                  )}
                </p>
              </Show>
              <For each={current().summary.refused}>
                {refused => (
                  <Alert severity="error" testId="tender-bulk-refused">
                    {t(
                      current().kind === 'delete'
                        ? 'tender.overview.delete-refused'
                        : 'tender.overview.duplicate-refused',
                      { number: labels()[refused.id] ?? refused.id }
                    )}
                  </Alert>
                )}
              </For>
            </Stack>
          </Dialog>
        )}
      </Show>
    </>
  );
};
