import {
  createEffect,
  createMemo,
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
import { StatusBadge } from '@/ui/elements/feedback/StatusBadge';
import { EyeIcon, EyeOffIcon, LockIcon } from '@/ui/icons';
import { ContentContainer } from '@/ui/layout/ContentContainer/ContentContainer';
import { DetailCard } from '@/ui/layout/Detail/DetailCard';
import { FormSection } from '@/ui/layout/Form/FormSection';
import { Stack } from '@/ui/layout/Stack/Stack';
import { createFocusTarget } from '@/ui/utils/createFocusTarget';
import { useTenderPage } from '../procurement/frame/TenderPageContext';
import { TenderDocumentsPanel } from '../procurement/documents/TenderDocumentsPanel';
import { TeamOnlyBadge } from '../procurement/TeamOnlyBadge';
import {
  TenderBasicsWindow,
  type BasicsSaveResult,
} from '../procurement/basics/TenderBasicsWindow';
import {
  basicsOf,
  type TenderBasics,
} from '../procurement/basics/tenderBasics';
import { PlanDetailsCard } from './PlanDetailsCard';
import { PlanNotesField } from './PlanNotesField';
import { ToConfirmNotice } from '../procurement/frame/ToConfirmNotice';
import { createLatestSaves } from '@/domain/debouncedEdit';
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
  planAsChosen,
  pressNextItems,
  rejectionField,
  suppliersDocumentsLocked,
  suppliersDocumentsPanel,
  suppliersLockedText,
  updateInput,
  visiblePlanNotice,
  type PlanChange,
  type PlanField,
} from './planDetails';
import { TenderPlan, UpdateTenderDetails } from './tenderPlan.generated';

/** The internal card's "Your team only" badge, which describes Notes. */
const TEAM_ONLY_ID = 'tender-plan-notes-team-only';

// The header's save status (saveTracker.ts). A change from a box that keeps
// the user's typing when a save is refused (`typed`, as the card reports it)
// isn't redrawn by a later answer from the server, so its failure stays until
// it is saved or the tab is left. Every other field shows the tender's value,
// which each answer redraws.
const PLAN_SHOWN = 'plan:shown';

/** The field a Plan change is to, and for a category which one. */
const planFieldKey = (change: PlanChange): string =>
  change.field === 'category' ? `category:${change.key}` : change.field;
/** What a Plan change saves, for the header's save status. */
const planSaveKey = (change: PlanChange, typed: boolean): string =>
  typed
    ? `plan:typed:${planFieldKey(change)}`
    : `${PLAN_SHOWN}:${planFieldKey(change)}`;
/** An upload or removal in one of the tab's document panels. */
const documentsSaveKey = (purpose: string) => `plan:documents:${purpose}`;

/**
 * The Plan tab of the tender page (spec/procurement/plan ui-surface P1):
 * notices, the Tender details card, Documents for suppliers, and Internal
 * notes and documents, with Next: Items in the page's footer.
 * Each change is saved as it is made, and shows at once: saves run one after
 * another, a field's latest choice replaces its change still waiting to be
 * sent, and a late answer never takes a field back to an older choice
 * (`createLatestSaves`, #2926).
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
  // left is cleared when the tab opens again.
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
  const latest = createLatestSaves<PlanChange>({
    keyOf: planFieldKey,
    send: runSave,
  });
  // What the tab shows: the plan with each choice still saving over it.
  const shownPlan = createMemo(() => {
    const node = plan();
    return node && planAsChosen(node, latest.choices());
  });
  // Counted as saving from the moment it is queued, so the status doesn't
  // flicker to Saved between two queued saves.
  // Resolves to whether the change was kept, for the box that made it.
  const save = (change: PlanChange, typed: boolean): Promise<boolean> =>
    page.saves.track(planSaveKey(change, typed), latest.save(change));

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
    const result = await latest.run(() => runBasicsSave(form));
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
    term: createFocusTarget(),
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
    <Show when={shownPlan()}>
      {node => (
        <ContentContainer size="detail" padded>
          <Stack gap="lg">
            <Show when={visiblePlanNotice(listed(), node().status, gaps())}>
              {notice => (
                <ToConfirmNotice
                  {...planToConfirm(notice(), canMutate(), fixGap)}
                  testId="tender-plan-gaps-note"
                />
              )}
            </Show>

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

            {/* Documents for suppliers first, straight after the details:
                everything suppliers get comes first, and the internal card
                closes the page (ui-surface P1).
                TO-DO: `surface="panel"` here and on the Tender details card
                goes with the tender page's `shaded` body. Remove it once the
                panel is every card's look on a page body (#2172). */}
            <DetailCard
              surface="panel"
              title={t('tender.plan.suppliers-title')}
              titleBadge={
                <StatusBadge
                  label={t('tender.suppliers-see-these')}
                  tone="external"
                  icon={<EyeIcon />}
                  testId="tender-plan-suppliers-see-tag"
                />
              }
              subtitle={t('tender.plan.suppliers-subtitle')}
              testId="tender-plan-supplier-documents"
            >
              <Stack gap="sm">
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
                  track={work =>
                    page.saves.track(documentsSaveKey('FOR_SUPPLIERS'), work)
                  }
                  {...suppliersDocumentsPanel(node().status, canMutate())}
                  headingsHidden
                  fullWidth
                />
              </Stack>
            </DetailCard>

            {/* Everything only the team sees in one card: Notes, then the
                internal documents. Its badge says suppliers don't see them,
                and describes the Notes box to a screen reader. */}
            <DetailCard
              surface="panel"
              title={t('tender.plan.internal-notes-title')}
              titleBadge={
                <TeamOnlyBadge
                  id={TEAM_ONLY_ID}
                  icon={<EyeOffIcon />}
                  testId="tender-plan-team-only-tag"
                />
              }
              testId="tender-plan-internal-documents"
            >
              <Stack gap="lg">
                <PlanNotesField
                  plan={node()}
                  canMutate={canMutate()}
                  error={errors.notes}
                  describedBy={TEAM_ONLY_ID}
                  onChange={save}
                />
                <FormSection
                  title={t('label.documents')}
                  headingLevel="h3"
                  description={t('tender.plan.internal-documents-examples')}
                >
                  <TenderDocumentsPanel
                    storeId={page.storeId}
                    tenderId={page.tenderId}
                    purpose="INTERNAL"
                    track={work =>
                      page.saves.track(documentsSaveKey('INTERNAL'), work)
                    }
                    {...internalDocumentsPanel(node().status, canMutate())}
                    headingsHidden
                    fullWidth
                  />
                </FormSection>
              </Stack>
            </DetailCard>
          </Stack>
        </ContentContainer>
      )}
    </Show>
  );
};
