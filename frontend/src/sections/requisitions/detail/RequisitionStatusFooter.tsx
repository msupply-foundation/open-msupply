import { createSignal, Match, Show, Switch, type Component } from 'solid-js';
import { useNavigate } from '@solidjs/router';
import { formatList, t, tPlural } from '@/intl';
import { inactiveItems } from '@/domain/item';
import { hasPermission } from '@/store/storeContext';
import { Button } from '@/ui/elements/buttons/Button';
import { CancelButton, OkButton } from '@/ui/elements/buttons/StandardButtons';
import { SplitButton } from '@/ui/elements/buttons/SplitButton';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { Alert } from '@/ui/elements/feedback/Alert';
import { StatusIndicator } from '@/ui/elements/feedback/StatusIndicator';
import { ContentFooter } from '@/ui/layout/ContentFooter/ContentFooter';
import { ContentFooterActions } from '@/ui/layout/ContentFooter/ContentFooterActions';
import { ContentFooterMessage } from '@/ui/layout/ContentFooter/ContentFooterMessage';
import { createFlash } from '@/ui/utils/createFlash';
import {
  Pagination,
  type PaginationProps,
} from '@/ui/elements/table/Pagination';
import { ArrowRightIcon, PlusCircleIcon } from '@/ui/icons';
import {
  createShipmentFromRequisition,
  saveRequisitionFields,
} from './requisitionUpdate';
import { currentStatusStep, statusSteps } from './requisitionDetailStatus';
import { statusLabel } from '../list/requisitionStatus';
import type { RequisitionInfoFragment } from './requisitionDetail.generated';

// The detail footer (spec/requisitions S2 § footer): the labelled Close back
// to the list, the lifecycle indicator over New → Finalised, and the
// status/raise SPLIT button — Create shipment · Confirm Finalised (forward
// statuses only, per controls › split button / D40). The preselected primary
// is Create shipment while any line remains unsupplied (or no line has a
// supply quantity yet); Confirm Finalised once every line is fully supplied.
// Hidden when the requisition is not editable — except when only APPROVAL
// blocks editing, in which case it shows disabled (rules › raising a
// shipment).
//
// Each option needs its own permission (the server's checks): Create shipment
// needs create-outbound-shipment-from-requisition, Confirm Finalised the edit
// permission. An option the user lacks is greyed in the menu with the reason;
// selected, it disables the main half with the reason beside it, and the menu
// stays open to the other option. The preselection still follows the supply
// state, so a user who can't raise shipments isn't steered to finalising
// early. Lacking both, the whole button is disabled with the reason
// (ui-standards/validation.md § permission gating).
//
// Create shipment: nothing remaining → a blocking alert distinguishing "no supply quantities
// yet" from "all lines fulfilled", no call; otherwise a confirmation, then
// creation and navigation to the new shipment. Confirm Finalised: always a
// confirmation — warning (with the not-fully-supplied count and the
// no-further-shipments note) while any remainder is positive, plain
// otherwise; the save is an order-level save carrying the whole-record
// validation of any header edit (rules › finalising), so a reasons rejection
// flags the offending lines' Reason cells. Failures surface inline in the
// open dialog, never a toast (S6). A finalise that lands closes the dialog and
// hides the split button, so the bar's message slot flashes the status it
// reached, "Finalised" (issue #1127; spec/ui-standards/controls.md § action
// feedback). Create shipment needs no flash: it navigates to the new
// shipment, which is the result.

// The finalise dialog's phases; the raise dialog's cover its client-side
// refusal too.
type FinalisePhase = 'confirm' | 'saving' | 'error';
type RaisePhase = 'blocked' | 'inactive' | 'confirm' | 'creating' | 'error';

export interface RequisitionStatusFooterProps {
  storeId: string;
  node: RequisitionInfoFragment;
  /** The standing editability gate (New, approval clear, store enabled). */
  editable: boolean;
  /**
   * Approval alone blocks editing → the button shows DISABLED instead of
   * hiding (spec S2 § footer).
   */
  approvalBlocked: boolean;
  /** Why the user can't change the requisition (no edit permission). */
  editReason?: string | undefined;
  /**
   * Some line has a supply quantity. The screen holds one page of lines, so
   * it asks the server rather than looking at every line.
   */
  anySupply: boolean;
  /**
   * The line table's pager, hosted in this bar rather than a band of its own
   * (spec/ui-standards § tables → pagination). It renders nothing until the
   * lines outrun one page.
   */
  pagination: PaginationProps;
  /** A finalise succeeded — splice the returned node back (no refetch). */
  onSaved: (node: RequisitionInfoFragment) => void;
  /**
   * The lines a reasons rejection named, so the detail flags their Reason
   * cells; called with [] on any other outcome to clear stale flags.
   */
  onReasonsNotProvided: (lineIds: string[]) => void;
}

export const RequisitionStatusFooter: Component<
  RequisitionStatusFooterProps
> = props => {
  const navigate = useNavigate();
  // The user's explicit menu pick; undefined = follow the supply state.
  const [choice, setChoice] = createSignal<string>();
  const [finaliseOpen, setFinaliseOpen] = createSignal(false);
  const [finalisePhase, setFinalisePhase] =
    createSignal<FinalisePhase>('confirm');
  // The warn-variant copy is decided when the dialog OPENS (the count could
  // move under a live refetch while it is up).
  const [warnCount, setWarnCount] = createSignal(0);
  const [raiseOpen, setRaiseOpen] = createSignal(false);
  const [raisePhase, setRaisePhase] = createSignal<RaisePhase>('confirm');
  const [errorMessage, setErrorMessage] = createSignal<string>();
  // Remaining items that are no longer active: the shipment leaves them out.
  const [leftOut, setLeftOut] = createSignal<string[]>([]);
  const saved = createFlash<string>();

  // The raise pre-check and the finalise warning count (contract › raising a
  // shipment): the lines with a positive remainder, server-computed.
  const remainingCount = () => props.node.linesRemainingToSupply.totalCount;
  // No line has a supply quantity at all — the other nothing-to-raise message.
  const noSupplyYet = () => !props.anySupply;

  // The preselected primary action (spec S2 § footer): Create shipment while
  // any line remains unsupplied (or none has a supply quantity); Confirm
  // Finalised once every line is fully supplied.
  // Why each option is withheld, or undefined when the user may use it.
  const optionReason = (value: string) =>
    value === 'shipment'
      ? hasPermission('REQUISITION_CREATE_OUTBOUND_SHIPMENT')
        ? undefined
        : t('messages.create-shipment-from-requisition-not-allowed')
      : props.editReason;
  // Lacking both, the whole button is withheld with the edit reason.
  const buttonReason = () =>
    optionReason('shipment') !== undefined &&
    optionReason('finalised') !== undefined
      ? optionReason('finalised')
      : undefined;
  const defaultChoice = () =>
    remainingCount() > 0 || noSupplyYet() ? 'shipment' : 'finalised';
  const selected = () => choice() ?? defaultChoice();

  // Forward statuses only (ui-standards › controls § split button, D40): the
  // current status is never offered, so a New requisition's menu holds Create
  // shipment and Confirm Finalised.
  const options = () =>
    [
      { value: 'shipment', label: t('button.create-shipment') },
      {
        value: 'finalised',
        label: t('button.save-and-confirm-status', {
          status: t('status.finalised'),
        }),
      },
    ].map(option => ({
      ...option,
      disabled: optionReason(option.value) !== undefined,
      disabledReason: optionReason(option.value),
    }));

  // --- Create shipment (rules › raising a shipment) -------------------------

  const openRaise = async () => {
    setErrorMessage(undefined);
    setLeftOut([]);
    // The client-side refusal: nothing remaining — no server call. The
    // permission is checked before this, on the button.
    if (remainingCount() === 0) setRaisePhase('blocked');
    else {
      // An inactive item gets no placeholder, so the shipment leaves it out;
      // with nothing else remaining there is nothing to raise (OMS-REG-DIST-06.50).
      const remaining = props.node.linesRemainingToSupply.nodes;
      const inactive = await inactiveItems(
        props.storeId,
        remaining.map(line => line.itemId)
      );
      if (!inactive) return;
      const inactiveIds = new Set(inactive.map(item => item.id));
      setLeftOut(inactive.map(item => item.name));
      setRaisePhase(
        remaining.every(line => inactiveIds.has(line.itemId))
          ? 'inactive'
          : 'confirm'
      );
    }
    setRaiseOpen(true);
  };

  const runRaise = async () => {
    if (raisePhase() !== 'confirm') return;
    setRaisePhase('creating');
    const result = await createShipmentFromRequisition(
      props.storeId,
      props.node.id
    );
    if (result.kind === 'created') {
      setRaiseOpen(false);
      navigate(
        `/${props.storeId}/distribution/outbound-shipment/${result.invoiceId}`
      );
      return;
    }
    if (result.kind === 'error') {
      // Failure keeps the confirmation open with the error inline (S6).
      setErrorMessage(result.message);
      setRaisePhase('error');
      return;
    }
    // Transport/unexpected → the global modal already surfaced it.
    setRaisePhase('confirm');
  };

  // --- Confirm Finalised (rules › finalising) --------------------------------

  const openFinalise = () => {
    setErrorMessage(undefined);
    setWarnCount(remainingCount());
    setFinalisePhase('confirm');
    setFinaliseOpen(true);
  };

  const runFinalise = async () => {
    if (finalisePhase() !== 'confirm') return;
    setFinalisePhase('saving');
    // An order-level save with the whole-record validation of any header
    // edit: reasons guard (naming lines), emergency cap, cannot-edit.
    const result = await saveRequisitionFields(props.storeId, {
      id: props.node.id,
      status: 'FINALISED',
    });
    if (result.kind === 'saved') {
      props.onReasonsNotProvided([]);
      props.onSaved(result.node);
      setFinaliseOpen(false);
      saved.show(statusLabel(result.node.status));
      return;
    }
    if (result.kind === 'error') {
      props.onReasonsNotProvided(result.reasonLineIds);
      setErrorMessage(result.message);
      setFinalisePhase('error');
      return;
    }
    setFinalisePhase('confirm');
  };

  const onAction = () => {
    if (selected() === 'shipment') void openRaise();
    else if (selected() === 'finalised') openFinalise();
  };

  return (
    <ContentFooter>
      <StatusIndicator
        recordId={props.node.id}
        steps={statusSteps(props.node)}
        current={currentStatusStep(props.node.status)}
      />
      {/* Spread from the LIVE prop object, so offset and total changes
          reach it. */}
      <Pagination {...props.pagination} inBar />
      <ContentFooterMessage message={saved.value()} recordId={props.node.id} />
      <ContentFooterActions>
        {/* No Close here (D103): leaving the requisition is the breadcrumb's
            job, in the app bar, where every other screen puts it. */}
        {/* Hidden when not editable — except approval-only blocking, which
            shows it disabled (spec S2 § footer). */}
        <Show when={props.editable || props.approvalBlocked}>
          <SplitButton
            icon={
              selected() === 'shipment' ? (
                <PlusCircleIcon />
              ) : (
                <ArrowRightIcon />
              )
            }
            options={options()}
            value={selected()}
            onValueChange={setChoice}
            // The status-change convention: a menu pick SELECTS; the main
            // button acts.
            menuSelectsOnly
            onAction={onAction}
            menuLabel={t('button.save-and-confirm-status', {
              status: t('status.finalised'),
            })}
            disabled={props.approvalBlocked || buttonReason() !== undefined}
            disabledReason={
              props.approvalBlocked
                ? t('error.cannot-edit-requisition')
                : buttonReason()
            }
            testId="status-change-button"
          />
        </Show>
      </ContentFooterActions>

      {/* Create shipment — the confirmation, or the client-side refusal
          (nothing remaining), or the inline failure. */}
      <Show when={raiseOpen()}>
        <Dialog
          open
          dismissable={raisePhase() !== 'creating'}
          onClose={() => setRaiseOpen(false)}
          testId="create-shipment-modal"
          title={
            raisePhase() === 'confirm' || raisePhase() === 'creating'
              ? t('heading.create-outbound-shipment')
              : t('heading.cannot-do-that')
          }
          description={
            <Switch
              fallback={
                <>
                  {t('messages.create-outbound-from-requisition')}
                  <Show when={leftOut().length > 0}>
                    <Alert severity="info" testId="inactive-items-left-out">
                      {tPlural(
                        'messages.requisition-inactive-items-left-out',
                        leftOut().length,
                        { items: formatList(leftOut()) }
                      )}
                    </Alert>
                  </Show>
                </>
              }
            >
              <Match when={raisePhase() === 'blocked'}>
                {/* Distinguishes "no supply quantities yet" from "all lines
                    fulfilled" (rules › raising a shipment). */}
                <Alert severity="warning">
                  {noSupplyYet()
                    ? t('message.all-lines-have-no-supply-quantity')
                    : t('message.all-lines-have-been-fulfilled')}
                </Alert>
              </Match>
              <Match when={raisePhase() === 'inactive'}>
                <Alert severity="warning">
                  {tPlural(
                    'messages.requisition-only-inactive-items',
                    leftOut().length,
                    { items: formatList(leftOut()) }
                  )}
                </Alert>
              </Match>
              <Match when={raisePhase() === 'error'}>
                <Alert severity="error">{errorMessage()}</Alert>
              </Match>
            </Switch>
          }
          actions={
            <Switch
              fallback={
                // confirm / creating: Cancel (hidden while creating) + the
                // loading confirm — the standard icon-less dialog-footer pair
                // (controls › dialogs, D55).
                <>
                  <Show when={raisePhase() === 'confirm'}>
                    <CancelButton
                      data-testid="dialog-button-cancel"
                      onClick={() => setRaiseOpen(false)}
                    />
                  </Show>
                  <OkButton
                    data-testid="confirmation-modal-ok"
                    loading={raisePhase() === 'creating'}
                    onClick={() => void runRaise()}
                  />
                </>
              }
            >
              {/* The refusals and the failure have nothing to submit — a
                  single Close. */}
              <Match
                when={
                  raisePhase() === 'blocked' ||
                  raisePhase() === 'inactive' ||
                  raisePhase() === 'error'
                }
              >
                <Button
                  variant="secondary"
                  confirms="plain"
                  onClick={() => setRaiseOpen(false)}
                >
                  {t('button.close')}
                </Button>
              </Match>
            </Switch>
          }
        />
      </Show>

      {/* Confirm Finalised — the warn variant while any remainder is
          positive, the plain confirm otherwise (a never-supplied line has a
          zero remainder, so an unsupplied requisition gets the plain one). */}
      <Show when={finaliseOpen()}>
        <Dialog
          open
          dismissable={finalisePhase() !== 'saving'}
          onClose={() => setFinaliseOpen(false)}
          testId="confirmation-modal"
          title={
            warnCount() > 0
              ? t('heading.confirm-finalise')
              : t('heading.are-you-sure')
          }
          description={
            <Switch
              fallback={
                <Show
                  when={warnCount() > 0}
                  fallback={t('messages.confirm-status-as', {
                    status: t('status.finalised'),
                  })}
                >
                  {/* The no-further-shipments note above the count message
                      (spec S2 § footer). */}
                  <Alert severity="info">{t('info.no-shipment')}</Alert>
                  {tPlural('messages.confirm-not-fully-supplied', warnCount())}
                </Show>
              }
            >
              <Match when={finalisePhase() === 'error'}>
                <Alert severity="error">{errorMessage()}</Alert>
              </Match>
            </Switch>
          }
          actions={
            <Switch
              fallback={
                // confirm / saving: the standard icon-less pair (D55).
                <>
                  <Show when={finalisePhase() === 'confirm'}>
                    <CancelButton
                      data-testid="dialog-button-cancel"
                      onClick={() => setFinaliseOpen(false)}
                    />
                  </Show>
                  <OkButton
                    data-testid="confirmation-modal-ok"
                    loading={finalisePhase() === 'saving'}
                    onClick={() => void runFinalise()}
                  />
                </>
              }
            >
              {/* Failure: nothing to submit — a single Close. */}
              <Match when={finalisePhase() === 'error'}>
                <Button
                  variant="secondary"
                  confirms="plain"
                  onClick={() => setFinaliseOpen(false)}
                >
                  {t('button.close')}
                </Button>
              </Match>
            </Switch>
          }
        />
      </Show>
    </ContentFooter>
  );
};
