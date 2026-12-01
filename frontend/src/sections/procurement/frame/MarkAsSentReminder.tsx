import { createSignal, Show, type Component } from 'solid-js';
import { t } from '@/intl';
import { hasPermission } from '@/store/storeContext';
import { Button } from '@/ui/elements/buttons/Button';
import { StandingBanner } from '@/ui/layout/Header/StandingBanner';
import { MarkAsSentWindow } from '../../procurement-sourcing/StatusMoveWindows';
import {
  showsMarkAsSentAction,
  showsMarkAsSentReminder,
} from '../../procurement-sourcing/statusMoves';
import type { TenderFrameFragment } from '../tender.generated';
import { useTenderPage } from './TenderPageContext';

/**
 * The mark-as-sent reminder (spec/procurement ui-surface S5): at Confirmed,
 * for a tender not advertised through HSH, a standing banner in the page
 * header on every tab, holding Mark as sent for a user who can create and
 * edit tenders. It stays until the tender is marked as sent.
 */
export const MarkAsSentReminder: Component<{
  tender: TenderFrameFragment;
}> = props => {
  const page = useTenderPage();
  const [open, setOpen] = createSignal(false);
  return (
    <Show
      when={showsMarkAsSentReminder(
        props.tender.status,
        props.tender.advertisingRoute
      )}
    >
      <StandingBanner
        severity="info"
        testId="tender-mark-as-sent-reminder"
        actions={
          <Show when={showsMarkAsSentAction(hasPermission('TENDER_MUTATE'))}>
            <Button
              variant="primary"
              data-testid="tender-mark-as-sent"
              onClick={() => setOpen(true)}
            >
              {t('tender.sourcing.mark-as-sent')}
            </Button>
          </Show>
        }
      >
        {t('messages.tender-mark-as-sent-reminder')}
      </StandingBanner>
      <Show when={open()}>
        <MarkAsSentWindow page={page} onClose={() => setOpen(false)} />
      </Show>
    </Show>
  );
};
