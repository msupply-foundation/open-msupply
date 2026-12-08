import { createSignal, Match, Show, Switch, type Component } from 'solid-js';
import { t, tPlural } from '../../../../intl';
import { Dialog } from '../../../../ui/elements/feedback/Dialog';
import { Alert } from '../../../../ui/elements/feedback/Alert';
import { Button } from '../../../../ui/elements/buttons/Button';
import { CancelButton } from '../../../../ui/elements/buttons/StandardButtons';
import { MinusCircleIcon } from '../../../../ui/icons';
import { batchRefusal, runInboundBatch } from '../inboundShipmentUpdate';
import { reportPermissionDenied } from '@/api/graphql';
import type { LineActionProps } from './DeleteLinesAction';

// Bulk "zero line quantity" (spec S3 → line-selection actions): set the
// received packs of every selected line to 0. A batch update.
type Phase = 'confirm' | 'working' | 'error';

export const ZeroLineQuantityAction: Component<LineActionProps> = props => {
  const [open, setOpen] = createSignal(false);
  return (
    <>
      <Button
        variant="secondary"
        icon={<MinusCircleIcon />}
        disabled={props.disabled || !!props.disabledReason}
        disabledReason={props.disabledReason}
        data-testid="zero-quantity-button"
        onClick={() => setOpen(true)}
      >
        {t('button.zero-line-quantity')}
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
      updateInboundShipmentLines: ids.map(id => ({ id, numberOfPacks: 0 })),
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
      icon={<MinusCircleIcon />}
      testId="confirmation-modal"
      title={t('heading.are-you-sure')}
      description={
        <Switch fallback={tPlural('messages.confirm-zero-lines', count)}>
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
                variant="primary"
                confirms="plain"
                data-testid="confirmation-modal-ok"
                loading={phase() === 'working'}
                onClick={() => void run()}
              >
                {t('button.zero-line-quantity')}
              </Button>
            </>
          }
        >
          <Match when={phase() === 'error'}>
            <Button confirms="plain" onClick={props.onClose}>
              {t('button.close')}
            </Button>
          </Match>
        </Switch>
      }
    />
  );
};
