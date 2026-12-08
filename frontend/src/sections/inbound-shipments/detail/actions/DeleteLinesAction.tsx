import { createSignal, Match, Show, Switch, type Component } from 'solid-js';
import { t, tPlural } from '../../../../intl';
import { Dialog } from '../../../../ui/elements/feedback/Dialog';
import { Alert } from '../../../../ui/elements/feedback/Alert';
import { Button } from '../../../../ui/elements/buttons/Button';
import { CancelButton } from '../../../../ui/elements/buttons/StandardButtons';
import { TrashIcon } from '../../../../ui/icons';
import { batchRefusal, runInboundBatch } from '../inboundShipmentUpdate';
import { reportPermissionDenied } from '@/api/graphql';
import type { InboundLineErrors } from '../inboundShipmentUpdate';

export interface LineActionProps {
  storeId: string;
  isExternal: boolean;
  selectedIds: () => string[];
  disabled: boolean;
  /** Why the user may not change lines — the edit permission they lack. */
  disabledReason?: string | undefined;
  /**
   * A commit happened — the view refetches the lines page + clears selection.
   */
  onChanged: () => void;
  /** Per-line failures — stamped inline in the table. */
  onError: (errors: InboundLineErrors) => void;
}

// Bulk delete selected stock-in lines (spec S3 → line-selection actions).
// The batch is atomic; a per-line lock (reserved stock, transferred-in,
// stocktake-referenced) fails and its reason is surfaced. Mirrors the stocktake
// DeleteLinesAction pattern.
type Phase = 'confirm' | 'working' | 'error';

export const DeleteLinesAction: Component<LineActionProps> = props => {
  const [open, setOpen] = createSignal(false);
  return (
    <>
      <Button
        variant="danger"
        icon={<TrashIcon />}
        disabled={props.disabled || !!props.disabledReason}
        disabledReason={props.disabledReason}
        data-testid="delete-lines-button"
        onClick={() => setOpen(true)}
      >
        {t('button.delete-lines')}
      </Button>
      <Show when={open()}>
        <Body {...props} onClose={() => setOpen(false)} />
      </Show>
    </>
  );
};

const Body = (props: LineActionProps & { onClose: () => void }) => {
  const [phase, setPhase] = createSignal<Phase>('confirm');
  const [errorMessage, setErrorMessage] = createSignal<string>();
  const count = props.selectedIds().length;

  const run = async () => {
    if (phase() !== 'confirm') return;
    setPhase('working');
    const ids = props.selectedIds();
    const outcome = await runInboundBatch(props.storeId, props.isExternal, {
      deleteInboundShipmentLines: ids.map(id => ({ id })),
    });
    if (!outcome) return setPhase('confirm'); // handled globally
    const refusal = batchRefusal(outcome, ids);
    if (refusal?.kind === 'forbidden') {
      reportPermissionDenied(refusal.permissions);
      props.onClose();
      return;
    }
    if (refusal) {
      props.onError(refusal.errors);
      setErrorMessage(refusal.message);
      setPhase('error');
      return;
    }
    props.onChanged();
    props.onClose();
  };

  return (
    <Dialog
      open
      dismissable={phase() !== 'working'}
      onClose={props.onClose}
      icon={<TrashIcon />}
      testId="confirmation-modal"
      // The title tracks the phase — a rejection is not a question
      // (kdd/action-modal).
      title={
        phase() === 'error'
          ? t('heading.cannot-do-that')
          : t('heading.are-you-sure')
      }
      description={
        <Switch
          fallback={tPlural('messages.confirm-delete-shipment-lines', count)}
        >
          <Match when={phase() === 'error'}>
            <Alert severity="error">{errorMessage()}</Alert>
          </Match>
        </Switch>
      }
      actions={
        <Switch
          fallback={
            <>
              <Show when={phase() === 'confirm'}>
                <CancelButton
                  data-testid="dialog-button-cancel"
                  onClick={props.onClose}
                />
              </Show>
              <Button
                variant="danger"
                confirms="plain"
                data-testid="confirmation-modal-ok"
                loading={phase() === 'working'}
                onClick={() => void run()}
              >
                {t('button.delete-lines')}
              </Button>
            </>
          }
        >
          <Match when={phase() === 'error'}>
            <Button
              variant="secondary"
              confirms="plain"
              onClick={props.onClose}
            >
              {t('button.close')}
            </Button>
          </Match>
        </Switch>
      }
    />
  );
};
