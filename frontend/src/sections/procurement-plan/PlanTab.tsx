import {
  createEffect,
  createResource,
  createSignal,
  on,
  onCleanup,
  Show,
  type Component,
} from 'solid-js';
import { createStore } from 'solid-js/store';
import { useSearchParams } from '@solidjs/router';
import { localisedDateTime, t } from '@/intl';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { hasPermission } from '@/store/storeContext';
import { Alert } from '@/ui/elements/feedback/Alert';
import { InfoTooltip } from '@/ui/elements/feedback/InfoTooltip';
import { Text } from '@/ui/elements/typography/Text';
import { LockIcon } from '@/ui/icons';
import { ContentContainer } from '@/ui/layout/ContentContainer/ContentContainer';
import { DetailCard } from '@/ui/layout/Detail/DetailCard';
import { Stack } from '@/ui/layout/Stack/Stack';
import { createFocusTarget } from '@/ui/utils/createFocusTarget';
import { useTenderPage } from '../procurement/frame/TenderPageContext';
import { TenderDocumentsPanel } from '../procurement/documents/TenderDocumentsPanel';
import { PlanDetailsCard } from './PlanDetailsCard';
import { PlanGapsNotice } from './PlanGapsNotice';
import {
  confirmedNotice,
  firstGapField,
  gapsStillListed,
  internalDocumentsPanel,
  nextItemsAction,
  planDone,
  planStepFlag,
  pressNextItems,
  rejectionField,
  showsConfirmedNotice,
  suppliersDocumentsLocked,
  suppliersDocumentsPanel,
  suppliersLockedText,
  updateInput,
  visiblePlanNotice,
  type PlanChange,
  type PlanField,
} from './planDetails';
import { TenderPlan, UpdateTenderDetails } from './tenderPlan.generated';

/**
 * The Plan tab of the tender page (spec/procurement/plan ui-surface P1):
 * notices, the Tender details card and the two document cards, with Next:
 * Items in the page's footer.
 * Each change is saved as it is made; saves run one after another so a late
 * answer never overwrites a newer one.
 */
export const PlanTab: Component = () => {
  const page = useTenderPage();
  const [search, setSearch] = useSearchParams<{
    tab?: string;
    gaps?: string;
  }>();
  const canMutate = () => hasPermission('TENDER_MUTATE');

  // Read without suspending: a save replaces the node while fields are being
  // typed in.
  const [data, { mutate }] = createResource(
    () => ({ storeId: page.storeId, id: page.tenderId }),
    async variables => {
      const result = await graphqlFetch(TenderPlan, variables);
      return result.kind === 'success' &&
        result.data.tender.__typename === 'TenderNode'
        ? result.data.tender
        : undefined;
    }
  );
  const plan = () => gated(data);

  const [errors, setErrors] = createStore<Partial<Record<PlanField, string>>>(
    {}
  );
  let saves: Promise<void> = Promise.resolve();
  const runSave = async (change: PlanChange) => {
    setErrors(change.field, undefined);
    const result = await graphqlFetch(UpdateTenderDetails, {
      storeId: page.storeId,
      input: updateInput(page.tenderId, change),
    });
    if (result.kind !== 'success') return;
    const response = result.data.updateTender;
    if (response.__typename === 'UpdateTenderError') {
      setErrors(
        rejectionField(response.error, change.field),
        response.error.description
      );
      return;
    }
    mutate(response);
    page.refetch();
  };
  const save = (change: PlanChange) => {
    saves = saves.then(() => runSave(change));
  };

  // The gaps are listed by Next: Items, or on arrival from the Confirm window
  // (`?gaps=1`); the note and the step count show from then until they are
  // fixed.
  const [listed, setListed] = createSignal(
    search.gaps === '1' || page.stepFlags().plan !== undefined
  );
  const gaps = () => plan()?.confirmGaps ?? [];
  createEffect(() => {
    if (!plan()) return;
    if (listed() && !gapsStillListed(listed(), gaps())) setListed(false);
    page.setStepFlag('plan', planStepFlag(listed(), gaps()));
    page.setStepDone('plan', planDone(gaps()));
  });

  const focus = {
    description: createFocusTarget(),
    method: createFocusTarget(),
    incoterm: createFocusTarget(),
    advertiseDate: createFocusTarget(),
    quoteDeadline: createFocusTarget(),
    term: createFocusTarget(),
    contractPeriod: createFocusTarget(),
    contractEndDate: createFocusTarget(),
  };
  const focusField = (field: PlanField) => {
    if (field in focus) focus[field as keyof typeof focus].focus();
  };
  // Arriving with `?gaps=1` puts the cursor in the first missing field.
  createEffect(
    on(
      () => plan() !== undefined,
      loaded => {
        if (!loaded || search.gaps !== '1') return;
        const field = firstGapField(gaps());
        if (field && field in focus) focus[field as keyof typeof focus].focus();
      }
    )
  );

  const nextItems = () => {
    const press = pressNextItems(listed(), gaps());
    setListed(press.listed);
    if (press.open) setSearch({ tab: 'items', gaps: undefined });
  };
  // Next: Items is the page footer's main action, set while the tab is open.
  createEffect(() =>
    page.setNextAction('plan', nextItemsAction(plan()?.status, nextItems))
  );
  onCleanup(() => page.setNextAction('plan', undefined));

  return (
    <Show when={plan()}>
      {node => (
        <ContentContainer padded>
          <Stack gap="lg">
            <Stack gap="sm">
              <Show
                when={visiblePlanNotice(listed(), node().status, gaps())}
              >
                {notice => (
                  <PlanGapsNotice notice={notice()} onFocus={focusField} />
                )}
              </Show>
              <Show when={showsConfirmedNotice(node().status)}>
                <Alert
                  severity="neutral"
                  icon={LockIcon}
                  testId="tender-plan-confirmed-notice"
                >
                  {confirmedNotice(
                    node().confirmedBy?.username ?? '',
                    node().confirmedDatetime
                      ? localisedDateTime(node().confirmedDatetime!)
                      : ''
                  )}
                </Alert>
              </Show>
            </Stack>

            <PlanDetailsCard
              plan={node()}
              canMutate={canMutate()}
              errors={errors}
              onChange={save}
              focus={focus}
            />

            {/* TO-DO: `surface="panel"` here and on the Tender details card
                goes with the tender page's `shaded` body. Remove it once the
                panel is every card's look on a page body (#2172). */}
            <DetailCard
              surface="panel"
              title={t('tender.plan.internal-title')}
              actions={<InfoTooltip text={t('tender.plan.internal-hint')} />}
              testId="tender-plan-internal-documents"
            >
              <Stack gap="sm">
                <Text variant="bodySmall">
                  {t('tender.plan.internal-line')}
                </Text>
                <TenderDocumentsPanel
                  storeId={page.storeId}
                  tenderId={page.tenderId}
                  purpose="INTERNAL"
                  {...internalDocumentsPanel(node().status, canMutate())}
                  emptyText={t('tender.plan.internal-empty')}
                />
              </Stack>
            </DetailCard>

            <DetailCard
              surface="panel"
              title={t('tender.plan.suppliers-title')}
              actions={<InfoTooltip text={t('tender.plan.suppliers-hint')} />}
              testId="tender-plan-supplier-documents"
            >
              <Stack gap="sm">
                <Text variant="bodySmall">
                  {t('tender.plan.suppliers-line')}
                </Text>
                <Show when={suppliersDocumentsLocked(node())}>
                  <Alert
                    severity="neutral"
                    icon={LockIcon}
                    testId="tender-plan-suppliers-locked"
                  >
                    {suppliersLockedText(node().advertisingRoute)}
                  </Alert>
                </Show>
                <TenderDocumentsPanel
                  storeId={page.storeId}
                  tenderId={page.tenderId}
                  purpose="FOR_SUPPLIERS"
                  {...suppliersDocumentsPanel(node().status, canMutate())}
                  emptyText={t('tender.plan.suppliers-empty')}
                />
              </Stack>
            </DetailCard>
          </Stack>
        </ContentContainer>
      )}
    </Show>
  );
};
