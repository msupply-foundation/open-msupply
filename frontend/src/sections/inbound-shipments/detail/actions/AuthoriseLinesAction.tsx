import { createSignal, type Component } from 'solid-js';
import { t } from '../../../../intl';
import { Button } from '../../../../ui/elements/buttons/Button';
import { CheckCircleIcon, XCircleIcon, ClockIcon } from '../../../../ui/icons';
import { batchRefusal, runInboundBatch } from '../inboundShipmentUpdate';
import { reportPermissionDenied } from '@/api/graphql';
import type { LineActionProps } from './DeleteLinesAction';

interface AuthoriseLinesActionProps extends LineActionProps {
  /**
   * Why Approve and Reject are withheld: the edit permission, then the
   * authorise permission. Pending needs only the edit permission, so it takes
   * `disabledReason` (rules → line authorisation).
   */
  authoriseReason?: string | undefined;
}

// Approve / Reject / Pending the selected lines (spec S3 → line-selection
// actions; shown only when the authorisation-required preference is active).
// Sets each line's authorisation status via a batch update. The server blocks
// a status change once the shipment is Received (a no-op is allowed) — a
// rejection stamps the offending lines inline. A missing permission disables
// the button with its reason beforehand; one the server still refuses (a
// permission changed since the screen loaded) opens the permission-denied
// modal.
type LineStatus = 'PASSED' | 'REJECTED' | 'PENDING';

export const AuthoriseLinesAction: Component<
  AuthoriseLinesActionProps
> = props => {
  const [busy, setBusy] = createSignal(false);

  const run = async (status: LineStatus) => {
    if (busy() || props.disabled) return;
    setBusy(true);
    const ids = props.selectedIds();
    const outcome = await runInboundBatch(props.storeId, props.isExternal, {
      updateInboundShipmentLines: ids.map(id => ({ id, status })),
    });
    setBusy(false);
    if (!outcome) return;
    const refusal = batchRefusal(outcome, ids);
    // Passing or rejecting takes the authorise permission (rules → line
    // authorisation), checked before the click; a refusal anyway goes to the
    // permission-denied modal.
    if (refusal?.kind === 'forbidden')
      reportPermissionDenied(refusal.permissions);
    else if (refusal) props.onError(refusal.errors);
    if (outcome.applied) props.onChanged();
  };

  return (
    <>
      <Button
        variant="secondary"
        icon={<CheckCircleIcon />}
        disabled={props.disabled || !!props.authoriseReason}
        disabledReason={props.authoriseReason}
        loading={busy()}
        data-testid="approve-lines-button"
        onClick={() => void run('PASSED')}
      >
        {t('label.approve')}
      </Button>
      <Button
        variant="secondary"
        icon={<XCircleIcon />}
        disabled={props.disabled || !!props.authoriseReason}
        disabledReason={props.authoriseReason}
        loading={busy()}
        data-testid="reject-lines-button"
        onClick={() => void run('REJECTED')}
      >
        {t('label.reject')}
      </Button>
      <Button
        variant="secondary"
        icon={<ClockIcon />}
        disabled={props.disabled || !!props.disabledReason}
        disabledReason={props.disabledReason}
        loading={busy()}
        data-testid="pending-lines-button"
        onClick={() => void run('PENDING')}
      >
        {t('label.pending')}
      </Button>
    </>
  );
};
