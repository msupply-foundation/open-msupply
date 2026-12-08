import {
  createEffect,
  createMemo,
  createSignal,
  on,
  Show,
  type Component,
} from 'solid-js';
import { t } from '../../../intl';
import { ContentFooter } from '../../../ui/layout/ContentFooter/ContentFooter';
import {
  Pagination,
  type PaginationProps,
} from '../../../ui/elements/table/Pagination';
import { ContentFooterActions } from '../../../ui/layout/ContentFooter/ContentFooterActions';
import { CheckboxButton } from '../../../ui/elements/buttons/CheckboxButton';
import { ConfirmDialog } from '../../../ui/elements/feedback/ConfirmDialog';
import { StatusIndicator } from '../../../ui/elements/feedback/StatusIndicator';
import { SplitButton } from '../../../ui/elements/buttons/SplitButton';
import { Alert } from '../../../ui/elements/feedback/Alert';
import { ContentFooterMessage } from '../../../ui/layout/ContentFooter/ContentFooterMessage';
import { createFlash } from '../../../ui/utils/createFlash';
import { ArrowRightIcon } from '../../../ui/icons';
import type { InboundInfoFragment } from './inboundShipmentDetail.generated';
import { inboundShipmentPreferences } from '../../../store/storeContext';
import {
  currentStep,
  filterByStatusPreference,
  trackStages,
} from '@/domain/invoice';
import { updateInboundShipment } from './inboundShipmentUpdate';
import {
  sourceLinkOf,
  reachableStatuses,
  statusDatetime,
  statusFlow,
  statusLabel,
  STATUS_LABELS,
} from './inboundShipmentStatus';

export interface InboundShipmentStatusFooterProps {
  storeId: string;
  node: InboundInfoFragment;
  /**
   * True once Verified — no status change (and Hold is disabled). Gated on
   * `canChangeStatus`, NOT the shipment's edit gate: a Shipped shipment is
   * read-only for edits but must still advance to Delivered.
   */
  disabled: boolean;
  /**
   * Why the user may not change the status — the edit permission they lack.
   * The status button stays shown, disabled with this beside it; Hold, a
   * field, is just disabled.
   */
  disabledReason?: string | undefined;
  /**
   * Why the user may not advance to Verified — the scope's verify permission
   * they lack. The Verified option stays offered, disabled with this under it;
   * when it is the only stage left, the whole button is disabled with it.
   */
  verifyReason?: string | undefined;
  /** Which update twin the advance writes through — the route's scope. */
  isExternal: boolean;
  onSetHold: (hold: boolean) => void;
  /**
   * The line table's pager, hosted HERE rather than in a band of its own
   * (spec/ui-standards § tables → pagination): this bar is present at every
   * line count, so a shipment that pages gets its controls without a second
   * row of chrome. The pager renders itself away when there is nowhere to page
   * to, leaving this bar exactly as it was.
   */
  pagination: PaginationProps;
  /**
   * A status advance committed — the view merges the returned node in place.
   */
  onAdvanced: (node: InboundInfoFragment) => void;
}

// The inbound-shipment status footer (spec S3 → status footer): the Hold text
// toggle (confirm before toggling), the lifecycle StatusIndicator (steps by
// kind, history on hover), and the status-change split button. The advance is
// SUBMITTED, not pre-validated (spec S7 / validation.md → actions): a server
// rejection (on hold, cannot-reverse, cannot-set-shipped-on-manual, pending
// lines) returns and is shown inline at the control, the request preserved.
// A committed advance is reported in the same slot, as a flash of the status
// it reached, in the crumb's own word (issue #1127;
// spec/ui-standards/controls.md § action feedback): the split button is gone
// at Verified, and the crumb alone is easy to miss.
export const InboundShipmentStatusFooter: Component<
  InboundShipmentStatusFooterProps
> = props => {
  const [holdConfirm, setHoldConfirm] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [errorMessage, setErrorMessage] = createSignal<string>();
  const saved = createFlash<string>();

  // A refusal speaks for the record it was raised on. Some views keep this
  // footer mounted while the route swaps in another record, so drop it then.
  // Keyed on the id through a memo: `props.node.id` alone re-runs whenever the
  // view replaces the node object (any refetch), with the id unchanged.
  const recordId = createMemo(() => props.node.id);
  createEffect(on(recordId, () => setErrorMessage(undefined), { defer: true }));

  const sourceLink = () => sourceLinkOf(props.node);
  // Every status surface is limited by the invoice-status-options preference
  // (spec § preference gates — OMS-REG-REPL-03.25); empty = unrestricted. The
  // track also keeps the shipment's OWN stage when the preference hides it, so
  // a transfer resting at the sending store's Picked still marks Picked.
  const allowed = () => inboundShipmentPreferences().invoiceStatusOptions;
  const flow = () => statusFlow(sourceLink(), props.node.status);
  const offered = () => trackStages(flow(), allowed(), props.node.status);
  const steps = () =>
    offered().map(status => ({
      label: STATUS_LABELS[status],
      date: statusDatetime(props.node, status),
    }));
  const reachable = () =>
    filterByStatusPreference(
      reachableStatuses(sourceLink(), props.node.status),
      allowed()
    );

  const advance = async (status: string) => {
    if (busy()) return;
    setBusy(true);
    setErrorMessage(undefined);
    saved.clear();
    const result = await updateInboundShipment(
      props.storeId,
      props.isExternal,
      {
        id: props.node.id,
        status: status as NonNullable<
          Parameters<typeof updateInboundShipment>[2]['status']
        >,
      }
    );
    setBusy(false);
    if (result.kind === 'saved') {
      props.onAdvanced(result.node);
      saved.show(statusLabel(result.node.status));
    } else if (result.kind === 'error') setErrorMessage(result.message);
  };

  const withheld = (status: string) =>
    status === 'VERIFIED' && props.verifyReason !== undefined;
  const options = () =>
    reachable().map(status => ({
      value: status,
      label: `${t('button.confirm')} ${STATUS_LABELS[status]}`,
      disabled: withheld(status),
      disabledReason: withheld(status) ? props.verifyReason : undefined,
    }));
  // The button's own reason: the edit permission first, then — when every
  // stage left is one the user can't reach — the verify permission. Verified
  // is always the last stage, so the preselected option is withheld only then.
  const buttonReason = () =>
    props.disabledReason ??
    (reachable().every(withheld) ? props.verifyReason : undefined);

  return (
    <ContentFooter testId="status-footer">
      {/* Hold — blocks status changes only; disabled once Verified. Toggling
          prompts a confirmation. */}
      <CheckboxButton
        checked={props.node.onHold}
        disabled={props.disabled || props.disabledReason !== undefined}
        data-testid="on-hold-button"
        onChange={() => setHoldConfirm(true)}
      >
        {t('label.hold')}
      </CheckboxButton>

      {/* The current stage always has a step to mark, hidden or not
          (OMS-REG-REPL-03.28). */}
      <StatusIndicator
        recordId={props.node.id}
        steps={steps()}
        current={currentStep(offered(), props.node.status)}
      />

      {/* The line pager, sharing this bar (`inBar` — it sizes to its cluster
          so a crowded bar wraps it whole rather than crushing it). Spread of
          the LIVE prop object, as DataTable does, so offset/total changes
          reach it. */}
      <Pagination {...props.pagination} inBar />

      {/* A rejected advance shows here, full width at the control, request
          preserved. An error the user must act on is never shrunk to a chip;
          it stays until the next attempt. */}
      <Show when={errorMessage()}>
        {message => (
          <Alert severity="error" testId="status-error">
            {message()}
          </Alert>
        )}
      </Show>

      {/* A committed advance flashes the status it reached. */}
      <ContentFooterMessage message={saved.value()} recordId={props.node.id} />

      <ContentFooterActions>
        <Show when={!props.disabled && reachable().length > 0}>
          <SplitButton
            icon={<ArrowRightIcon />}
            options={options()}
            value={reachable()[0]}
            testId="status-change-button"
            menuLabel={t('label.status')}
            disabled={!!buttonReason()}
            disabledReason={buttonReason()}
            onAction={status => void advance(status)}
          />
        </Show>
      </ContentFooterActions>

      {/* Toggling hold confirms first (like the stocktake on-hold toggle). */}
      <ConfirmDialog
        open={holdConfirm()}
        onClose={() => setHoldConfirm(false)}
        title={t('heading.are-you-sure')}
        message={
          props.node.onHold
            ? t('messages.off-hold-confirmation')
            : t('messages.on-hold-confirmation')
        }
        onConfirm={() => {
          props.onSetHold(!props.node.onHold);
          setHoldConfirm(false);
        }}
      />
    </ContentFooter>
  );
};
