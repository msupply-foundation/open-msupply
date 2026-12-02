import {
  createEffect,
  createRenderEffect,
  createResource,
  createSignal,
  on,
  onCleanup,
  For,
  Show,
  Suspense,
  type Component,
} from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { useNavigate, useParams, useSearchParams } from '@solidjs/router';
import { locale, setWordingContext, t } from '@/intl';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { hasPermission } from '@/store/storeContext';
import { Page } from '@/ui/layout/Page/Page';
import { createSidePanelOpen } from '@/ui/layout/SidePanel/createSidePanelOpen';
import { Header } from '@/ui/layout/Header/Header';
import { Breadcrumb } from '@/ui/layout/Header/Breadcrumb';
import { HeaderButtons } from '@/ui/layout/Header/HeaderButtons';
import { Tabs, TabList, TabPanel, type TabDef } from '@/ui/elements/tabs/Tabs';
import { Button } from '@/ui/elements/buttons/Button';
import { Alert } from '@/ui/elements/feedback/Alert';
import { ConfirmDialog } from '@/ui/elements/feedback/ConfirmDialog';
import { Spinner } from '@/ui/elements/feedback/Spinner';
import { ClockIcon, HelpIcon } from '@/ui/icons';
import { ExportPrintButton } from '@/domain/reports';
import { userGuideUrl } from '@/sections/help/helpLogic';
import { TenderFrame, type TenderFrameFragment } from '../tender.generated';
import { SummaryTab } from '../summary/SummaryTab';
import { TenderLog } from '../log/TenderLog';
import { browserTimezoneOffsetHours } from '../../procurement-overview/tenderOverview';
import { TenderTermLine, TenderTitleStatus } from './TenderHeader';
import {
  responseWording,
  tenderCrumbLabel,
  tenderOfStore,
} from './tenderDetails';
import { MarkAsSentReminder } from './MarkAsSentReminder';
import { PageNoticeAlert } from './PageNoticeAlert';
import { noticeAtPageTop, noticeSurface } from './pageNotice';
import { SaveStatus } from './SaveStatus';
import { createSaveTracker } from './saveTracker';
import { TenderPageFooter } from './TenderPageFooter';
import {
  TenderPageProvider,
  createNextActions,
  createStepFlags,
  createStepsDone,
  visibleNotice,
  type PageNotice,
  type TenderPage as TenderPageApi,
} from './TenderPageContext';
import { evaluateListPath } from '../../procurement-evaluation/linePage';
import { INITIAL_PRICE_BLIND } from '../../procurement-evaluation/priceBlind';
import { STAGE_TABS } from './stageTabs';
import { TenderItemsDownload } from '../../procurement-items/TenderItemsDownload';
import styles from './TenderPage.module.css';
import { finishedStep, stepDef, visibleFlag } from './stepFlags';
import {
  STEP_KEYS,
  STEP_LABEL_KEY,
  resolveTab,
  showsLog,
  stepMark,
  tabSearch,
} from './tenderSteps';

// The tender page frame (spec/procurement ui-surface S1, with S5's finalised
// notice and mark-as-sent reminder): the app bar with the breadcrumb, status,
// tags and page actions and the term line under them, the reminder at
// Confirmed, the page-level stepper, the open tab's body under any status
// move's success message, the pinned footer with the open tab's Next action,
// and the log in the side panel (S3). Every stage's tab is rendered inside
// it and reads the page through `useTenderPage()`.
//
// The tender is read NON-SUSPENDING: a change a tab makes re-reads it while a
// window may be open, and a suspend would detach that window. The initial-load
// spinner is the <Show> fallback's (kdd/solid-reactivity-pitfalls › No
// remounts on interaction).
const TenderPageView: Component = () => {
  const params = useParams<{ storeId: string; id: string }>();
  const navigate = useNavigate();
  const [search, setSearch] = useSearchParams<{ tab?: string }>();
  const { stepFlags, setStepFlag } = createStepFlags();
  const { stepsDone, setStepDone, clearStepsDone } = createStepsDone();
  const { setNextAction, nextAction } = createNextActions();
  const [lineCrumb, setLineCrumb] = createSignal<string>();
  const saves = createSaveTracker();
  // The Evaluate line page's Show prices choice: held here, not in the tab,
  // so it lasts until the user leaves the tender (a different tender starts
  // afresh).
  const [priceBlind, setPriceBlind] = createSignal(INITIAL_PRICE_BLIND);
  createEffect(
    on(
      () => params.id,
      () => setPriceBlind(INITIAL_PRICE_BLIND),
      { defer: true }
    )
  );
  const [notice, setNotice] = createSignal<PageNotice>();
  // The log in the side panel, opened from the header's Log button, the
  // status popover or Alt+M (the page's more-info panel, KB-R2). It starts
  // closed and closes when the user moves to another tender. Only a user who
  // can view the log has it.
  const canViewLog = () => hasPermission('LOG_QUERY');

  // Evaluate's line page has its own details panel in the same slot, and
  // answers Alt+M itself; the log's actions step aside there unless the log is
  // the panel showing, so each key acts on the panel the user can see and the
  // palette lists each entry once. They also stay out of the way for a user
  // with no log. The line page says it's open as it mounts, before its line
  // has loaded.
  const [linePageOpen, setLinePageOpen] = createSignal(false);
  const [logChoice, setLogOpen] = createSidePanelOpen({
    responsive: false,
    disabled: () => !showsLog(canViewLog()) || (linePageOpen() && !logChoice()),
  });
  const logOpen = () => showsLog(canViewLog()) && logChoice();
  createEffect(
    on(
      () => params.id,
      () => {
        setLogOpen(false);
        clearStepsDone();
        saves.reset();
      },
      { defer: true }
    )
  );

  const [data, { refetch }] = createResource(
    () => ({ storeId: params.storeId, id: params.id }),
    async variables => {
      const result = await graphqlFetch(TenderFrame, {
        ...variables,
        timezoneOffset: browserTimezoneOffsetHours(),
      });
      return result.kind === 'success' &&
        result.data.tender.__typename === 'TenderNode'
        ? result.data.tender
        : undefined;
    }
  );
  const tender = (): TenderFrameFragment | undefined =>
    tenderOfStore(gated(data), params.storeId);

  // A bid on an RFT, a quote otherwise: every tender string with a `_bid`
  // variant follows the open tender's method, and reads as usual once the
  // page closes. A render effect, so the context is set before the page's
  // children render: a string read once at setup gets the tender's word too.
  createRenderEffect(() => {
    const node = tender();
    setWordingContext(node ? responseWording(node) : undefined);
  });
  onCleanup(() => setWordingContext(undefined));

  const page: TenderPageApi = {
    get storeId() {
      return params.storeId;
    },
    get tenderId() {
      return params.id;
    },
    tender,
    refetch: () => void refetch(),
    setStepFlag,
    stepFlags,
    setStepDone,
    stepsDone,
    setNextAction,
    setLineCrumb,
    setLinePageOpen,
    priceBlind,
    setPriceBlind: update => setPriceBlind(update),
    setNotice,
    notice: () => visibleNotice(notice(), tender()?.status),
    logOpen,
    closeLog: () => setLogOpen(false),
    saves,
  };

  const openTab = (node: TenderFrameFragment) =>
    resolveTab(search.tab, node.status);
  const topNotice = (node: TenderFrameFragment) =>
    noticeAtPageTop(openTab(node)) ? page.notice() : undefined;

  const listPath = () => `/${params.storeId}/replenishment/procurement`;
  const toList = () => navigate(listPath(), { replace: true });

  const tabs = (node: TenderFrameFragment): TabDef[] => [
    { value: 'summary', label: t('label.summary') },
    ...STEP_KEYS.map(step => ({
      value: step,
      label: t(STEP_LABEL_KEY[step]),
      step: stepDef(
        stepMark(step, node.status),
        visibleFlag(stepFlags()[step], node.status),
        finishedStep(stepsDone()[step], node.status),
        resolveTab(search.tab, node.status) === step
      ),
    })),
  ];

  return (
    <TenderPageProvider value={page}>
      <Suspense fallback={<Spinner center />}>
        <Show
          when={tender()}
          fallback={
            <Show when={!data.loading} fallback={<Spinner center />}>
              {/* No such tender, or another store's: a blocking modal whose
                  only way on is back to the list (detail-view standard). */}
              <ConfirmDialog
                open
                title={t('error.tender-not-found')}
                message={t('messages.click-to-return-to-tenders')}
                onConfirm={toList}
                onClose={toList}
              />
            </Show>
          }
        >
          {node => (
            <Tabs
              value={resolveTab(search.tab, node().status)}
              onValueChange={tab => setSearch(tabSearch(tab))}
            >
              {/* TO-DO: `shaded` (and the Plan tab's panel cards) trials the
                  shaded body and panels on this page alone. Remove it here
                  once the look is approved and rolled out to every page
                  (#2172). */}
              <Page
                fillBody
                shaded
                contentFooter={
                  <TenderPageFooter
                    action={nextAction(resolveTab(search.tab, node().status))}
                  />
                }
                // The log, kept mounted for a user who can view it and
                // parked while closed, so it slides in and out as every
                // panel does and keeps its filters; it reads the log afresh
                // each time it opens.
                sidePanelOpen={logOpen()}
                sidePanelTitle={t('label.log')}
                sidePanelContent={
                  showsLog(canViewLog()) ? (
                    <TenderLog open={logOpen()} />
                  ) : undefined
                }
                onSidePanelClose={() => setLogOpen(false)}
                header={
                  <Header>
                    <Breadcrumb
                      crumbs={[
                        { label: t('label.tenders'), to: listPath() },
                        {
                          label: tenderCrumbLabel(node()),
                          // While a line page is open, back to the Evaluate
                          // list (evaluation ui-surface EV2 › title row).
                          to: lineCrumb()
                            ? evaluateListPath(params.storeId, params.id)
                            : undefined,
                        },
                        ...(lineCrumb() ? [{ label: lineCrumb()! }] : []),
                      ]}
                      status={
                        <TenderTitleStatus
                          tender={node()}
                          onViewLog={
                            showsLog(canViewLog())
                              ? () => setLogOpen(true)
                              : undefined
                          }
                        />
                      }
                      wrapStatus
                    />
                    <HeaderButtons>
                      <SaveStatus
                        state={saves.state()}
                        resets={saves.resets()}
                      />
                      <ExportPrintButton
                        context="TENDER"
                        dataId={node().id}
                        extra={
                          <TenderItemsDownload
                            storeId={params.storeId}
                            tenderId={node().id}
                          />
                        }
                      />
                      {/* The log: a reference opened now and then, like the
                          reports, not a step. Hidden while it is open. */}
                      <Show when={showsLog(canViewLog()) && !logOpen()}>
                        <Button
                          variant="secondary"
                          icon={<ClockIcon />}
                          collapsible="narrow"
                          title={t('label.log')}
                          data-testid="tender-log-button"
                          onClick={() => setLogOpen(true)}
                        >
                          {t('label.log')}
                        </Button>
                      </Show>
                      <Button
                        variant="secondary"
                        icon={<HelpIcon />}
                        collapsible="narrow"
                        title={t('help')}
                        data-testid="tender-help-button"
                        onClick={() =>
                          window.open(
                            userGuideUrl(locale()),
                            '_blank',
                            'noopener,noreferrer'
                          )
                        }
                      >
                        {t('help')}
                      </Button>
                    </HeaderButtons>
                    <TenderTermLine tender={node()} />
                    <MarkAsSentReminder tender={node()} />
                    <TabList tabs={tabs(node())} />
                  </Header>
                }
              >
                {/* The page-level notices, at the top of the page body above
                    the tab content, with the tenders prototype's padding
                    (`.notice`), on the open tab's own ground: white over a
                    table page, the shade over Plan's and Summary's panels.
                    Finalised: one notice (S5), on every tab. After a status
                    move pressed on any tab (confirming, uploading, marking as
                    sent): its success message, until dismissed or the next
                    status move, on every tab but Source, which places it in
                    its own flow. */}
                <Show when={node().status === 'FINALISED' || topNotice(node())}>
                  <div
                    class={styles.notices}
                    data-surface={noticeSurface(openTab(node()))}
                  >
                    <Show when={node().status === 'FINALISED'}>
                      <Alert
                        severity="neutral"
                        testId="tender-finalised-notice"
                      >
                        {t('messages.tender-finalised-notice')}
                      </Alert>
                    </Show>
                    <Show when={topNotice(node())}>
                      {shown => (
                        <PageNoticeAlert
                          notice={shown()}
                          onDismiss={() => setNotice(undefined)}
                        />
                      )}
                    </Show>
                  </div>
                </Show>
                <TabPanel value="summary">
                  <SummaryTab />
                </TabPanel>
                <For each={STEP_KEYS}>
                  {step => (
                    <TabPanel value={step}>
                      <Dynamic component={STAGE_TABS[step]} />
                    </TabPanel>
                  )}
                </For>
              </Page>
            </Tabs>
          )}
        </Show>
      </Suspense>
    </TenderPageProvider>
  );
};

export default TenderPageView;
