import { createSignal, Show } from 'solid-js';
import type { Component } from 'solid-js';
import { t } from '@/intl';
import { hasPermission } from '@/store/storeContext';
import { Button } from '@/ui/elements/buttons/Button';
import { SplitButton } from '@/ui/elements/buttons/SplitButton';
import { PlusCircleIcon } from '@/ui/icons';
import { UpdateStatusModal } from './UpdateStatusModal';
import { TemperatureMappingModal } from './TemperatureMappingModal';

// The detail screen's status action (ui-surface S2 § page actions).
//
// A cold room or freezer room ALSO records temperature mappings, so it gets a
// split button whose main action is Update status and whose second option is
// Temperature mapping (OMS-REG-CCE-06.31). Every other asset gets the plain button — a
// mapping is not something it records (OMS-REG-CCE-06.32).
//
// Recording a status needs ASSET_MUTATE **or** ASSET_STATUS_MUTATE. The second
// is a client-side concept: `insertAssetLog` itself asks only for the first, so
// a user holding only ASSET_STATUS_MUTATE is offered the dialog and then
// refused by the server — captured as-is from the reference app (contract ›
// permissions). Holding neither, the action stays on screen, disabled with the
// reason beside it (ui-standards/validation § permission gating,
// OMS-REG-CCE-06.49) — the split button's caret too: both of its options
// record a status entry.

type Action = 'update-status' | 'record-mapping';

export interface StatusActionsProps {
  storeId: string;
  assetId: string;
  isColdRoom: boolean;
  onRecorded: () => void;
}

export const StatusActions: Component<StatusActionsProps> = props => {
  const [open, setOpen] = createSignal<Action | null>(null);

  const reason = () =>
    hasPermission('ASSET_MUTATE') || hasPermission('ASSET_STATUS_MUTATE')
      ? undefined
      : t('messages.update-equipment-status-not-allowed');

  return (
    <>
      <Show
        when={props.isColdRoom}
        fallback={
          <Button
            variant="primary"
            icon={<PlusCircleIcon />}
            data-testid="update-status-button"
            disabled={!!reason()}
            disabledReason={reason()}
            onClick={() => setOpen('update-status')}
          >
            {t('button.update-status')}
          </Button>
        }
      >
        <SplitButton
          variant="primary"
          icon={<PlusCircleIcon />}
          testId="status-split-button"
          disabled={!!reason()}
          disabledReason={reason()}
          defaultValue="update-status"
          options={[
            { value: 'update-status', label: t('button.update-status') },
            { value: 'record-mapping', label: t('label.temperature-mapping') },
          ]}
          onAction={value => setOpen(value as Action)}
        />
      </Show>

      <Show when={open() === 'update-status'}>
        <UpdateStatusModal
          storeId={props.storeId}
          assetId={props.assetId}
          onClose={() => setOpen(null)}
          onRecorded={props.onRecorded}
        />
      </Show>
      <Show when={open() === 'record-mapping'}>
        <TemperatureMappingModal
          storeId={props.storeId}
          assetId={props.assetId}
          onClose={() => setOpen(null)}
          onRecorded={props.onRecorded}
        />
      </Show>
    </>
  );
};
