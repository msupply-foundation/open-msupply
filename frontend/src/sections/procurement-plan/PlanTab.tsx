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
import { t } from '@/intl';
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
import {
  TenderBasicsWindow,
  type BasicsSaveResult,
} from '../procurement/basics/TenderBasicsWindow';
import {
  basicsOf,
  type TenderBasics,
} from '../procurement/basics/tenderBasics';
import { PlanDetailsCard } from './PlanDetailsCard';
import { ToConfirmNotice } from '../procurement/frame/ToConfirmNotice';
import { confirmedNotice } from '../procurement/frame/tenderDetails';
import {
  basicsUpdateInput,
  changesInBasicsWindow,
  firstGapField,
  gapOpensBasicsWindow,
  gapsStillListed,
  internalDocumentsPanel,
  nextItemsAction,
  planDone,
  planStepFlag,
  planToConfirm,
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

// The header's save status (saveTracker.ts). The fields whose box keeps the
// user's typing when a save is refused (createCommitDraft, the months box):
// a later answer from the server doesn't redraw them, so their failure stays
// until they are saved or the tab is left. Every other field shows the
// tender's value, which each answer redraws.
const TYPED_FIELDS: ReadonlySet<PlanChange['field']> = new Set([
  'reference',
  'description',
  'notes',
  'contractPeriod',
]);
const PLAN_SHOWN = 'plan:shown';

/** What a Plan change saves: its field, and which category. */
const planSaveKey = (change: PlanChange): string => {
  const field =
    change.field === 'category' ? `category:${change.key}` : change.field;
  return TYPED_FIELDS.has(change.field)
    ? `plan:typed:${field}`
    : `${PLAN_SHOWN}:${field}`;
};
/** An upload or removal in one of the tab's document panels. */
const documentsSaveKey = (purpose: string) => `plan:documents:${purpose}`;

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
  // typed in. It reads as the tab opens, when every box shows the server's
  // value, typed ones too: so a Plan save that failed after the tab was last
  // left no longer leaves the page Not saved.
  const [data, { mutate }] = createResource(
    () => ({ storeId: page.storeId, id: page.tenderId }),
    async variables => {
      const result = await page.saves.refresh(
        'plan',
        graphqlFetch(TenderPlan, variables),
        read => read.kind === 'success'
      );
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
  // Resolves to whether the change was kept, for the header's save status.
  const runSave = async (change: PlanChange): Promise<boolean> => {
    setErrors(change.field, undefined);
    const result = await graphqlFetch(UpdateTenderDetails, {
      storeId: page.storeId,
      input: updateInput(page.tenderId, change),
    });
    if (result.kind !== 'success') return false;
    const response = result.data.updateTender;
    if (response.__typename === 'UpdateTenderError') {
      setErrors(
        rejectionField(response.error, change.field),
        response.error.description
      );
      return false;
    }
    mutate(response);
    // The answer is the whole plan as the server keeps it, redrawn.
    page.saves.refreshed(PLAN_SHOWN);
    page.refetch();
    return true;
  };
  // Counted as saving from the moment it is queued, so the status doesn't
  // flicker to Saved between two queued saves.
  const save = (change: PlanChange) => {
    const run = saves.then(() => runSave(change));
    saves = run.then(() => undefined);
    void page.saves.track(planSaveKey(change), run, kept => kept);
  };

  // The Edit tender window changes the description and method, which aren't
  // fields on the tab (spec/procurement/overview S2). Its save queues behind
  // the fields' saves.
  const [editingBasics, setEditingBasics] = createSignal(false);
  const runBasicsSave = async (
    form: TenderBasics
  ): Promise<BasicsSaveResult> => {
    const node = plan();
    if (!node) return { saved: false };
    const result = await graphqlFetch(UpdateTenderDetails, {
      storeId: page.storeId,
      input: basicsUpdateInput(page.tenderId, node, form),
    });
    if (result.kind !== 'success') return { saved: false };
    const response = result.data.updateTender;
    if (response.__typename === 'UpdateTenderError')
      return { saved: false, message: response.error.description };
    mutate(response);
    // The answer is the whole plan as the server keeps it, redrawn.
    page.saves.refreshed(PLAN_SHOWN);
    page.refetch();
    return { saved: true };
  };
  // Opened by a description or method gap, the window is one step of working
  // through the gaps: once it saves, the cursor moves on to the next one.
  let basicsFromGap = false;
  const openBasics = (fromGap: boolean) => {
    basicsFromGap = fromGap;
    setEditingBasics(true);
  };
  const saveBasics = async (form: TenderBasics): Promise<BasicsSaveResult> => {
    const run = saves.then(() => runBasicsSave(form));
    saves = run.then(() => undefined);
    const result = await run;
    if (result.saved && basicsFromGap) focusFirstGap();
    return result;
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
    incoterm: createFocusTarget(),
    advertiseDate: createFocusTarget(),
    quoteDeadline: createFocusTarget(),
    contractPeriod: createFocusTarget(),
    contractEndDate: createFocusTarget(),
  };
  // A notice link: the description and method open the Edit tender window,
  // as their gap does on arrival; the rest put the cursor in their field.
  const fixGap = (field: PlanField) => {
    if (changesInBasicsWindow(field)) openBasics(true);
    else if (field in focus) focus[field as keyof typeof focus].focus();
  };
  const focusFirstGap = () => {
    const field = firstGapField(gaps());
    if (field && field in focus) focus[field as keyof typeof focus].focus();
  };
  // Arriving with `?gaps=1` puts the cursor in the first missing field, or
  // opens the Edit tender window when the description or method is missing.
  createEffect(
    on(
      () => plan() !== undefined,
      loaded => {
        if (!loaded || search.gaps !== '1') return;
        if (gapOpensBasicsWindow(gaps(), canMutate())) {
          openBasics(true);
          return;
        }
        focusFirstGap();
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
  // Leaving the tab drops what its boxes held.
  onCleanup(() => page.saves.discard('plan'));

  return (
    <Show when={plan()}>
      {node => (
        <ContentContainer size="detail" padded>
          <Stack gap="lg">
            <Stack gap="sm">
              <Show when={visiblePlanNotice(listed(), node().status, gaps())}>
                {notice => (
                  <ToConfirmNotice
                    {...planToConfirm(notice(), canMutate(), fixGap)}
                    testId="tender-plan-gaps-note"
                  />
                )}
              </Show>
              <Show when={showsConfirmedNotice(node().status)}>
                <Alert
                  severity="neutral"
                  icon={LockIcon}
                  testId="tender-plan-confirmed-notice"
                >
                  {confirmedNotice('tender.plan.confirmed-notice', node())}
                </Alert>
              </Show>
            </Stack>

            <PlanDetailsCard
              plan={node()}
              canMutate={canMutate()}
              errors={errors}
              onChange={save}
              onEditBasics={() => openBasics(false)}
              focus={focus}
            />

            <TenderBasicsWindow
              open={editingBasics()}
              editing={{
                storeId: page.storeId,
                tenderId: page.tenderId,
                basics: basicsOf(node()),
              }}
              onClose={() => setEditingBasics(false)}
              onSave={saveBasics}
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
                  track={(work, kept) =>
                    page.saves.track(documentsSaveKey('INTERNAL'), work, kept)
                  }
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
                  track={(work, kept) =>
                    page.saves.track(
                      documentsSaveKey('FOR_SUPPLIERS'),
                      work,
                      kept
                    )
                  }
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
