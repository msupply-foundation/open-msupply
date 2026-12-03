import { createSignal, Show, type Component } from 'solid-js';
import { formatList, t, tPlural } from '../../../intl';
import { graphqlFetch } from '../../../api/graphql';
import { Button } from '../../../ui/elements/buttons/Button';
import { CancelButton } from '../../../ui/elements/buttons/StandardButtons';
import { createAction } from '../../../ui/utils/keyActions';
import { ALT_V } from '../../../ui/utils/shortcuts';
import { Dialog } from '../../../ui/elements/feedback/Dialog';
import { Alert } from '../../../ui/elements/feedback/Alert';
import { StatusIndicator } from '../../../ui/elements/feedback/StatusIndicator';
import { ContentFooter } from '../../../ui/layout/ContentFooter/ContentFooter';
import { ContentFooterActions } from '../../../ui/layout/ContentFooter/ContentFooterActions';
import { ContentFooterMessage } from '../../../ui/layout/ContentFooter/ContentFooterMessage';
import { createFlash } from '../../../ui/utils/createFlash';
import {
  asRequestStatus,
  isEditable,
  statusIndex,
  statusLabel,
  statusSteps,
} from '../prescriptionRequestStatus';
import { savePrescriptionRequest } from './prescriptionRequestUpdate';
import {
  PrescriptionRequestInactiveItems,
  type PrescriptionRequestFieldsFragment,
} from './prescriptionRequestDetail.generated';

// The detail status footer (spec/prescription-requests/ui-surface.md S3 §
// status footer): the lifecycle crumbs and — while New — the hand-over action
// (OMS-REG-DIS-09.1/.2..R3). One client pre-flight: no lines → a blocking
// notice, no server call (mirroring the server's own no-lines rejection so the
// common case never round-trips). A rejection surfaces in the same dialog as a
// blocking notice — never a toast. There is no Dispensed action: that flip is
// the server's (rules § becoming dispensed).
//
// The confirmation asks for NOTHING (OMS-REG-DIS-09.16–.18): the clinician the
// generated dispensation takes is the REQUEST's own field, set on the header
// while it was still editable, so by here there is nothing left to enter — only
// to confirm.
//
// A hand-over that lands closes the dialog and hides the button, so the bar's
// message slot flashes the status it reached, "Ready to dispense" (issue
// #1127; spec/ui-standards/controls.md § action feedback).

export interface PrescriptionRequestStatusFooterProps {
  storeId: string;
  node: PrescriptionRequestFieldsFragment;
  /** The hand-over saved — merge the returned node in place. */
  onSaved: (node: PrescriptionRequestFieldsFragment) => void;
}

export const PrescriptionRequestStatusFooter: Component<
  PrescriptionRequestStatusFooterProps
> = props => {
  const [confirmOpen, setConfirmOpen] = createSignal(false);
  const [working, setWorking] = createSignal(false);
  const [rejection, setRejection] = createSignal<string>();
  const [noLinesOpen, setNoLinesOpen] = createSignal(false);
  const [inactiveItems, setInactiveItems] = createSignal<string[]>([]);
  const saved = createFlash<string>();

  const status = () => asRequestStatus(props.node.status);

  const openConfirm = async () => {
    // The one sanctioned pre-flight (OMS-REG-DIS-09.1/.2): nothing prescribed
    // blocks with a notice and no server call.
    if (props.node.lines.totalCount === 0) return setNoLinesOpen(true);
    // An item made inactive since it was prescribed blocks too, naming it
    // (OMS-REG-DIS-09.28); the server refuses the same.
    const result = await graphqlFetch(PrescriptionRequestInactiveItems, {
      storeId: props.storeId,
      itemIds: props.node.lines.nodes.map(line => line.itemId),
    });
    if (result.kind !== 'success') return;
    const inactive = result.data.items.nodes.map(item => item.name);
    if (inactive.length > 0) return setInactiveItems(inactive);
    setConfirmOpen(true);
  };

  // Alt+V — update status (spec/keyboard KB-R1's binding table). Declared
  // here because this component owns the control; a SPECIFIC action, gated on
  // this screen. Same inertness as the control: nothing to confirm once past
  // New.
  createAction({
    name: 'button.update-status',
    shortcut: ALT_V,
    run: () => void openConfirm(),
    disabled: () => !isEditable(status()),
  });

  const closeDialogs = () => {
    setConfirmOpen(false);
    setRejection(undefined);
  };

  const run = async () => {
    setWorking(true);
    // A retry must not show the previous attempt's verdict.
    setRejection(undefined);
    const outcome = await savePrescriptionRequest(
      props.storeId,
      { id: props.node.id, status: 'READY_TO_DISPENSE' },
      { inSurface: true }
    );
    setWorking(false);
    if (outcome.kind === 'saved') {
      closeDialogs();
      props.onSaved(outcome.node);
      saved.show(statusLabel(asRequestStatus(outcome.node.status)));
      return;
    }
    if (outcome.kind === 'rejected') {
      // The server's verdict shows as a blocking notice in the surface that
      // initiated the save — never a toast.
      setRejection(outcome.description);
      return;
    }
    closeDialogs(); // transport — the global modal has it
  };

  return (
    <ContentFooter>
      <StatusIndicator
        recordId={props.node.id}
        steps={statusSteps(props.node)}
        current={statusIndex(status())}
      />

      <ContentFooterMessage message={saved.value()} recordId={props.node.id} />

      <ContentFooterActions>
        {/* Hidden once past New — a permanently dead control is hidden. */}
        <Show when={isEditable(status())}>
          <Button
            data-testid="status-change-button"
            shortcut={ALT_V}
            onClick={() => void openConfirm()}
          >
            {t('button.ready-to-dispense')}
          </Button>
        </Show>
      </ContentFooterActions>

      {/* The no-lines blocking notice (OMS-REG-DIS-09.1/.2) — a notice, never a toast. It
          offers nothing to do but close, so it is not a question; and it gets
          its own wording rather than the shared one, which talks about
          placeholder lines a prescription request cannot have. */}
      <Dialog
        open={noLinesOpen()}
        onClose={() => setNoLinesOpen(false)}
        title={t('heading.cannot-do-that')}
        testId="confirmation-modal"
        description={
          <Alert severity="info">
            {t('messages.no-lines-prescription-request')}
          </Alert>
        }
        actions={
          <Button
            confirms="plain"
            data-testid="dialog-button-ok"
            onClick={() => setNoLinesOpen(false)}
          >
            {t('button.ok')}
          </Button>
        }
      />

      {/* The inactive-items blocking notice (OMS-REG-DIS-09.28). */}
      <Dialog
        open={inactiveItems().length > 0}
        onClose={() => setInactiveItems([])}
        title={t('heading.cannot-do-that')}
        testId="confirmation-modal"
        description={
          <Alert severity="info">
            {tPlural(
              'messages.prescription-request-inactive-items',
              inactiveItems().length,
              { items: formatList(inactiveItems()) }
            )}
          </Alert>
        }
        actions={
          <Button
            confirms="plain"
            data-testid="dialog-button-ok"
            onClick={() => setInactiveItems([])}
          >
            {t('button.ok')}
          </Button>
        }
      />

      {/* The hand-over confirmation (OMS-REG-DIS-09.3–.9); a rejection swaps the message
          for the blocking notice. */}
      <Show when={confirmOpen()}>
        <Dialog
          open
          dismissable={!working()}
          onClose={closeDialogs}
          title={t('heading.are-you-sure')}
          testId="confirmation-modal"
          description={
            <Show
              when={rejection()}
              fallback={t('messages.confirm-ready-to-dispense')}
            >
              {description => <Alert severity="error">{description()}</Alert>}
            </Show>
          }
          actions={
            <Show
              when={!rejection()}
              fallback={
                <Button
                  confirms="plain"
                  data-testid="dialog-button-ok"
                  onClick={closeDialogs}
                >
                  {t('button.close')}
                </Button>
              }
            >
              <Show when={!working()}>
                <CancelButton
                  data-testid="dialog-button-cancel"
                  onClick={closeDialogs}
                />
              </Show>
              <Button
                confirms="plain"
                data-testid="confirmation-modal-ok"
                loading={working()}
                onClick={() => void run()}
              >
                {t('button.ok')}
              </Button>
            </Show>
          }
        />
      </Show>
    </ContentFooter>
  );
};
