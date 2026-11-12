import {
  createEffect,
  createMemo,
  createResource,
  createSignal,
  For,
  on,
  onCleanup,
  Show,
  type Component,
  type JSX,
} from 'solid-js';
import { useSearchParams } from '@solidjs/router';
import { homeCurrency, t } from '@/intl';
import { graphqlFetch } from '@/api/graphql';
import { gated, notFound } from '@/api/gated';
import { createTableConfig } from '@/api/createTableConfig';
import { hasPermission } from '@/store/storeContext';
import { Button } from '@/ui/elements/buttons/Button';
import { IconButton } from '@/ui/elements/buttons/IconButton';
import { Badge } from '@/ui/elements/feedback/Badge';
import { NotFoundNotice } from '@/ui/elements/feedback/NotFoundNotice';
import { StatusBadge } from '@/ui/elements/feedback/StatusBadge';
import { Spinner } from '@/ui/elements/feedback/Spinner';
import { DocumentUploadPanel } from '@/ui/elements/display/DocumentUploadPanel';
import { FieldRow } from '@/ui/elements/inputs/FieldRow';
import { ToggleSwitch } from '@/ui/elements/inputs/ToggleSwitch';
import { DataTable, type Column } from '@/ui/elements/table/DataTable';
import { getTextCell } from '@/ui/elements/table/tableHelpers';
import { LabelledValue } from '@/ui/elements/typography/LabelledValue';
import { Text } from '@/ui/elements/typography/Text';
import {
  SidePanel,
  SidePanelActions,
  SidePanelSection,
  SidePanelSubheading,
} from '@/ui/layout/SidePanel/SidePanel';
import { createSidePanelOpen } from '@/ui/layout/SidePanel/createSidePanelOpen';
import { ChevronLeftIcon, ChevronRightIcon, SidebarIcon } from '@/ui/icons';
import { ALT_M } from '@/ui/utils/shortcuts';
import { remToPx } from '@/ui/utils/rem';
import { useTenderPage } from '../procurement/frame/TenderPageContext';
import {
  TenderEvaluationDocuments,
  TenderEvaluationLine,
} from './evaluation.generated';
import {
  adjustedUnitCostHeader,
  adjustedUnitCostText,
  adjustmentText,
  canChangeQuote,
  decisionText,
  detailText,
  documentCount,
  documentsButtonText,
  isShort,
  leadTimeShortText,
  leadTimeText,
  lineCrumb,
  lineTitle,
  openQuote,
  opensLinePage,
  packDiffers,
  pagerText,
  pricePerPackText,
  productText,
  quantityText,
  QUOTE_COLUMN,
  QUOTE_SORT_KEY,
  quoteAccent,
  quoteColumnVisibility,
  quoteCountText,
  quoteDocumentRows,
  quotePriceDetails,
  quoteRows,
  pagerTargets,
  quoteSort,
  quoteTint,
  rankText,
  requestedText,
  shelfLifeText,
  showsLowest,
  specificationText,
  supplierDocumentRows,
  totalHeader,
  totalText,
  unitCostHeader,
  unitCostText,
  type LineQuote,
  type PageLine,
  type QuoteSort,
  type QuoteSortKey,
} from './linePage';
import {
  showsPriceSwitch,
  showsRatesButton,
  type SourcingType,
} from './priceBlind';
import styles from './EvaluateLine.module.css';

export interface EvaluateLineProps {
  lineId: string;
  /** Whether the quotes show with prices (priceBlind.pricesShown). */
  showPrices: boolean;
  /** A direct-contracting tender has no Show prices; Exchange rates in its
   *  place while the rates aren't confirmed. */
  sourcingType: SourcingType;
  ratesConfirmed: boolean;
  /** When the rates were last confirmed: a change re-reads the line, whose
   *  figures follow the rates. */
  ratesConfirmedAt: string | null | undefined;
  onShowPrices: (on: boolean) => void;
}

/** A cell's two facts, the second muted beneath. */
const TwoLines = (props: {
  first: JSX.Element;
  second?: JSX.Element;
  title?: string;
}) => (
  <span class={styles.cell} title={props.title}>
    <span>{props.first}</span>
    <Show when={props.second}>
      <span class={styles.second}>{props.second}</span>
    </Show>
  </span>
);

/**
 * The line page (spec/procurement/evaluation ui-surface EV2), in the tab's
 * body in place of the list: the title row with Show prices and the pager,
 * what the line asks for, the quotes table and the details panel. It gives the
 * tender frame its "Line n" crumb while open.
 *
 * Reads are non-suspending (kdd/solid-reactivity-pitfalls › No remounts on
 * interaction): the line re-reads as the user sorts, pages through the lines
 * or the rates change, and the previous line stays on screen until the next
 * one lands. The decisions, ranks, adjustments, comments and note show as
 * read-only values here; making them editable is wp28's and wp29's.
 */
export const EvaluateLine: Component<EvaluateLineProps> = props => {
  const page = useTenderPage();
  const [, setParams] = useSearchParams<{ line?: string; tab?: string }>();
  const home = () => homeCurrency();

  // The user's sort; the order without one follows Show prices (quoteSort).
  const [userSort, setUserSort] = createSignal<QuoteSort>();
  const sort = () => quoteSort(userSort(), props.showPrices);

  // Keyed by the serialised variables, so an equal read never refetches.
  const [data] = createResource(
    () =>
      JSON.stringify({
        storeId: page.storeId,
        tenderId: page.tenderId,
        tenderLineId: props.lineId,
        sort: sort(),
        rates: props.ratesConfirmedAt ?? null,
      }),
    async serialised => {
      const { rates: _rates, ...variables } = JSON.parse(serialised);
      const result = await graphqlFetch(TenderEvaluationLine, variables);
      if (result.kind !== 'success') return undefined;
      // `null`: the server answered the id as no line of this tender, as
      // against `undefined`, a failed read (api/gated.ts › notFound).
      return result.data.tenderEvaluationLine.__typename ===
        'TenderEvaluationLineDetailNode'
        ? result.data.tenderEvaluationLine
        : null;
    }
  );
  const detail = () => gated(data) ?? undefined;
  const line = (): PageLine | undefined => detail()?.line;
  const quotes = createMemo((): LineQuote[] => quoteRows(detail()));

  // The frame's "Line n" crumb, while this page is open.
  createEffect(() => {
    const current = line();
    page.setLineCrumb(current ? lineCrumb(current.lineNumber) : undefined);
  });
  onCleanup(() => page.setLineCrumb(undefined));

  // A line with no quotes has no page (EV2): a link to one returns to the
  // list, as does the not-found notice's OK.
  const toList = () => setParams({ line: undefined }, { replace: true });
  createEffect(() => {
    const current = detail();
    if (current && !opensLinePage(current)) toList();
  });

  const status = () => page.tender()?.status ?? 'FINALISED';
  // Who may judge, rank, adjust and comment (linePage.evaluationEditable)
  // gates the controls wp28 and wp29 add; here every one is a read-only
  // value, for everyone.
  const changeQuoteShown = () =>
    canChangeQuote(status(), hasPermission('TENDER_QUOTE_MUTATE'));

  // The details panel: the line's details, or one quote's in their place.
  const [panelOpen, setPanelOpen] = createSidePanelOpen();
  const [quoteId, setQuoteId] = createSignal<string>();
  const panelQuote = () => openQuote(quotes(), quoteId());
  createEffect(
    on(
      () => props.lineId,
      () => setQuoteId(undefined),
      { defer: true }
    )
  );
  const openQuoteDetails = (quote: LineQuote) => {
    setQuoteId(quote.id);
    setPanelOpen(true);
  };

  // The tender's documents, read once a quote is opened in the panel.
  const [documents] = createResource(
    () => (quoteId() ? page.tenderId : false),
    async tenderId => {
      const result = await graphqlFetch(TenderEvaluationDocuments, {
        storeId: page.storeId,
        tenderId,
      });
      return result.kind === 'success' &&
        result.data.tender.__typename === 'TenderNode'
        ? result.data.tender
        : undefined;
    }
  );

  const goToLine = (lineId: string | null | undefined) => {
    if (lineId) setParams({ line: lineId });
  };
  // Change quote opens Source's Change quote window (sourcing ui-surface SR5).
  // TO-DO(wp23): that window isn't built yet, so Change quote opens the Source
  // tab until it is.
  const changeQuote = () => setParams({ tab: 'source', line: undefined });

  const tableConfig = createTableConfig({
    tableId: 'tender-evaluate-quotes',
    defaultConfig: {
      base: { columnPinning: { left: [QUOTE_COLUMN.supplier] } },
      compact: {},
    },
  });

  const visible = () => quoteColumnVisibility(props.showPrices, quotes());
  const pageLine = () => line();

  // Columns are an accessor: the price columns come and go with Show prices,
  // and their headers name the store's currency.
  const columns = (): Column<LineQuote, QuoteSortKey>[] => {
    const shown = visible();
    const all: (Column<LineQuote, QuoteSortKey> & { id: string })[] = [
      {
        id: QUOTE_COLUMN.supplier,
        c: { id: QUOTE_COLUMN.supplier, accessor: quote => quote.supplierName },
        sortKey: QUOTE_SORT_KEY.supplier,
        header: () => t('label.supplier'),
        ...getTextCell(),
        size: remToPx(13),
        cell: info => {
          const quote = info.row.original;
          return (
            <TwoLines
              first={quote.supplierName}
              second={
                <>
                  {quote.supplierReference ?? ''}
                  <Show when={documentCount(quote) > 0}>
                    {' '}
                    <Button
                      variant="ghost"
                      size="small"
                      data-testid="tender-evaluate-quote-documents"
                      onClick={event => {
                        event.stopPropagation();
                        openQuoteDetails(quote);
                      }}
                    >
                      {documentsButtonText(quote)}
                    </Button>
                  </Show>
                </>
              }
            />
          );
        },
      },
      {
        id: QUOTE_COLUMN.product,
        c: { id: QUOTE_COLUMN.product, accessor: productText },
        sortKey: QUOTE_SORT_KEY.product,
        header: () => t('tender.evaluation.product'),
        ...getTextCell(),
        size: remToPx(15),
        cell: info => (
          <TwoLines
            first={productText(info.row.original)}
            second={leadTimeShortText(info.row.original)}
            title={info.row.original.leadTimeComment ?? undefined}
          />
        ),
      },
      {
        id: QUOTE_COLUMN.quantity,
        c: { id: QUOTE_COLUMN.quantity, accessor: q => q.offeredQuantity },
        sortKey: QUOTE_SORT_KEY.quantity,
        header: () => t('label.quantity'),
        ...getTextCell(),
        size: remToPx(14),
        cell: info => {
          const quote = info.row.original;
          const current = pageLine();
          return (
            <Show when={current}>
              {l => (
                <TwoLines
                  first={quantityText(l(), quote)}
                  second={
                    <span class={styles.marks}>
                      <Show when={packDiffers(l(), quote)}>
                        <StatusBadge
                          tone="warning"
                          testId="quote-flag-pack-differs"
                          label={t('tender.evaluation.pack-differs')}
                        />
                      </Show>
                      <Show when={isShort(l(), quote)}>
                        <StatusBadge
                          tone="warning"
                          testId="quote-flag-short"
                          label={t('tender.evaluation.short')}
                        />
                      </Show>
                      {shelfLifeText(quote)}
                    </span>
                  }
                />
              )}
            </Show>
          );
        },
      },
      {
        id: QUOTE_COLUMN.supplierComment,
        c: {
          id: QUOTE_COLUMN.supplierComment,
          accessor: q => q.supplierComment ?? '',
        },
        sortKey: QUOTE_SORT_KEY.supplierComment,
        header: () => t('label.supplier-comment'),
        ...getTextCell({ wrapLines: 2 }),
        size: remToPx(14),
      },
      {
        id: QUOTE_COLUMN.unitCost,
        c: { id: QUOTE_COLUMN.unitCost, accessor: q => q.unitCost },
        sortKey: QUOTE_SORT_KEY.unitCost,
        header: () => unitCostHeader(home()),
        ...getTextCell({ align: 'right' }),
        cell: info => (
          <TwoLines
            first={unitCostText(info.row.original, home())}
            second={pricePerPackText(info.row.original)}
          />
        ),
      },
      {
        id: QUOTE_COLUMN.total,
        c: {
          id: QUOTE_COLUMN.total,
          accessor: q => totalText(q, home()),
        },
        sortKey: QUOTE_SORT_KEY.total,
        header: () => totalHeader(home()),
        ...getTextCell({ align: 'right' }),
      },
      {
        id: QUOTE_COLUMN.priceAdjustmentPercent,
        c: {
          id: QUOTE_COLUMN.priceAdjustmentPercent,
          accessor: adjustmentText,
        },
        sortKey: QUOTE_SORT_KEY.priceAdjustmentPercent,
        header: () => t('tender.evaluation.adjustment'),
        ...getTextCell({ align: 'right' }),
        size: remToPx(6),
      },
      {
        id: QUOTE_COLUMN.adjustedUnitCost,
        c: {
          id: QUOTE_COLUMN.adjustedUnitCost,
          accessor: q => q.adjustedUnitCost,
        },
        sortKey: QUOTE_SORT_KEY.adjustedUnitCost,
        header: () => adjustedUnitCostHeader(home()),
        ...getTextCell({ align: 'right' }),
        cell: info => (
          <span class={styles.marks}>
            {adjustedUnitCostText(info.row.original, home())}
            <Show when={showsLowest(info.row.original, props.showPrices)}>
              <span data-testid="quote-lowest">
                <Badge tone="neutral" label={t('tender.evaluation.lowest')} />
              </span>
            </Show>
          </span>
        ),
      },
      {
        id: QUOTE_COLUMN.rank,
        c: { id: QUOTE_COLUMN.rank, accessor: rankText },
        sortKey: QUOTE_SORT_KEY.rank,
        header: () => t('tender.evaluation.rank'),
        ...getTextCell({ align: 'right' }),
        size: remToPx(5),
      },
      {
        id: QUOTE_COLUMN.evaluatorComment,
        c: {
          id: QUOTE_COLUMN.evaluatorComment,
          accessor: q => q.evaluatorComment ?? '',
        },
        sortKey: QUOTE_SORT_KEY.evaluatorComment,
        header: () => t('tender.evaluation.evaluator-comment'),
        ...getTextCell({ wrapLines: 4 }),
        size: remToPx(14),
      },
      {
        id: QUOTE_COLUMN.decision,
        c: { id: QUOTE_COLUMN.decision, accessor: decisionText },
        sortKey: QUOTE_SORT_KEY.decision,
        header: () => t('tender.evaluation.decision'),
        ...getTextCell(),
        size: remToPx(8),
      },
    ];
    return all
      .filter(column => shown[column.id as keyof typeof shown])
      .map(({ id: _id, ...column }) => column);
  };

  const onSort = (key: QuoteSortKey, desc: boolean) =>
    setUserSort({ key, desc });

  return (
    <div class={styles.page} data-testid="tender-evaluate-line">
      <Show
        when={line()}
        fallback={
          <Show when={notFound(data)} fallback={<Spinner center />}>
            <NotFoundNotice
              testId="tender-evaluate-line-not-found-notice"
              title={t('tender.evaluation.line-not-found')}
              description={t('tender.evaluation.line-not-found-description')}
              onClose={toList}
            />
          </Show>
        }
      >
        {current => (
          <>
            <div class={styles.titleRow}>
              <Text variant="heading" level={2} class={styles.title}>
                {lineTitle(current())}
                <Text as="span" variant="body" class={styles.muted}>
                  {quoteCountText(current())}
                </Text>
              </Text>
              <div class={styles.titleActions}>
                <Show
                  when={showsRatesButton(
                    props.sourcingType,
                    props.ratesConfirmed
                  )}
                >
                  <Button
                    variant="secondary"
                    data-testid="exchange-rates-button"
                    onClick={() => props.onShowPrices(true)}
                  >
                    {t('tender.evaluation.exchange-rates')}
                  </Button>
                </Show>
                <Show when={showsPriceSwitch(props.sourcingType)}>
                  <ToggleSwitch
                    label={t('tender.evaluation.show-prices')}
                    checked={props.showPrices}
                    testId="tender-evaluate-show-prices"
                    onChange={props.onShowPrices}
                  />
                </Show>
                <span class={styles.pager}>
                  <IconButton
                    icon={<ChevronLeftIcon />}
                    label={t('tender.evaluation.previous-line')}
                    data-testid="tender-evaluate-previous-line"
                    disabled={!pagerTargets(detail()!).previous}
                    onClick={() => goToLine(pagerTargets(detail()!).previous)}
                  />
                  <span data-testid="tender-evaluate-pager">
                    {pagerText(detail()!)}
                  </span>
                  <IconButton
                    icon={<ChevronRightIcon />}
                    label={t('tender.evaluation.next-line')}
                    data-testid="tender-evaluate-next-line"
                    disabled={!pagerTargets(detail()!).next}
                    onClick={() => goToLine(pagerTargets(detail()!).next)}
                  />
                </span>
                <Show when={!panelOpen()}>
                  <Button
                    variant="secondary"
                    icon={<SidebarIcon />}
                    collapsible="narrow"
                    title={t('button.more')}
                    data-testid="open-detail-panel-button"
                    shortcut={ALT_M}
                    onClick={() => {
                      setQuoteId(undefined);
                      setPanelOpen(true);
                    }}
                  >
                    {t('button.more')}
                  </Button>
                </Show>
              </div>
            </div>
            <div
              class={styles.requested}
              data-testid="tender-evaluate-requested"
            >
              <LabelledValue layout="inline" label={t('label.code')}>
                {current().item.code}
              </LabelledValue>
              <LabelledValue layout="inline" label={t('label.requested')}>
                {requestedText(current())}
              </LabelledValue>
              <LabelledValue
                layout="inline"
                class={styles.specification}
                label={t('tender.evaluation.specification')}
                title={current().productSpecifications ?? undefined}
              >
                <span class={styles.specificationText}>
                  {specificationText(current())}
                </span>
              </LabelledValue>
            </div>
            <div class={styles.body}>
              <div class={styles.table}>
                <DataTable
                  columns={columns()}
                  rows={quotes()}
                  rowKey={quote => quote.id}
                  sort={{ key: sort().key, desc: !!sort().desc }}
                  onSort={onSort}
                  loading={data.loading}
                  onRowClick={openQuoteDetails}
                  selectedIds={quoteId() ? [quoteId()!] : []}
                  rowTint={quoteTint}
                  rowAccent={quoteAccent}
                  config={tableConfig.config()}
                  setConfig={tableConfig.setConfig}
                />
              </div>
              <Show when={panelOpen()}>
                <div class={styles.panel}>
                  <SidePanel
                    label={
                      panelQuote()?.supplierName ??
                      t('tender.evaluation.line-details')
                    }
                    onClose={() => setPanelOpen(false)}
                  >
                    <Show
                      when={panelQuote()}
                      fallback={<LineDetails line={current()} />}
                    >
                      {quote => (
                        <QuoteDetails
                          line={current()}
                          quote={quote()}
                          showPrices={props.showPrices}
                          documents={gated(documents)}
                          changeQuoteShown={changeQuoteShown()}
                          onBack={() => setQuoteId(undefined)}
                          onChangeQuote={changeQuote}
                        />
                      )}
                    </Show>
                  </SidePanel>
                </div>
              </Show>
            </div>
          </>
        )}
      </Show>
    </div>
  );
};

const LineDetails = (props: { line: PageLine }) => (
  <>
    <SidePanelSection
      value="evaluation-note"
      title={t('tender.evaluation.evaluation-note')}
    >
      <p class={styles.panelText} data-testid="tender-evaluate-evaluation-note">
        {detailText(props.line.evaluationNote)}
      </p>
    </SidePanelSection>
    <SidePanelSection
      value="requested"
      title={t('label.requested')}
      collapsible
    >
      <FieldRow label={t('tender.evaluation.specification')} readOnly>
        <span class={styles.panelText}>
          {detailText(props.line.productSpecifications)}
        </span>
      </FieldRow>
      <FieldRow label={t('tender.items.supply-conditions')} readOnly>
        <span class={styles.panelText}>
          {detailText(props.line.supplyConditions)}
        </span>
      </FieldRow>
      <FieldRow label={t('tender.items.internal-comment')} readOnly>
        <span class={styles.panelText}>
          {detailText(props.line.internalComment)}
        </span>
      </FieldRow>
    </SidePanelSection>
  </>
);

const QuoteDetails = (props: {
  line: PageLine;
  quote: LineQuote;
  showPrices: boolean;
  documents: Parameters<typeof quoteDocumentRows>[0];
  changeQuoteShown: boolean;
  onBack: () => void;
  onChangeQuote: () => void;
}) => (
  <>
    <div class={styles.panelLink}>
      <Button
        variant="ghost"
        size="small"
        icon={<ChevronLeftIcon />}
        data-testid="tender-evaluate-line-details-link"
        onClick={() => props.onBack()}
      >
        {t('tender.evaluation.line-details')}
      </Button>
    </div>
    <SidePanelSection
      value="quote"
      title={t('tender.evaluation.section-quote')}
    >
      <FieldRow label={t('label.supplier')} readOnly>
        {props.quote.supplierName}
      </FieldRow>
      <FieldRow label={t('label.supplier-reference')} readOnly>
        {detailText(props.quote.supplierReference)}
      </FieldRow>
      <FieldRow label={t('tender.evaluation.decision')} readOnly>
        {decisionText(props.quote)}
      </FieldRow>
      <FieldRow label={t('label.quantity')} readOnly>
        {quantityText(props.line, props.quote)}
      </FieldRow>
      <FieldRow label={t('tender.quote.shelf-life-or-expiry')} readOnly>
        {detailText(props.quote.shelfLife)}
      </FieldRow>
      <For
        each={quotePriceDetails(props.quote, props.showPrices, homeCurrency())}
      >
        {price => (
          <FieldRow label={price.label} readOnly>
            {price.value}
          </FieldRow>
        )}
      </For>
    </SidePanelSection>
    <SidePanelSection value="product" title={t('tender.evaluation.product')}>
      <FieldRow label={t('label.manufacturer')} readOnly>
        {detailText(props.quote.manufacturer)}
      </FieldRow>
      <FieldRow label={t('tender.quote.brand')} readOnly>
        {detailText(props.quote.brandName)}
      </FieldRow>
      <FieldRow label={t('tender.quote.country-of-origin')} readOnly>
        {detailText(props.quote.countryOfOrigin)}
      </FieldRow>
    </SidePanelSection>
    <SidePanelSection
      value="delivery"
      title={t('tender.evaluation.section-delivery')}
    >
      <FieldRow label={t('tender.evaluation.lead-time')} readOnly>
        {leadTimeText(props.quote)}
      </FieldRow>
      <FieldRow label={t('tender.quote.lead-time-comment')} readOnly>
        {detailText(props.quote.leadTimeComment)}
      </FieldRow>
    </SidePanelSection>
    <SidePanelSection
      value="comments"
      title={t('tender.evaluation.section-comments')}
    >
      <FieldRow label={t('label.supplier-comment')} readOnly>
        <span class={styles.panelText}>
          {detailText(props.quote.supplierComment)}
        </span>
      </FieldRow>
      <FieldRow label={t('tender.evaluation.evaluator-comment')} readOnly>
        <span class={styles.panelText}>
          {detailText(props.quote.evaluatorComment)}
        </span>
      </FieldRow>
    </SidePanelSection>
    <SidePanelSection value="documents" title={t('label.documents')}>
      <SidePanelSubheading>
        {t('tender.evaluation.for-this-line')}
      </SidePanelSubheading>
      <DocumentUploadPanel
        documents={quoteDocumentRows(props.documents, props.quote)}
        versioned
        canUpload={false}
        emptyText={t('tender.evaluation.no-documents')}
      />
      <SidePanelSubheading>
        {t('tender.evaluation.for-whole-quote')}
      </SidePanelSubheading>
      <DocumentUploadPanel
        documents={supplierDocumentRows(props.documents, props.quote)}
        versioned
        canUpload={false}
        emptyText={t('tender.evaluation.no-documents')}
      />
    </SidePanelSection>
    <Show when={props.changeQuoteShown}>
      <SidePanelSection value="actions" title={t('heading.actions')}>
        <SidePanelActions>
          <Button
            variant="secondary"
            data-testid="tender-evaluate-change-quote"
            onClick={() => props.onChangeQuote()}
          >
            {t('tender.sourcing.change-quote')}
          </Button>
        </SidePanelActions>
      </SidePanelSection>
    </Show>
  </>
);
