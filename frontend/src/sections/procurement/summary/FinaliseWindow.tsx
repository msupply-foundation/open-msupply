import { createSignal, Show, type Component } from 'solid-js';
import { t } from '@/intl';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Button } from '@/ui/elements/buttons/Button';
import { CancelButton } from '@/ui/elements/buttons/StandardButtons';
import { Select } from '@/ui/elements/selectors/Select';
import { TextArea } from '@/ui/elements/inputs/TextArea';
import { Stack } from '@/ui/layout/Stack/Stack';
import { createFocusTarget } from '@/ui/utils/createFocusTarget';
import type { TenderFrameFragment } from '../tender.generated';
import {
  canSubmitFinalise,
  finaliseInput,
  finaliseTender,
  needsExplanation,
  reasonOptions,
  showsNoPurchaseOrderWarning,
  type FinaliseReason,
} from './finalise';
import { useWindowSaves } from '../frame/windowSaves';

// The Finalise window (spec/procurement ui-surface S2): a modal at the form
// measure. A rejection from the server shows in the window, which stays open.
export const FinaliseWindow: Component<{
  storeId: string;
  tender: TenderFrameFragment;
  onClose: () => void;
  onFinalised: () => void;
}> = props => {
  const track = useWindowSaves('status-move:finalise');
  const [reason, setReason] = createSignal<FinaliseReason>();
  const [explanation, setExplanation] = createSignal('');
  const [working, setWorking] = createSignal(false);
  const [rejection, setRejection] = createSignal<string>();
  const reasonField = createFocusTarget();

  const offered = () => props.tender.finaliseReasons;
  const canSubmit = () =>
    !working() &&
    canSubmitFinalise(
      { reason: reason(), explanation: explanation() },
      offered()
    );

  const submit = async () => {
    const chosen = reason();
    if (chosen === undefined || !canSubmit()) return;
    setWorking(true);
    setRejection(undefined);
    const result = await track(
      finaliseTender(
        props.storeId,
        finaliseInput(props.tender.id, {
          reason: chosen,
          explanation: explanation(),
        })
      ),
      finalised => finalised.kind === 'finalised'
    );
    setWorking(false);
    if (result.kind === 'finalised') {
      props.onFinalised();
      props.onClose();
    } else if (result.kind === 'rejected') setRejection(result.message);
  };

  return (
    <Dialog
      open
      onClose={props.onClose}
      dismissable={!working()}
      width="form"
      title={t('heading.finalise-tender')}
      testId="finalise-tender-modal"
      initialFocus={reasonField}
      actions={
        <>
          <CancelButton
            data-testid="dialog-button-cancel"
            disabled={working()}
            onClick={props.onClose}
          />
          <Button
            variant="danger"
            confirms="plain"
            data-testid="finalise-tender-confirm"
            disabled={!canSubmit()}
            loading={working()}
            onClick={() => void submit()}
          >
            {t('button.finalise')}
          </Button>
        </>
      }
    >
      <Stack gap="md">
        <span>{t('messages.finalise-tender-cannot-be-undone')}</span>
        <Show when={showsNoPurchaseOrderWarning()}>
          <Alert severity="warning" testId="finalise-no-purchase-order-warning">
            {t('messages.finalise-tender-no-purchase-order')}
          </Alert>
        </Show>
        <Select
          label={t('label.reason')}
          required
          options={reasonOptions(offered())}
          value={reason()}
          onValueChange={value =>
            setReason(offered().find(offeredReason => offeredReason === value))
          }
          focusTarget={reasonField}
          testId="finalise-tender-reason"
        />
        <Show when={needsExplanation(reason())}>
          <TextArea
            label={t('label.explanation')}
            required
            data-testid="finalise-tender-explanation"
            value={explanation()}
            onInput={event => setExplanation(event.currentTarget.value)}
          />
        </Show>
        <Show when={rejection()}>
          {message => (
            <Alert severity="error" testId="finalise-tender-error">
              {message()}
            </Alert>
          )}
        </Show>
      </Stack>
    </Dialog>
  );
};
