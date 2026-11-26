import {
  createEffect,
  createResource,
  createSignal,
  For,
  Show,
  type Component,
} from 'solid-js';
import { useLocation } from '@solidjs/router';
import { localisedDateTime, t, tPlural } from '@/intl';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { Button } from '@/ui/elements/buttons/Button';
import { CancelButton } from '@/ui/elements/buttons/StandardButtons';
import { LabelledValue } from '@/ui/elements/typography/LabelledValue';
import { RecordLink } from '@/ui/elements/typography/RecordLink';
import { Text } from '@/ui/elements/typography/Text';
import { LockIcon } from '@/ui/icons';
import { HStack } from '@/ui/layout/Stack/HStack';
import { Stack } from '@/ui/layout/Stack/Stack';
import { hasPermission } from '@/store/storeContext';
import { useTenderPage } from '../procurement/frame/TenderPageContext';
import { TenderLines } from '../procurement-items/tenderItems.generated';
import {
  canPressConfirm,
  cannotConfirmMessage,
  confirmGapLines,
  confirmSummary,
  gapLinkSearch,
  gapText,
  listsSourceGap,
  ofTotal,
  openingStepFlags,
  reviewSourceLink,
  routeSummary,
} from './confirmWindow';
import { confirmTender, confirmedNotice } from './statusMoves';
import { TenderConfirmWindow } from './tenderStatusMoves.generated';
import styles from './ConfirmTenderWindow.module.css';
import { useWindowSaves } from '../procurement/frame/windowSaves';

/**
 * The Confirm window (spec/procurement/sourcing ui-surface SR7): why the user
 * can't confirm, every page's gaps as links to their tabs, or, with nothing
 * missing, the summary the approver reads; then the lock note. Opening it
 * lists every page's gaps on its step. Confirming closes it and leaves the
 * success message at the top of the page; a rejection shows here, and the
 * window stays open and re-reads what is missing.
 *
 * It is opened from the Source tab, which owns the Source step's flag: the
 * window calls `onSourceGapListed` when it lists the Source gap, and
 * `onRejected` after a rejection, so the tab re-reads its suppliers and agrees
 * with the window's re-read.
 */
export const ConfirmTenderWindow: Component<{
  onClose: () => void;
  onSourceGapListed: () => void;
  onRejected: () => void;
}> = props => {
  const page = useTenderPage();
  const location = useLocation();

  // Read without suspending: the window opens over the open tab.
  const [data, { refetch }] = createResource(
    () => ({ storeId: page.storeId, tenderId: page.tenderId }),
    async variables => {
      const [window, lines] = await Promise.all([
        graphqlFetch(TenderConfirmWindow, variables),
        graphqlFetch(TenderLines, variables),
      ]);
      if (window.kind !== 'success' || lines.kind !== 'success')
        return undefined;
      const { tender, tenderConfirmPermission, tenderSuppliers } = window.data;
      if (tender.__typename !== 'TenderNode') return undefined;
      return {
        tender,
        permission:
          tenderConfirmPermission.__typename === 'TenderConfirmPermissionNode'
            ? tenderConfirmPermission
            : undefined,
        suppliers:
          tenderSuppliers.__typename === 'TenderSupplierConnector'
            ? tenderSuppliers.nodes
            : [],
        lines:
          lines.data.tenderLines.__typename === 'TenderLineConnector'
            ? lines.data.tenderLines.nodes
            : [],
      };
    }
  );
  const loaded = () => gated(data);
  const gaps = () => loaded()?.tender.confirmGaps ?? [];
  const lines = () => loaded()?.lines ?? [];
  const gapList = () => confirmGapLines(gaps(), lines());
  const cannot = () => cannotConfirmMessage(loaded()?.permission);
  const summary = () => {
    const read = loaded();
    return read && gaps().length === 0
      ? confirmSummary(read.tender, read.lines, read.suppliers)
      : undefined;
  };

  // Opening the window lists every page's gaps on its step.
  createEffect(() => {
    if (!loaded()) return;
    const flags = openingStepFlags(gaps(), lines());
    page.setStepFlag('plan', flags.plan);
    page.setStepFlag('items', flags.items);
    if (listsSourceGap(gaps())) props.onSourceGapListed();
  });

  const [working, setWorking] = createSignal(false);
  const [rejection, setRejection] = createSignal<string>();
  const track = useWindowSaves('status-move:confirm');

  const confirm = async () => {
    if (!canPressConfirm(gaps(), loaded()?.permission, working())) return;
    setWorking(true);
    setRejection(undefined);
    const outcome = await track(
      confirmTender(page.storeId, page.tenderId),
      moved => moved.kind === 'moved'
    );
    setWorking(false);
    if (outcome.kind === 'moved') {
      page.setNotice(confirmedNotice());
      page.refetch();
      props.onClose();
    } else if (outcome.kind === 'rejected') {
      setRejection(outcome.message);
      void refetch();
      props.onRejected();
    }
  };

  const gapHref = (step: Parameters<typeof gapLinkSearch>[0]) =>
    `${location.pathname}?${new URLSearchParams(gapLinkSearch(step))}`;

  return (
    <Dialog
      open
      onClose={props.onClose}
      dismissable={!working()}
      width="form"
      title={t('tender.sourcing.confirm-tender')}
      testId="tender-confirm-window"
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
            data-testid="dialog-button-ok"
            disabled={!canPressConfirm(gaps(), loaded()?.permission, working())}
            loading={working()}
            onClick={() => void confirm()}
          >
            {t('button.confirm')}
          </Button>
        </>
      }
    >
      <Stack gap="md">
        <Show when={cannot()}>
          {message => (
            <Alert severity="warning" testId="tender-confirm-cannot">
              {message()}
            </Alert>
          )}
        </Show>
        <Show when={gapList().length > 0}>
          <Alert severity="error" testId="tender-confirm-gaps">
            <Text>{t('tender.sourcing.gaps-heading')}</Text>
            <ul class={styles.gaps}>
              <For each={gapList()}>
                {line => (
                  <li>
                    <RecordLink
                      href={gapHref(line.step)}
                      testId={`tender-confirm-gap-${line.step}`}
                      onClick={() => props.onClose()}
                    >
                      {gapText(line)}
                    </RecordLink>
                  </li>
                )}
              </For>
            </ul>
          </Alert>
        </Show>
        <Show when={summary()}>
          {read => (
            <HStack
              gap="lg"
              align="start"
              justify="between"
              wrap
              data-testid="tender-confirm-summary"
            >
              <Stack gap="md">
                <Stack gap="sm">
                  <Text variant="heading" level={3}>
                    {read().description}
                  </Text>
                  <Text>{read().sourcing}</Text>
                </Stack>
                <HStack gap="lg" wrap>
                  <LabelledValue label={t('tender.plan.incoterm')}>
                    {read().incoterm}
                  </LabelledValue>
                  <LabelledValue label={t('tender.sourcing.closes')}>
                    {read().closes ? localisedDateTime(read().closes!) : ''}
                  </LabelledValue>
                </HStack>
                <LabelledValue label={t('tender.sourcing.suppliers')}>
                  <Stack gap="sm" data-testid="tender-confirm-source">
                    <Text variant="bodySmall">{routeSummary(read())}</Text>
                    <Show when={read().route === 'OTHER'}>
                      <For each={read().suppliers}>
                        {name => <Text>{name}</Text>}
                      </For>
                    </Show>
                    <Show
                      when={reviewSourceLink(
                        read().route,
                        hasPermission('TENDER_CONFIRM')
                      )}
                    >
                      {key => (
                        <RecordLink
                          href={gapHref('source')}
                          testId="tender-confirm-review-source"
                          onClick={() => props.onClose()}
                        >
                          {t(key())}
                        </RecordLink>
                      )}
                    </Show>
                  </Stack>
                </LabelledValue>
                <LabelledValue label={t('tender.plan.suppliers-title')}>
                  <Show
                    when={read().documents.length > 0}
                    fallback={t('label.none')}
                  >
                    <Stack gap="sm">
                      <For each={read().documents}>
                        {name => <Text>{name}</Text>}
                      </For>
                    </Stack>
                  </Show>
                </LabelledValue>
              </Stack>
              <Stack gap="md">
                <Text variant="subtitle">
                  {tPlural('tender.sourcing.summary-items', read().items.total)}
                </Text>
                <LabelledValue
                  label={t('tender.sourcing.summary-with-specifications')}
                >
                  {ofTotal(read().items.withSpecifications, read().items.total)}
                </LabelledValue>
                <LabelledValue
                  label={t('tender.sourcing.summary-with-supply-conditions')}
                >
                  {ofTotal(
                    read().items.withSupplyConditions,
                    read().items.total
                  )}
                </LabelledValue>
                <LabelledValue label={t('tender.sourcing.summary-total-only')}>
                  {ofTotal(read().items.totalOnly, read().items.total)}
                </LabelledValue>
              </Stack>
            </HStack>
          )}
        </Show>
        <Show when={rejection()}>
          {message => (
            <Alert severity="error" testId="tender-confirm-error">
              {message()}
            </Alert>
          )}
        </Show>
        <Alert
          severity="neutral"
          icon={LockIcon}
          testId="tender-confirm-lock-note"
        >
          {t('tender.sourcing.lock-note')}
        </Alert>
      </Stack>
    </Dialog>
  );
};
