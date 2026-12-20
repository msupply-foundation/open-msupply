import { createSignal, Show, type Component } from 'solid-js';
import { t } from '../../../intl';
import { CheckboxButton } from '../../../ui/elements/buttons/CheckboxButton';
import { ConfirmDialog } from '../../../ui/elements/feedback/ConfirmDialog';
import { StatusIndicator } from '../../../ui/elements/feedback/StatusIndicator';
import { ContentFooter } from '../../../ui/layout/ContentFooter/ContentFooter';
import { ContentFooterActions } from '../../../ui/layout/ContentFooter/ContentFooterActions';
import { ContentFooterMessage } from '../../../ui/layout/ContentFooter/ContentFooterMessage';
import { createFlash } from '../../../ui/utils/createFlash';
import { StatusChangeAction } from './actions/StatusChangeAction';
import { currentStep, trackStages } from '@/domain/invoice';
import {
  returnKind,
  statusFlow,
  statusLabel,
  statusSteps,
} from './returnStatus';
import type { CustomerReturnInfoFragment } from './customerReturnDetail.generated';

// The return-level footer (spec/customer-returns/ui-surface.md S3 § layout —
// footer): Hold toggle · lifecycle indicator (the kind's sequence, history on
// hover) · spacer · Close · the status-advance split button. Shown only when
// nothing is selected — the selection action bar replaces it.
//
// Hold is a soft pause on status change only (rules § header;
// OMS-REG-DIST-07.7/.32/.33): the
// toggle stays available while the return is editable, confirms before
// flipping, and the messages flip with direction.
//
// A status change that lands is reported in the bar's message slot, as a
// flash of the status it reached, in the crumb's own word (issue #1127;
// spec/ui-standards/controls.md § action feedback) — the split button is gone
// at Verified.

export interface CustomerReturnStatusFooterProps {
  storeId: string;
  node: CustomerReturnInfoFragment;
  /** The standing editability gate (rules § editability). */
  disabled: boolean;
  /** Why the user can't change the return (a missing permission). */
  disabledReason?: string | undefined;
  /** ≥1 line (gates the advance — OMS-REG-DIST-07.38). */
  hasLines: boolean;
  /** The invoice-status-options preference (empty = no restriction). */
  statusOptions: readonly string[];
  /** Toggle hold (a header-level save). */
  onSetHold: (hold: boolean) => void;
  /** A status advance succeeded — merge the returned info over the node. */
  onAdvanced: (node: CustomerReturnInfoFragment) => void;
}

export const CustomerReturnStatusFooter: Component<
  CustomerReturnStatusFooterProps
> = props => {
  const [holdConfirm, setHoldConfirm] = createSignal(false);
  const saved = createFlash<string>();

  const kind = () => returnKind(props.node);
  const holding = () => props.node.onHold;
  // The kind's flow narrowed by the invoice-status-options preference (rules
  // § preference gates), keeping the return's own stage when the preference
  // hides it — the current stage always has a step to mark.
  const flow = () => statusFlow(kind());
  const offered = () =>
    trackStages(flow(), props.statusOptions, props.node.status);

  const onApplied = (node: CustomerReturnInfoFragment) => {
    props.onAdvanced(node);
    saved.show(statusLabel(node.status));
  };

  return (
    <ContentFooter>
      {/* Hold: hidden once the return is no longer editable (a VERIFIED return
          can't change; a transfer return in the sender's hands can't either). */}
      <Show when={!props.disabled}>
        <CheckboxButton
          checked={holding()}
          disabled={props.disabledReason !== undefined}
          data-testid="on-hold-button"
          onChange={() => setHoldConfirm(true)}
        >
          {t('label.hold')}
        </CheckboxButton>
      </Show>

      <StatusIndicator
        recordId={props.node.id}
        steps={statusSteps(offered(), props.node)}
        current={currentStep(offered(), props.node.status)}
      />

      <ContentFooterMessage message={saved.value()} recordId={props.node.id} />

      {/* One inline-end cluster: the Confirm-status split button alone. No
          Close beside it (D103) — leaving the return is the breadcrumb's job,
          in the app bar, where every other screen puts it. */}
      <ContentFooterActions>
        <StatusChangeAction
          storeId={props.storeId}
          node={props.node}
          hasLines={props.hasLines}
          statusOptions={props.statusOptions}
          disabledReason={props.disabledReason}
          onApplied={onApplied}
        />
      </ContentFooterActions>

      {/* Hold confirm: message flips with direction (the reversible pause,
          OMS-REG-DIST-07.32;
          the copy is the current app's on/off-hold confirmations).

          Mounted only while open (kdd/action-modal). A closed <dialog> is still
          in the document, just hidden, so a permanently-mounted one keeps its
          `confirmation-modal` + footer ids matchable — three of them coexist on
          this screen, which is what forced the e2e suite's `.last()` workaround
          (e2e/TESTIDS.md). */}
      <Show when={holdConfirm()}>
        <ConfirmDialog
          open
          onClose={() => setHoldConfirm(false)}
          title={t('heading.are-you-sure')}
          message={
            holding()
              ? t('messages.off-hold-confirmation')
              : t('messages.on-hold-confirmation')
          }
          onConfirm={() => props.onSetHold(!holding())}
        />
      </Show>
    </ContentFooter>
  );
};
