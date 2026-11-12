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
import { SearchField } from '@/ui/elements/inputs/SearchField';
import { DataTable, type Column } from '@/ui/elements/table/DataTable';
import {
  getCellDefinition,
  getNumberCell,
  getTextCell,
} from '@/ui/elements/table/tableHelpers';
import {
  FilterBar,
  FilterSelect,
  constructFilters,
  type Filter,
} from '@/ui/elements/selectors/FilterBar';
import { Text } from '@/ui/elements/typography/Text';
import { remToPx } from '@/ui/utils/rem';
import { useTenderPage } from '../procurement/frame/TenderPageContext';
import {
  TenderEvaluationAcceptableCounts,
  TenderEvaluationLines,
  TenderExchangeRates,
  TenderPriceBlindPreference,
  type TenderExchangeRatesFragment,
} from './evaluation.generated';
import {
  canOpenLine,
  defaultColumnVisibility,
  deliveryMethodText,
  DEFAULT_SHOW,
  emptyListText,
  evaluatedText,
  EXTRA_COLUMN,
  inLineNumberOrder,
  isBeforeQuotes,
  leadAndDeliveryText,
  lineItemName,
  manufacturerText,
  offeredPackSize,
  offeredPacks,
  offeredQuantity,
  lineTint,
  linesFilter,
  lineTotal,
  preferredQuoteText,
  pricePerPackText,
  quotedCurrency,
  quotesCloseNotice,
  quotesDueText,
  quotesText,
  ratesConfirmed,
  ratesReadOnly,
  shelfLifeText,
  brandNameText,
  showsFilterBar,
  showsNotCheapest,
  showsTotalColumn,
  summaryText,
  totalHeader,
  totalQuotedText,
  viewOptions,
  type CellText,
  type EvaluationLine,
  type ShowFilter,
} from './evaluateList';
import {
  acceptablePlace,
  showsPreferredColumns,
  summaryAcceptableLines,
} from './directContracting';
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

const NO_LINES: EvaluationLine[] = [];

/** A cell's words, muted where they say something is left or missing. */
const Words = (props: { cell: CellText | undefined }) => (
  <span class={props.cell?.muted ? styles.muted : undefined}>
    {props.cell?.text ?? ''}
  </span>
);

/**
 * The tender page's Evaluate tab (spec/procurement/evaluation ui-surface EV1,
 * EV3): before quotes arrive, its empty state only, with Exchange rates
 * disabled under it; then the notice, the summary and the tender's lines,
 * with the free-text search, Show and Exchange rates. A row with quotes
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

  const [show, setShow] = createSignal<ShowFilter>(DEFAULT_SHOW);
  const [search, setSearch] = createSignal('');

  // Keyed by the serialised variables, so an equal filter never refetches.
  const [lines, { refetch: refetchLines }] = createResource(
    () =>
      beforeQuotes() || !canSeeQuotes()
        ? false
        : JSON.stringify({
            storeId: page.storeId,
            tenderId: page.tenderId,
            filter: linesFilter(
              show(),
              search(),
              confirmed(),
              directContracting()
            ),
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

  // A direct-contracting tender's summary counts the lines with an acceptable
  // quote, over every line (rules § direct contracting).
  const [acceptableCounts, { refetch: refetchCounts }] = createResource(
    () =>
      beforeQuotes() || !canSeeQuotes() || !directContracting()
        ? false
        : page.tenderId,
    async tenderId => {
      const result = await graphqlFetch(TenderEvaluationAcceptableCounts, {
        storeId: page.storeId,
        tenderId,
      });
      return result.kind === 'success' &&
        result.data.tenderEvaluationLines.__typename ===
          'TenderEvaluationLinesNode'
        ? result.data.tenderEvaluationLines.lines
        : undefined;
    }
  );
  const acceptableLines = () =>
    summaryAcceptableLines(sourcingType(), gated(acceptableCounts));
  // Shown once what it counts has been read.
  const summaryShown = () =>
    directContracting() && acceptableLines() === undefined
      ? undefined
      : summary();

  // Back from a line page, the list re-reads what the evaluators changed
  // there.
  createEffect(
    on(
      () => params.line,
      (line, previous) => {
        if (previous && !line) {
          void refetchLines();
          if (directContracting()) void refetchCounts();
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

  const showFilters: Filter<ShowFilter>[] = constructFilters<ShowFilter>({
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
          options={viewOptions(confirmed(), directContracting())}
          onChange={value => props.setPartialFilter({ show: value || null })}
        />
      ),
    },
  });

  const acceptableColumn: Column<EvaluationLine, never> = {
    c: { id: 'acceptable', accessor: line => line.acceptableCount },
    header: () => t('tender.quote.acceptable'),
    ...getNumberCell(),
  };
  const preferredQuoteColumn: Column<EvaluationLine, never> = {
    c: {
      id: 'preferredQuote',
      accessor: line => preferredQuoteText(line).text,
    },
    header: () => t('tender.evaluation.preferred-quote'),
    ...getTextCell(),
    size: remToPx(15),
    cell: info => (
      <span class={styles.supplier}>
        <Words cell={preferredQuoteText(info.row.original)} />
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

  // Columns are an accessor: their headers come from t() and the Total column
  // follows the rates, the summary and how the tender is sourced.
  const columns = (): Column<EvaluationLine, never>[] => [
    {
      c: { key: 'lineNumber' },
      header: () => t('label.line-number'),
      ...getNumberCell(),
      size: remToPx(4),
    },
    {
      c: { id: 'itemCode', accessor: line => line.item.code },
      header: () => t('label.code'),
      ...getCellDefinition('itemCode'),
    },
    {
      c: { id: 'itemName', accessor: lineItemName },
      header: () => t('label.item-name'),
      ...getCellDefinition('itemName', { wrapLines: 2 }),
    },
    {
      c: { id: 'quoteCount', accessor: quotesText },
      header: () => t('tender.quote.quotes'),
      ...getTextCell({ align: 'right' }),
    },
    {
      c: { id: 'evaluated', accessor: line => evaluatedText(line)?.text },
      header: () => t('tender.evaluation.evaluated'),
      ...getTextCell(),
      cell: info => <Words cell={evaluatedText(info.row.original)} />,
    },
    // On a direct-contracting tender, Acceptable takes the Preferred quote
    // column's place, and there is no Total (rules § direct contracting).
    ...(showsPreferredColumns(sourcingType())
      ? [preferredQuoteColumn]
      : acceptablePlace(sourcingType()) === 'preferredQuote'
        ? [acceptableColumn]
        : []),
    {
      c: {
        id: 'manufacturer',
        accessor: manufacturerText,
      },
      header: () => t('label.manufacturer'),
      ...getCellDefinition('manufacturer'),
    },
    {
      c: {
        id: 'offeredNumberOfPacks',
        accessor: offeredPacks,
      },
      header: () => t('tender.quote.offered-packs'),
      ...getNumberCell(),
    },
    {
      c: {
        id: 'offeredPackSize',
        accessor: offeredPackSize,
      },
      header: () => t('tender.quote.offered-pack-size'),
      ...getNumberCell(),
    },
    {
      c: {
        id: 'offeredQuantity',
        accessor: offeredQuantity,
      },
      header: () => t('tender.evaluation.offered-quantity'),
      ...getNumberCell(),
    },
    {
      c: { key: 'unitName' },
      header: () => t('label.unit'),
      ...getCellDefinition('unitName'),
    },
    ...(showsPreferredColumns(sourcingType()) && showsTotalColumn(summary())
      ? [
          {
            c: {
              id: 'total',
              accessor: (line: EvaluationLine) =>
                lineTotal(line, confirmed(), homeCurrency()),
            },
            header: () => totalHeader(confirmed(), homeCurrency()),
            ...getTextCell<EvaluationLine>({ align: 'right' }),
          },
        ]
      : []),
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
      c: { id: EXTRA_COLUMN.leadAndDelivery, accessor: leadAndDeliveryText },
      header: () => t('tender.evaluation.lead-and-delivery'),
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
    {
      c: { id: EXTRA_COLUMN.brandName, accessor: brandNameText },
      header: () => t('tender.quote.brand'),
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
                <Alert severity="info" testId="tender-evaluate-notice">
                  {text()}
                </Alert>
              )}
            </Show>
            <Show when={summaryShown()}>
              {node => (
                <Text
                  variant="body"
                  class={styles.summary}
                  data-testid="tender-evaluate-summary"
                >
                  {summaryText(node(), acceptableLines())}
                </Text>
              )}
            </Show>
            <DataTable
              columns={columns()}
              rows={rows()}
              rowKey={line => line.id}
              filters={
                <Show when={showsFilterBar(tender()?.status)}>
                  <SearchField
                    label={t('label.code-or-name')}
                    placeholder={t('label.code-or-name')}
                    value={search()}
                    onSearch={setSearch}
                  />
                  <FilterBar
                    filters={showFilters}
                    filter={show()}
                    onChange={setShow}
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
