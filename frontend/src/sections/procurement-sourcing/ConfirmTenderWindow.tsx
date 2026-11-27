import {
  createEffect,
  createResource,
  createSignal,
  For,
  Show,
  type Component,
  type JSX,
} from 'solid-js';
import { useLocation } from '@solidjs/router';
import { t, tPlural } from '@/intl';
import {
  customFieldDefinitions,
  customFieldValue,
  resolveOptionName,
  shownCustomFields,
} from '@/domain/customFields';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { Button } from '@/ui/elements/buttons/Button';
import { LinkButton } from '@/ui/elements/buttons/LinkButton';
import { CancelButton } from '@/ui/elements/buttons/StandardButtons';
import { LabelledValue } from '@/ui/elements/typography/LabelledValue';
import { RecordLink } from '@/ui/elements/typography/RecordLink';
import { Text } from '@/ui/elements/typography/Text';
import { ChevronRightIcon, LockIcon } from '@/ui/icons';
import { CardGrid } from '@/ui/layout/CardGrid/CardGrid';
import { DetailCard } from '@/ui/layout/Detail/DetailCard';
import { HStack } from '@/ui/layout/Stack/HStack';
import { Stack } from '@/ui/layout/Stack/Stack';
import { hasPermission } from '@/store/storeContext';
import { useTenderPage } from '../procurement/frame/TenderPageContext';
import { TenderLines } from '../procurement-items/tenderItems.generated';
import { STEP_LABEL_KEY } from '../procurement/frame/tenderSteps';
import {
  canPressConfirm,
  cannotConfirmMessage,
  confirmGapLines,
  confirmSummary,
  gapLinkSearch,
  gapText,
  listsSourceGap,
  openingStepFlags,
  reviewLinkSearch,
  reviewSourceLink,
  routeSummary,
  type GapStep,
} from './confirmWindow';
import { confirmTender, confirmedNotice } from './statusMoves';
import { TenderConfirmWindow } from './tenderStatusMoves.generated';
import styles from './ConfirmTenderWindow.module.css';
import { useWindowSaves } from '../procurement/frame/windowSaves';

/** The tender scope's category custom field, as the Plan tab reads it. */
const CATEGORY_KEY = 'tender_category';

/**
 * The Review and confirm window (spec/procurement/sourcing ui-surface SR7),
 * laid out as the tenders prototype draws it: why the user can't confirm,
 * every page's gaps as links to their tabs, or, with nothing missing, what the
 * approver confirms, one numbered card per step (Plan, Items, Source), each
 * with a link back to its page; then the lock note. Opening it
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
  // The category's name where the deployment shows the field, as Plan does.
  // Read without suspending, like the window's own read.
  const categoryDefinitions = customFieldDefinitions('tender');
  const category = (): string | undefined => {
    const definition = shownCustomFields(categoryDefinitions.noSuspense()).find(
      field => field.key === CATEGORY_KEY
    );
    if (!definition) return undefined;
    const value = customFieldValue(loaded()?.tender.customFields, CATEGORY_KEY);
    return typeof value === 'string' && value
      ? resolveOptionName(definition, value)
      : '';
  };
  const summary = () => {
    const read = loaded();
    return read && gaps().length === 0
      ? confirmSummary(read.tender, read.lines, read.suppliers, category())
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

  const gapHref = (step: GapStep) =>
    `${location.pathname}?${new URLSearchParams(gapLinkSearch(step))}`;
  const reviewHref = (step: GapStep) =>
    `${location.pathname}?${new URLSearchParams(reviewLinkSearch(step))}`;

  // One card per step: its number and name, and the link back to its page,
  // which closes the window.
  const StepCard = (card: {
    step: number;
    stepKey: GapStep;
    review: string | undefined;
    testId: string;
    children: JSX.Element;
  }) => (
    <DetailCard
      step={card.step}
      title={t(STEP_LABEL_KEY[card.stepKey])}
      header="band"
      surface="bordered"
      headingLevel={3}
      testId={card.testId}
      actions={
        <Show when={card.review}>
          {label => (
            <LinkButton
              href={reviewHref(card.stepKey)}
              variant="ghost"
              size="small"
              icon={<ChevronRightIcon />}
              iconPosition="end"
              data-testid={`tender-confirm-review-${card.stepKey}`}
              onClick={() => props.onClose()}
            >
              {label()}
            </LinkButton>
          )}
        </Show>
      }
    >
      {card.children}
    </DetailCard>
  );

  return (
    <Dialog
      open
      onClose={props.onClose}
      dismissable={!working()}
      width="form"
      closeButton
      title={t('tender.sourcing.review-and-confirm-title')}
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
            {t('tender.sourcing.confirm-tender')}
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
            <Stack gap="md" data-testid="tender-confirm-summary">
              <StepCard
                step={1}
                stepKey="plan"
                review={t('tender.sourcing.review-plan')}
                testId="tender-confirm-step-plan"
              >
                <Stack gap="sm">
                  <Text variant="heading" level={4}>
                    {read().plan.description}
                  </Text>
                  <div class={styles.muted}>
                    <Text>{read().plan.sourcing}</Text>
                  </div>
                </Stack>
                <CardGrid minColumnWidth="10rem">
                  <For each={read().plan.facts}>
                    {fact => (
                      <LabelledValue
                        label={fact.label}
                        data-testid={fact.testId}
                      >
                        {fact.value}
                      </LabelledValue>
                    )}
                  </For>
                </CardGrid>
                <Stack gap="sm">
                  <Text variant="subtitle" as="h4">
                    {t('tender.plan.suppliers-title')}
                  </Text>
                  <Show
                    when={read().plan.documents.length > 0}
                    fallback={
                      <div class={styles.muted}>
                        <Text>{t('label.none')}</Text>
                      </div>
                    }
                  >
                    <For each={read().plan.documents}>
                      {name => <Text>{name}</Text>}
                    </For>
                  </Show>
                </Stack>
              </StepCard>
              <StepCard
                step={2}
                stepKey="items"
                review={t('tender.sourcing.review-items')}
                testId="tender-confirm-step-items"
              >
                <Stack gap="sm">
                  <Text variant="subtitle" as="h4">
                    {tPlural(
                      'tender.sourcing.summary-items',
                      read().items.total
                    )}
                  </Text>
                  <Show when={read().items.total > 0}>
                    <For each={read().items.counts}>
                      {count => (
                        <LabelledValue
                          layout="spread"
                          label={count.label}
                          data-testid={count.testId}
                        >
                          {count.value}
                        </LabelledValue>
                      )}
                    </For>
                  </Show>
                </Stack>
              </StepCard>
              <StepCard
                step={3}
                stepKey="source"
                review={(() => {
                  const key = reviewSourceLink(
                    read().route,
                    hasPermission('TENDER_CONFIRM')
                  );
                  return key ? t(key) : undefined;
                })()}
                testId="tender-confirm-step-source"
              >
                <Stack gap="sm" data-testid="tender-confirm-source">
                  <Text variant="subtitle" as="h4">
                    {routeSummary(read())}
                  </Text>
                  <Show
                    when={read().route === 'OTHER'}
                    fallback={
                      <div
                        class={styles.muted}
                        data-testid="tender-confirm-hsh-suppliers"
                      >
                        <Text>{t('tender.sourcing.summary-hsh')}</Text>
                      </div>
                    }
                  >
                    <For each={read().suppliers}>
                      {supplier => (
                        <HStack gap="sm" wrap>
                          <Text mono>{supplier.code}</Text>
                          <Text>{supplier.name}</Text>
                        </HStack>
                      )}
                    </For>
                  </Show>
                </Stack>
              </StepCard>
            </Stack>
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
