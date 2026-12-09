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
import { useSearchParams } from '@solidjs/router';
import { homeCurrency, t } from '@/intl';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { createTableConfig } from '@/api/createTableConfig';
import { hasPermission } from '@/store/storeContext';
import { Button } from '@/ui/elements/buttons/Button';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Badge } from '@/ui/elements/feedback/Badge';
import { CheckIcon } from '@/ui/icons';
import { DataTable, type Column } from '@/ui/elements/table/DataTable';
import {
  getCellDefinition,
  getNumberCell,
  getTextCell,
} from '@/ui/elements/table/tableHelpers';
import {
  FilterBar,
  FilterSelect,
  FilterTextInput,
  constructFilters,
  type Filter,
} from '@/ui/elements/selectors/FilterBar';
import { Text } from '@/ui/elements/typography/Text';
import { remToPx } from '@/ui/utils/rem';
import { useTenderPage } from '../procurement/frame/TenderPageContext';
import {
  TenderEvaluationLines,
  TenderExchangeRates,
  TenderPriceBlindPreference,
  type TenderExchangeRatesFragment,
} from './evaluation.generated';
import {
  canOpenLine,
  defaultColumnVisibility,
  deliveryMethodText,
  DEFAULT_FILTER,
  emptyListText,
  EXTRA_COLUMN,
  inLineNumberOrder,
  isBeforeQuotes,
  deliveryTimeText,
  lineItemName,
  manufacturerText,
  offeredPackSize,
  offeredPacks,
  offeredQuantity,
  lineTint,
  linesFilter,
  lineTotal,
  preferredQuoteCell,
  pricePerPackText,
  quotedCurrency,
  quotesCloseNotice,
  quotesDueText,
  quotesText,
  ratesConfirmed,
  ratesReadOnly,
  shelfLifeText,
  showsFilterBar,
  showsNotCheapest,
  showsPreferredDetails,
  totalHeader,
  totalQuotedText,
  viewOptions,
  type EvaluationLine,
  type ListFilter,
  type PreferredCell,
} from './evaluateList';
import { acceptablePlace, showsPreferredColumns } from './directContracting';
import { ExchangeRatesWindow } from './ExchangeRatesWindow';
import { EvaluateLine } from './EvaluateLine';
import {
  arriveAtLine,
  DEFAULT_PRICE_BLIND_METHODS,
  isDirectContracting,
  pricesShown,
  ratesWindowClosed,
  setShowPrices,
  startsPriceBlind,
} from './priceBlind';
import styles from './EvaluateTab.module.css';
// The notice sits in the page notices' own region class, so it lines up with
// a success message above it and the two can't drift apart.
import pageStyles from '../procurement/frame/TenderPage.module.css';

const NO_LINES: EvaluationLine[] = [];

/** A Preferred bid cell's words: a tick once the line is reviewed, muted
 *  while something is left to do. */
const PreferredWords = (props: { cell: PreferredCell }) => (
  <>
    <Show when={props.cell.tick}>
      <span class={styles.tick} aria-hidden="true">
        <CheckIcon />
      </span>
    </Show>
    <span class={props.cell.tone === 'muted' ? styles.muted : undefined}>
      {props.cell.text}
    </span>
  </>
);

/**
 * The tender page's Evaluate tab (spec/procurement/evaluation ui-surface EV1,
 * EV3): before quotes arrive, its empty state only, with Exchange rates
 * disabled under it; then the notice and the tender's lines, with Code or
 * name and Show under Add filter, and Exchange rates. A row with quotes
 * opens its line page in place of the list (`?line=<id>`); a row with none
 * can't be opened. Whether the line page shows prices is kept here, for as
 * long as the tender is open, so it holds as the user moves between lines
 * (rules § price blind evaluation).
 *
 * Both reads are non-suspending: they first fetch when the tab opens, inside
 * the tender page's boundary, and refetch after the rates are confirmed while
 * the window may still be closing (kdd/solid-reactivity-pitfalls › No
 * remounts on interaction).
 */
export const EvaluateTab: Component = () => {
  const page = useTenderPage();
  const [params, setParams] = useSearchParams<{ line?: string }>();
  const canMutate = () => hasPermission('TENDER_MUTATE');
  const canSeeQuotes = () => hasPermission('TENDER_QUOTE_QUERY');

  const tender = () => page.tender();
  const beforeQuotes = () => {
    const status = tender()?.status;
    return !status || isBeforeQuotes(status);
  };

  // Keyed by the tender's id, not a fresh object, so a re-read of the frame's
  // tender doesn't read the rates again.
  const [rates, { mutate: setRates }] = createResource(
    () => (beforeQuotes() ? false : page.tenderId),
    async (tenderId): Promise<TenderExchangeRatesFragment | undefined> => {
      const result = await graphqlFetch(TenderExchangeRates, {
        storeId: page.storeId,
        tenderId,
      });
      return result.kind === 'success' &&
        result.data.tenderExchangeRates.__typename === 'TenderExchangeRatesNode'
        ? result.data.tenderExchangeRates
        : undefined;
    }
  );
  const confirmed = () =>
    ratesConfirmed(gated(rates)?.exchangeRatesConfirmedDatetime);

  const sourcingType = () => tender()?.sourcingType ?? 'COMPETITIVE';
  const directContracting = () => isDirectContracting(sourcingType());

  const [filter, setFilter] = createSignal<ListFilter>(DEFAULT_FILTER);

  // Keyed by the serialised variables, so an equal filter never refetches.
  const [lines, { refetch: refetchLines }] = createResource(
    () =>
      beforeQuotes() || !canSeeQuotes()
        ? false
        : JSON.stringify({
            storeId: page.storeId,
            tenderId: page.tenderId,
            filter: linesFilter(filter(), confirmed(), directContracting()),
          }),
    async serialised => {
      const result = await graphqlFetch(
        TenderEvaluationLines,
        JSON.parse(serialised)
      );
      return result.kind === 'success' &&
        result.data.tenderEvaluationLines.__typename ===
          'TenderEvaluationLinesNode'
        ? result.data.tenderEvaluationLines
        : undefined;
    }
  );
  const rows = createMemo(() =>
    inLineNumberOrder(gated(lines)?.lines ?? NO_LINES)
  );
  const summary = () => gated(lines)?.summary;

  // Back from a line page, the list re-reads what the evaluators changed
  // there.
  createEffect(
    on(
      () => params.line,
      (line, previous) => {
        if (previous && !line) {
          void refetchLines();
        }
      },
      { defer: true }
    )
  );

  const notice = () => {
    const node = tender();
    return node
      ? quotesCloseNotice(
          node.status,
          node.responseDeadlineDatetime,
          new Date()
        )
      : undefined;
  };

  const [ratesOpen, setRatesOpen] = createSignal(false);
  // The window shows the rates as the tab read them: they change only through
  // it, or by loading quotes on another tab, which remounts this one. A fresh
  // read landing mid-edit would rebuild the rows being typed in.
  const openRates = () => setRatesOpen(true);
  const onConfirmed = (confirmedRates: TenderExchangeRatesFragment) => {
    setRates(confirmedRates);
    void refetchLines();
  };

  // Price blind (rules § price blind evaluation): the preference lists the
  // methods whose line pages start price blind. Read once a line opens; while
  // it can't be read, its default.
  const [blindPreference] = createResource(
    () => (params.line ? page.storeId : false),
    async storeId => {
      const result = await graphqlFetch(TenderPriceBlindPreference, {
        storeId,
      });
      return result.kind === 'success'
        ? result.data.preferences.tenderPriceBlindMethods
        : DEFAULT_PRICE_BLIND_METHODS;
    }
  );
  const startsBlind = () => {
    const node = tender();
    return node
      ? startsPriceBlind(
          node.sourcingType,
          node.method,
          gated(blindPreference) ?? DEFAULT_PRICE_BLIND_METHODS
        )
      : true;
  };
  // Kept by the tender page, so the choice outlasts this tab (R2-2).
  const { priceBlind, setPriceBlind } = page;
  // The Exchange rates window is this tab's: leaving the tab closes it.
  onCleanup(() =>
    setPriceBlind(state =>
      state.awaitingRates ? { ...state, awaitingRates: false } : state
    )
  );
  const showPrices = () =>
    pricesShown(priceBlind(), startsBlind(), confirmed());
  const onShowPrices = (on: boolean) =>
    setPriceBlind(state => setShowPrices(state, on, confirmed()));
  // A line that starts with prices while the rates aren't confirmed opens the
  // window as it opens, once the rates and the preference have been read.
  const startKnown = () =>
    rates.state === 'ready' &&
    (blindPreference.state === 'ready' || blindPreference.state === 'errored');
  createEffect(
    on(
      () => [params.line, startKnown()] as const,
      ([line, known]) => {
        if (line && known)
          setPriceBlind(state =>
            arriveAtLine(state, startsBlind(), confirmed())
          );
      }
    )
  );
  const closeRates = () => {
    setRatesOpen(false);
    setPriceBlind(state => ratesWindowClosed(state, confirmed()));
  };

  const linePath = (line: EvaluationLine) =>
    `/${page.storeId}/replenishment/procurement/${page.tenderId}?tab=evaluate&line=${line.id}`;
  const openLine = (line: EvaluationLine) => {
    if (canOpenLine(line)) setParams({ line: line.id });
  };

  const tableConfig = createTableConfig({
    tableId: 'tender-evaluate-lines',
    defaultConfig: {
      base: { columnVisibility: defaultColumnVisibility() },
      compact: { columnVisibility: defaultColumnVisibility() },
    },
  });

  const listFilters: Filter<ListFilter>[] = constructFilters<ListFilter>({
    search: {
      label: () => t('label.code-or-name'),
      render: props => (
        <FilterTextInput
          label={t('label.code-or-name')}
          placeholder={t('label.code-or-name')}
          testId={props.testId}
          value={props.filter().search ?? ''}
          onInput={value => props.setPartialFilter({ search: value || null })}
        />
      ),
    },
    show: {
      label: () => t('table.show'),
      render: props => (
        <FilterSelect
          label={t('table.show')}
          testId={props.testId}
          value={
            props.filter().show === 'ALL_LINES'
              ? ''
              : (props.filter().show ?? '')
          }
          options={viewOptions(confirmed(), directContracting(), summary())}
          onChange={value => props.setPartialFilter({ show: value || null })}
        />
      ),
    },
  });

  const acceptableColumn: Column<EvaluationLine, never> = {
    c: { id: 'acceptable', accessor: line => line.acceptableCount },
    header: () => t('tender.quote.acceptable'),
    ...getNumberCell(),
    size: remToPx(6.5),
  };
  const preferredQuoteColumn: Column<EvaluationLine, never> = {
    c: {
      id: 'preferredQuote',
      accessor: line => preferredQuoteCell(line).text,
    },
    header: () => t('tender.evaluation.preferred-quote'),
    ...getTextCell({ wrapLines: 2 }),
    size: remToPx(15),
    cell: info => (
      <span class={styles.supplier}>
        <PreferredWords cell={preferredQuoteCell(info.row.original)} />
        <Show when={showsNotCheapest(info.row.original, confirmed())}>
          <span data-testid="tender-evaluate-not-cheapest">
            <Badge
              tone="warning"
              label={t('tender.evaluation.not-the-cheapest')}
            />
          </span>
        </Show>
      </span>
    ),
  };
  const preferredDetails = () =>
    showsPreferredColumns(sourcingType()) && showsPreferredDetails(summary());

  // Columns are an accessor: their headers come from t(), and which show
  // follows the summary and how the tender is sourced.
  const columns = (): Column<EvaluationLine, never>[] => [
    {
      c: { key: 'lineNumber' },
      header: () => t('label.line-number'),
      ...getNumberCell(),
      size: remToPx(3.5),
    },
    {
      c: { id: 'itemCode', accessor: line => line.item.code },
      header: () => t('label.code'),
      // As wide as the Items tab's Code column, so the same codes read in
      // full here: the code is how an evaluator matches a line to a template.
      ...getCellDefinition('itemCode'),
      size: remToPx(8),
    },
    {
      c: { id: 'itemName', accessor: lineItemName },
      header: () => t('label.name'),
      ...getCellDefinition('itemName', { wrapLines: 2 }),
      size: remToPx(21.25),
    },
    // On a direct-contracting tender, Acceptable takes the Preferred bid
    // column's place, and there is no Total (rules § direct contracting).
    ...(showsPreferredColumns(sourcingType())
      ? [preferredQuoteColumn]
      : acceptablePlace(sourcingType()) === 'preferredQuote'
        ? [acceptableColumn]
        : []),
    // The preferred bid's details, once any line has one.
    ...(preferredDetails()
      ? ([
          {
            c: { id: 'manufacturer', accessor: manufacturerText },
            header: () => t('label.manufacturer'),
            ...getCellDefinition('manufacturer'),
            size: remToPx(11.25),
          },
          {
            c: { id: 'offeredNumberOfPacks', accessor: offeredPacks },
            header: () => t('tender.quote.offered-packs'),
            ...getNumberCell(),
            size: remToPx(7),
          },
          {
            c: { id: 'offeredPackSize', accessor: offeredPackSize },
            header: () => t('tender.quote.offered-pack-size'),
            ...getNumberCell(),
            size: remToPx(8.5),
          },
          {
            c: { id: 'offeredQuantity', accessor: offeredQuantity },
            header: () => t('tender.evaluation.offered-quantity'),
            ...getNumberCell(),
            size: remToPx(7),
          },
        ] satisfies Column<EvaluationLine, never>[])
      : []),
    {
      c: { key: 'unitName' },
      header: () => t('label.unit'),
      ...getCellDefinition('unitName'),
      size: remToPx(5.5),
    },
    ...(preferredDetails()
      ? [
          {
            c: {
              id: 'total',
              accessor: (line: EvaluationLine) =>
                lineTotal(line, confirmed(), homeCurrency()),
            },
            header: () => totalHeader(confirmed(), homeCurrency()),
            ...getTextCell<EvaluationLine>({ align: 'right' }),
            size: remToPx(8.25),
          },
        ]
      : []),
    // Quotes beside Acceptable, so the two read together: 6 bids, 2
    // acceptable.
    {
      c: { id: 'quoteCount', accessor: quotesText },
      header: () => t('tender.quote.quotes'),
      ...getTextCell({ align: 'right' }),
      size: remToPx(5),
    },
    ...(acceptablePlace(sourcingType()) === 'end' ? [acceptableColumn] : []),
    // The columns that can be added from the column settings.
    {
      c: {
        id: EXTRA_COLUMN.suppliersQuoting,
        accessor: line => line.supplierCount,
      },
      header: () => t('tender.evaluation.suppliers-quoting'),
      ...getNumberCell(),
    },
    {
      c: {
        id: EXTRA_COLUMN.disqualified,
        accessor: line => line.disqualifiedCount,
      },
      header: () => t('tender.quote.disqualified'),
      ...getNumberCell(),
    },
    {
      c: {
        id: EXTRA_COLUMN.requestedNumberOfPacks,
        accessor: line => line.numberOfPacks,
      },
      header: () => t('label.requested-packs'),
      ...getNumberCell(),
    },
    {
      c: {
        id: EXTRA_COLUMN.requestedPackSize,
        accessor: line => line.packSize,
      },
      header: () => t('tender.evaluation.requested-pack-size'),
      ...getNumberCell(),
    },
    {
      c: {
        id: EXTRA_COLUMN.requestedTotal,
        accessor: line => line.totalQuantity,
      },
      header: () => t('tender.evaluation.requested-total'),
      ...getNumberCell(),
    },
    {
      c: {
        id: EXTRA_COLUMN.productSpecifications,
        accessor: line => line.productSpecifications,
      },
      header: () => t('tender.evaluation.specifications'),
      ...getTextCell({ wrapLines: 2 }),
    },
    {
      c: {
        id: EXTRA_COLUMN.supplyConditions,
        accessor: line => line.supplyConditions,
      },
      header: () => t('tender.items.supply-conditions'),
      ...getTextCell({ wrapLines: 2 }),
    },
    {
      c: {
        id: EXTRA_COLUMN.internalComment,
        accessor: line => line.internalComment,
      },
      header: () => t('tender.items.internal-comment'),
      ...getTextCell({ wrapLines: 2 }),
    },
    {
      c: { id: EXTRA_COLUMN.pricePerPack, accessor: pricePerPackText },
      header: () => t('label.price-per-pack'),
      ...getTextCell({ align: 'right' }),
    },
    {
      c: { id: EXTRA_COLUMN.currency, accessor: quotedCurrency },
      header: () => t('label.currency'),
      ...getTextCell(),
    },
    {
      c: { id: EXTRA_COLUMN.totalQuoted, accessor: totalQuotedText },
      header: () => t('tender.evaluation.total-quoted'),
      ...getTextCell({ align: 'right' }),
    },
    {
      c: { id: EXTRA_COLUMN.deliveryTime, accessor: deliveryTimeText },
      header: () => t('tender.quote.delivery-time'),
      ...getTextCell(),
    },
    {
      c: { id: EXTRA_COLUMN.deliveryMethod, accessor: deliveryMethodText },
      header: () => t('tender.quote.delivery-method'),
      ...getTextCell(),
    },
    {
      c: { id: EXTRA_COLUMN.shelfLife, accessor: shelfLifeText },
      header: () => t('tender.quote.shelf-life'),
      ...getTextCell(),
    },
  ];

  return (
    <div class={styles.tab}>
      <Show
        when={params.line}
        fallback={
          <>
            <Show when={notice()}>
              {text => (
                <div class={pageStyles.notices} data-surface="white">
                  <Alert severity="info" testId="tender-evaluate-notice">
                    {text()}
                  </Alert>
                </div>
              )}
            </Show>
            <DataTable
              columns={columns()}
              rows={rows()}
              rowKey={line => line.id}
              filters={
                <Show when={showsFilterBar(tender()?.status)}>
                  <FilterBar
                    filters={listFilters}
                    filter={filter()}
                    onChange={setFilter}
                  />
                  <Button
                    variant="secondary"
                    data-testid="exchange-rates-button"
                    onClick={openRates}
                  >
                    {t('tender.evaluation.exchange-rates')}
                  </Button>
                </Show>
              }
              loading={lines.loading}
              onRowClick={openLine}
              rowClickable={canOpenLine}
              rowHref={line => (canOpenLine(line) ? linePath(line) : undefined)}
              rowTint={lineTint}
              emptyTitle={
                beforeQuotes() ? t('tender.evaluation.empty-title') : undefined
              }
              emptyMessage={
                beforeQuotes()
                  ? quotesDueText(
                      tender()?.responseDeadlineDatetime ?? null,
                      new Date()
                    )
                  : emptyListText(canSeeQuotes())
              }
              empty={
                <Show when={beforeQuotes()}>
                  <div class={styles.emptyAction}>
                    <Button
                      variant="ghost"
                      data-testid="tender-evaluate-empty-exchange-rates"
                      disabled
                    >
                      {t('tender.evaluation.exchange-rates')}
                    </Button>
                    <Text variant="bodySmall" class={styles.reason}>
                      {t('tender.evaluation.exchange-rates-before-quotes')}
                    </Text>
                  </div>
                </Show>
              }
              config={tableConfig.config()}
              setConfig={tableConfig.setConfig}
              onSaveGlobalDefault={
                tableConfig.canSaveGlobalDefault()
                  ? tableConfig.saveGlobalTableConfig
                  : undefined
              }
            />
          </>
        }
      >
        {lineId => (
          <EvaluateLine
            lineId={lineId()}
            showPrices={showPrices()}
            sourcingType={sourcingType()}
            ratesConfirmed={confirmed()}
            ratesConfirmedAt={gated(rates)?.exchangeRatesConfirmedDatetime}
            onShowPrices={onShowPrices}
          />
        )}
      </Show>
      <Show when={ratesOpen() || priceBlind().awaitingRates}>
        <ExchangeRatesWindow
          storeId={page.storeId}
          tenderId={page.tenderId}
          rates={gated(rates)}
          readOnly={ratesReadOnly(tender()?.status ?? 'FINALISED', canMutate())}
          onClose={closeRates}
          onConfirmed={onConfirmed}
        />
      </Show>
    </div>
  );
};
