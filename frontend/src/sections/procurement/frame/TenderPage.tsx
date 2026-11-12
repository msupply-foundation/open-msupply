import {
  createEffect,
  createResource,
  createSignal,
  on,
  For,
  Show,
  Suspense,
  type Component,
} from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { useNavigate, useParams, useSearchParams } from '@solidjs/router';
import { locale, t } from '@/intl';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { hasPermission } from '@/store/storeContext';
import { Page } from '@/ui/layout/Page/Page';
import { Header } from '@/ui/layout/Header/Header';
import { Breadcrumb } from '@/ui/layout/Header/Breadcrumb';
import { HeaderButtons } from '@/ui/layout/Header/HeaderButtons';
import { Tabs, TabList, TabPanel, type TabDef } from '@/ui/elements/tabs/Tabs';
import { Button } from '@/ui/elements/buttons/Button';
import { Alert } from '@/ui/elements/feedback/Alert';
import { ConfirmDialog } from '@/ui/elements/feedback/ConfirmDialog';
import { Spinner } from '@/ui/elements/feedback/Spinner';
import { HelpIcon } from '@/ui/icons';
import { ExportPrintButton } from '@/domain/reports';
import { userGuideUrl } from '@/sections/help/helpLogic';
import { TenderFrame, type TenderFrameFragment } from '../tender.generated';
import { SummaryTab } from '../summary/SummaryTab';
import { TenderLogTab } from '../log/TenderLogTab';
import { TenderStatusBadge } from './StatusHistory';
import { TenderDetailsRow } from './TenderDetailsRow';
import { TenderPageFooter } from './TenderPageFooter';
import {
  TenderPageProvider,
  createNextActions,
  createStepFlags,
  type TenderPage as TenderPageApi,
} from './TenderPageContext';
import { evaluateListPath } from '../../procurement-evaluation/linePage';
import { INITIAL_PRICE_BLIND } from '../../procurement-evaluation/priceBlind';
import { STAGE_TABS } from './stageTabs';
import { stepDef, visibleFlag } from './stepFlags';
import {
  STEP_KEYS,
  STEP_LABEL_KEY,
  resolveTab,
  showsLogTab,
  stepMark,
} from './tenderSteps';

// The browser's offset from UTC in hours (east positive), for the node's
// per-day `attention`.
const timezoneOffsetHours = (): number =>
  Math.round(-new Date().getTimezoneOffset() / 60);

// The tender page frame (spec/procurement ui-surface S1, with S5's finalised
// notice): the app bar with the breadcrumb, status and page actions, the
// details row, the page-level stepper, the open tab's body and the pinned
// footer with the open tab's Next action. Every stage's tab is rendered inside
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
  const { setNextAction, nextAction } = createNextActions();
  const [lineCrumb, setLineCrumb] = createSignal<string>();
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

  const [data, { refetch }] = createResource(
    () => ({ storeId: params.storeId, id: params.id }),
    async variables => {
      const result = await graphqlFetch(TenderFrame, {
        ...variables,
        timezoneOffset: timezoneOffsetHours(),
      });
      return result.kind === 'success' &&
        result.data.tender.__typename === 'TenderNode'
        ? result.data.tender
        : undefined;
    }
  );
  const tender = (): TenderFrameFragment | undefined => gated(data);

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
    setNextAction,
    setLineCrumb,
    priceBlind,
    setPriceBlind: update => setPriceBlind(update),
  };

  const listPath = () => `/${params.storeId}/replenishment/procurement`;
  const toList = () => navigate(listPath(), { replace: true });
  const canViewLog = () => hasPermission('LOG_QUERY');

  const tabs = (node: TenderFrameFragment): TabDef[] => [
    { value: 'summary', label: t('label.summary') },
    ...STEP_KEYS.map(step => ({
      value: step,
      label: t(STEP_LABEL_KEY[step]),
      step: stepDef(
        stepMark(step, node.status),
        visibleFlag(stepFlags()[step], node.status)
      ),
    })),
    ...(showsLogTab(canViewLog())
      ? [{ value: 'log', label: t('label.log') }]
      : []),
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
              value={resolveTab(search.tab, node().status, canViewLog())}
              onValueChange={tab => setSearch({ tab })}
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
                    action={nextAction(
                      resolveTab(search.tab, node().status, canViewLog())
                    )}
                  />
                }
                header={
                  <Header>
                    <Breadcrumb
                      crumbs={[
                        { label: t('label.tenders'), to: listPath() },
                        {
                          label: [String(node().number), node().description]
                            .filter(Boolean)
                            .join(' '),
                          // While a line page is open, back to the Evaluate
                          // list (evaluation ui-surface EV2 › title row).
                          to: lineCrumb()
                            ? evaluateListPath(params.storeId, params.id)
                            : undefined,
                        },
                        ...(lineCrumb() ? [{ label: lineCrumb()! }] : []),
                      ]}
                      status={<TenderStatusBadge tender={node()} />}
                    />
                    <HeaderButtons>
                      <ExportPrintButton context="TENDER" dataId={node().id} />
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
                    <TenderDetailsRow tender={node()} />
                    <TabList tabs={tabs(node())} />
                  </Header>
                }
              >
                {/* Finalised: one notice at the top of the page body, above
                    the tab content (S5). */}
                <Show when={node().status === 'FINALISED'}>
                  <Alert severity="neutral" testId="tender-finalised-notice">
                    {t('messages.tender-finalised-notice')}
                  </Alert>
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
                <Show when={showsLogTab(canViewLog())}>
                  <TabPanel value="log">
                    <TenderLogTab />
                  </TabPanel>
                </Show>
              </Page>
            </Tabs>
          )}
        </Show>
      </Suspense>
    </TenderPageProvider>
  );
};

export default TenderPageView;
