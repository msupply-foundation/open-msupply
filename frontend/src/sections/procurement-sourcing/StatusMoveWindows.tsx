import { createSignal, Show, type Component } from 'solid-js';
import { t } from '@/intl';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { Button } from '@/ui/elements/buttons/Button';
import { CancelButton } from '@/ui/elements/buttons/StandardButtons';
import { HelpIcon } from '@/ui/icons';
import type { TenderPage } from '../procurement/frame/TenderPageContext';
import {
  markTenderAsSent,
  returnTenderToPlanning,
  sentNotice,
  type MoveOutcome,
} from './statusMoves';
import { useWindowSaves } from '../procurement/frame/windowSaves';

/**
 * A status move's confirmation (spec/procurement/sourcing ui-surface SR8): a
 * question with Cancel and the move's verb. It asks, sends the move, and on
 * success closes, sets the page's notice and re-reads the tender; a rejection
 * shows in the window, which stays open. Composed on Dialog, not the
 * ConfirmDialog preset, because it has busy and rejected states.
 */
const StatusMoveWindow: Component<{
  title: string;
  message: string;
  confirmLabel: string;
  testId: string;
  move: () => Promise<MoveOutcome>;
  onMoved: () => void;
  onClose: () => void;
}> = props => {
  const [working, setWorking] = createSignal(false);
  const [rejection, setRejection] = createSignal<string>();
  // One status move window is open at a time.
  const track = useWindowSaves('status-move');

  const confirm = async () => {
    if (working()) return;
    setWorking(true);
    setRejection(undefined);
    const outcome = await track(props.move(), moved => moved.kind === 'moved');
    setWorking(false);
    if (outcome.kind === 'moved') {
      props.onMoved();
      props.onClose();
    } else if (outcome.kind === 'rejected') setRejection(outcome.message);
  };

  return (
    <Dialog
      open
      onClose={props.onClose}
      dismissable={!working()}
      icon={<HelpIcon />}
      title={props.title}
      testId={props.testId}
      description={props.message}
      actions={
        <>
          <CancelButton
            data-testid="dialog-button-cancel"
            disabled={working()}
            onClick={props.onClose}
          />
          <Button
            variant="primary"
            confirms="plain"
            data-testid="confirmation-modal-ok"
            loading={working()}
            onClick={() => void confirm()}
          >
            {props.confirmLabel}
          </Button>
        </>
      }
    >
      <Show when={rejection()}>
        {message => (
          <Alert severity="error" testId={`${props.testId}-error`}>
            {message()}
          </Alert>
        )}
      </Show>
    </Dialog>
  );
};

type MovePage = Pick<
  TenderPage,
  'storeId' | 'tenderId' | 'refetch' | 'setNotice'
>;

/**
 * Mark as sent, from the reminder on every tab of a confirmed tender: records
 * today as the date sent for each supplier without one and moves the tender
 * to Advertised. It can't be undone.
 */
export const MarkAsSentWindow: Component<{
  page: MovePage;
  onClose: () => void;
}> = props => (
  <StatusMoveWindow
    title={t('tender.sourcing.mark-as-sent-title')}
    message={t('tender.sourcing.mark-as-sent-message')}
    confirmLabel={t('tender.sourcing.mark-as-sent')}
    testId="tender-mark-as-sent-window"
    move={() => markTenderAsSent(props.page.storeId, props.page.tenderId)}
    onMoved={() => {
      props.page.setNotice(sentNotice());
      props.page.refetch();
    }}
    onClose={props.onClose}
  />
);

/**
 * Return to Planning, from the confirmed line on the Source tab: the plan,
 * items and documents for suppliers can change again, and the tender must be
 * confirmed again. Nothing is lost, so its action has no destructive
 * emphasis.
 */
export const ReturnToPlanningWindow: Component<{
  page: MovePage;
  onClose: () => void;
}> = props => (
  <StatusMoveWindow
    title={t('tender.sourcing.return-to-planning-title')}
    message={t('tender.sourcing.return-to-planning-message')}
    confirmLabel={t('tender.sourcing.return-to-planning')}
    testId="tender-return-to-planning-window"
    move={() => returnTenderToPlanning(props.page.storeId, props.page.tenderId)}
    onMoved={() => {
      props.page.setNotice(undefined);
      props.page.refetch();
    }}
    onClose={props.onClose}
  />
);
