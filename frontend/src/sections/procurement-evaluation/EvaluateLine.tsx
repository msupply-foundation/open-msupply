import {
  createEffect,
  createMemo,
  createResource,
  createSignal,
  For,
  on,
  onCleanup,
  onMount,
  Show,
  type Component,
  type JSX,
  untrack,
} from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import { useSearchParams } from '@solidjs/router';
import { homeCurrency, t } from '@/intl';
import { graphqlFetch } from '@/api/graphql';
import { gated, notFound } from '@/api/gated';
import { createTableConfig } from '@/api/createTableConfig';
import { hasPermission } from '@/store/storeContext';
import { Button } from '@/ui/elements/buttons/Button';
import { Alert } from '@/ui/elements/feedback/Alert';
import { IconButton } from '@/ui/elements/buttons/IconButton';
import { Badge } from '@/ui/elements/feedback/Badge';
import { InfoTooltip } from '@/ui/elements/feedback/InfoTooltip';
import { NotFoundNotice } from '@/ui/elements/feedback/NotFoundNotice';
import { StatusBadge } from '@/ui/elements/feedback/StatusBadge';
import { Spinner } from '@/ui/elements/feedback/Spinner';
import { DocumentUploadPanel } from '@/ui/elements/display/DocumentUploadPanel';
import { FieldRow } from '@/ui/elements/inputs/FieldRow';
import { TextArea } from '@/ui/elements/inputs/TextArea';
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
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  EyeIcon,
  EyeOffIcon,
  SidebarIcon,
} from '@/ui/icons';
import { ALT_M } from '@/ui/utils/shortcuts';
import { remToPx } from '@/ui/utils/rem';
import { smoothScrollOptions, useIsCompact } from '@/ui/utils/createMediaQuery';
import { useTenderPage } from '../procurement/frame/TenderPageContext';
import { createLatestSaves, createSaveQueue } from '@/domain/debouncedEdit';
import { browserTimezoneOffsetHours } from '../procurement-overview/tenderOverview';
import { ChangeQuoteWindow } from '../procurement-sourcing/ChangeQuoteWindow';
import {
  EvaluateTenderQuote,
  TenderEvaluationDocuments,
  TenderEvaluationLine,
  UpdateTenderLineEvaluation,
  type TenderEvaluationPageLineFragment,
} from './evaluation.generated';
import {
  commentChange,
  decisionBadgeText,
  decisionWidthRem,
  decisionBadgeTone,
  evaluationMode,
  evaluationOpensNotice,
  movesTenderOn,
  msUntilEvaluationOpens,
  noteChange,
  offersPreferred,
  pressDecision,
  rejectionText,
  savedLine,
  selectDecision,
  type DecisionOption,
  type EvaluateQuoteInput,
  type EvaluationMode,
  type EvaluationRejection,
  type LineEvaluationInput,
} from './judging';
import {
  PreferredStar,
  QuoteComment,
  QuoteDecision,
  QuoteNote,
} from './QuoteJudging';
import { QuoteRank } from './QuoteRanking';
import {
  RANK_WIDTH_REM,
  rankChange,
  rereadsAfterRejection,
  returnToCostOrder,
} from './ranking';
import {
  linePriceDetails,
  quotedPricePerPackText,
} from './evaluateLineCurrency';
import {
  choiceInput,
  choiceOf,
  lineAsChosen,
  quoteAsChosen,
  quoteChoiceKey,
  waitsOnServer,
  type QuoteChoice,
} from './quoteChoices';
import {
  changeQuoteAction,
  decisionText,
  deliveryMethodText,
  deliveryTimeText,
  detailText,
  isOver,
  isShort,
  lineCrumb,
  lineReadKey,
  lineTitle,
  offeredQuantityText,
  openQuote,
  opensLinePage,
  packDiffers,
  packSizeText,
  packsOfText,
  productText,
  packsText,
  lineReadScope,
  lineScope,
  pagerText,
  QUOTE_COLUMN,
  QUOTE_PINNING,
  QUOTE_WIDTH_REM,
  QUOTE_SORT_KEY,
  quoteAccent,
  quoteColumnVisibility,
  quoteCountText,
  quoteDocumentRows,
  quoteRows,
  pagerTargets,
  quoteSort,
  sortOffered,
  quoteTint,
  rankText,
  requestedText,
  shelfLifeShortOf,
  shelfLifeText,
  showPricesIsNextStep,
  showsPacks,
  showsLowest,
  showsRankCheapestFirst,
  shownScope,
  specificationText,
  supplierDocumentRows,
  totalHeader,
  totalText,
  typedScope,
  underMonthsText,
  unitCostHeader,
  unitCostText,
  type ChangeQuoteAction,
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

const CHANGE_QUOTE_REASON_ID = 'tender-evaluate-change-quote-reason';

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
    <span class={styles.first}>{props.first}</span>
    <Show when={props.second}>
      <span class={styles.second}>{props.second}</span>
    </Show>
  </span>
);

/** Short or Over: the offered quantity against the line's requested total,
 *  when it differs (ui-surface EV2 › quotes). */
const QuantityFlag = (props: { line: PageLine; quote: LineQuote }) => (
  <>
    <Show when={isShort(props.line, props.quote)}>
      <StatusBadge
        tone="warning"
        testId="quote-flag-short"
        label={t('tender.evaluation.short')}
      />
    </Show>
    <Show when={isOver(props.line, props.quote)}>
      <StatusBadge
        tone="warning"
        testId="quote-flag-over"
        label={t('tender.evaluation.over')}
      />
    </Show>
  </>
);

/** A column header with its hint: the header text, then an info mark whose
 *  bubble explains the column. Pressing the mark doesn't sort. The mark is
 *  named for its column, so two hinted headers' marks read apart. */
const HintedHeader = (props: { text: string; hint: string }) => (
  <span class={styles.hintedHeader}>
    {props.text}
    <span onClick={event => event.stopPropagation()}>
      <InfoTooltip
        text={props.hint}
        label={t('label.more-information-about', { name: props.text })}
        placement="bottom"
      />
    </span>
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
 * one lands. The decisions, comments and note are saved as they are made,
 * by whoever may judge once evaluation is open (judging.ts), as are the
 * ranks and price adjustments (ranking.ts, adjustment.ts). A press shows on
 * its quote at once (quoteChoices.ts); every other rank shown is the
 * server's: a rank given by hand, a decision, an adjustment or Rank cheapest
 * first answers with the line, re-ranked, and the other quotes' ranks show as
 * waiting until it does.
 */
export const EvaluateLine: Component<EvaluateLineProps> = props => {
  const page = useTenderPage();
  const [, setParams] = useSearchParams<{ line?: string; tab?: string }>();
  const home = () => homeCurrency();

  // The user's sort; the order without one follows Show prices (quoteSort).
  const [userSort, setUserSort] = createSignal<QuoteSort>();
  const sort = () => quoteSort(userSort(), props.showPrices);

  // The line the page shows, in a store (kdd/solid-reactivity-pitfalls › No
  // remounts on interaction): a save answers with the line, which is merged
  // in by id, so a judged quote's row changes in place and an input in
  // another row keeps its focus. A fresh read (another line, a sort, new
  // rates) gives the table new rows, as its figures may all have changed.
  const [shown, setShown] = createStore<{ line: PageLine | undefined }>({
    line: undefined,
  });

  // Keyed by the serialised variables, so an equal read never refetches.
  const [data, { refetch: rereadLine }] = createResource(
    () =>
      lineReadKey({
        storeId: page.storeId,
        tenderId: page.tenderId,
        tenderLineId: props.lineId,
        sort: sort(),
        ratesConfirmedAt: props.ratesConfirmedAt,
      }),
    async serialised => {
      const { rates: _rates, ...variables } = JSON.parse(serialised);
      // The offset is the browser's: a shelf life given as an expiry date is
      // counted from the user's today.
      const result = await page.saves.refresh(
        lineReadScope(
          variables.tenderLineId,
          untrack(() => shown.line?.id)
        ),
        graphqlFetch(TenderEvaluationLine, {
          ...variables,
          timezoneOffset: browserTimezoneOffsetHours(),
        }),
        read => read.kind === 'success'
      );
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

  const [read, setRead] = createSignal(0);
  // The store writes into what it is given: a copy, never the fetched object.
  const mergeLine = (next: TenderEvaluationPageLineFragment) =>
    setShown(
      'line',
      reconcile(structuredClone(next), { key: 'id', merge: true })
    );
  createEffect(
    on(detail, current => {
      if (!current) return;
      mergeLine(current.line);
      setRead(count => count + 1);
    })
  );
  const line = (): PageLine | undefined => shown.line;
  // New rows on a fresh read, or when a save reorders the quotes; the same
  // rows when a save only changes their marks.
  const quotes = createMemo((): LineQuote[] => {
    read();
    return shown.line ? [...shown.line.quotes] : quoteRows(undefined);
  });

  // The tender page knows this page is open from the start, while its line
  // is still loading, so the log's Alt+M steps aside for this page's own.
  page.setLinePageOpen(true);
  onCleanup(() => page.setLinePageOpen(false));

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
  const deadline = () => page.tender()?.responseDeadlineDatetime ?? null;
  const changeQuote = () =>
    changeQuoteAction({
      status: status(),
      canMutateQuotes: hasPermission('TENDER_QUOTE_MUTATE'),
      showPrices: props.showPrices,
      sourcingType: props.sourcingType,
      ratesConfirmed: props.ratesConfirmed,
    });

  // Who may judge and comment, and when (rules § editing by status,
  // § abilities). Before the response deadline the page says when
  // evaluation opens, and opens it when the deadline passes.
  const [now, setNow] = createSignal(new Date());
  createEffect(() => {
    const wait = msUntilEvaluationOpens(status(), deadline(), now());
    if (wait === undefined) return;
    const timer = setTimeout(() => setNow(new Date()), wait + 1000);
    onCleanup(() => clearTimeout(timer));
  });
  const mode = (): EvaluationMode =>
    evaluationMode(status(), hasPermission('TENDER_MUTATE'), deadline(), now());
  const notice = () => evaluationOpensNotice(status(), deadline(), now());
  const narrow = useIsCompact();

  // Saving a judgement (each change is saved as it is made). A line's saves
  // go one after another, whichever quote they are for: each answers with the
  // whole line, every rank as it then stands, so an answer merged out of turn
  // would put back ranks the server no longer has (a rank on one quote moves
  // another's). A press, a comment, a rank, an adjustment, the note or Rank
  // cheapest first, while an earlier save of the line is in flight, waits for
  // it, then works out its change from the line as that save left it. A
  // decision, the star or a rank shows on its quote at once, worked out from
  // the quote as it shows, so a double press is two presses, one undoing the
  // other, as it reads; of a quote's presses still waiting, only the latest
  // is sent (`choices` below, #2926).
  const [saveError, setSaveError] = createSignal<string>();
  const queueSave = createSaveQueue();
  // The line on screen, which every save changes and whose saves the header
  // counts under its scope (`lineScope`). While the pager's next line loads,
  // the last one is still on screen. The line's read goes by the line it
  // reads instead (`lineReadScope`).
  const lineKey = createMemo(() => shown.line?.id ?? props.lineId);
  // Leaving the line on screen drops what its comments and note held.
  createEffect(() => {
    const lineId = lineKey();
    onCleanup(() => page.saves.discard(lineScope(lineId)));
  });
  const saved = async (
    response:
      | ({ __typename: 'TenderEvaluationLineNode' } & PageLine)
      | { __typename: string; error: EvaluationRejection }
  ): Promise<boolean> => {
    if (
      response.__typename === 'TenderEvaluationLineNode' &&
      'id' in response
    ) {
      const { __typename: _typename, ...answer } = response;
      const next = savedLine(shown.line, answer);
      if (next) mergeLine(next);
      // The answer is the whole line, every decision and rank redrawn.
      page.saves.refreshed(shownScope(lineKey()));
      return true;
    }
    if (!('error' in response)) return false;
    setSaveError(rejectionText(response.error));
    // A rank rejected because the line changed elsewhere: read it again, so
    // the choices match what the rejection says. The next save waits for it.
    if (rereadsAfterRejection(response.error)) await rereadLine();
    return false;
  };
  // Each send resolves to whether its change was kept (nothing to send
  // counts as kept), for the header's save status.
  const sendEvaluation = async (
    id: string,
    change: (quote: LineQuote) => EvaluateQuoteInput | undefined
  ): Promise<boolean> => {
    const quote = shown.line?.quotes.find(candidate => candidate.id === id);
    const input = quote && change(quote);
    if (!input) return true;
    setSaveError(undefined);
    const statusBefore = status();
    const result = await graphqlFetch(EvaluateTenderQuote, {
      storeId: page.storeId,
      input,
      timezoneOffset: browserTimezoneOffsetHours(),
    });
    if (result.kind !== 'success') {
      setSaveError(t('error.problem-saving'));
      return false;
    }
    const kept = await saved(result.data.evaluateTenderQuote);
    // The first outcome at Responses Received moves the tender to Evaluation:
    // the frame re-reads it, so its status and steps follow (core 02.8).
    if (kept && movesTenderOn(statusBefore, input)) page.refetch();
    return kept;
  };
  /**
   * A comment: resolves once the save is answered (or there was nothing to
   * save). Counted as saving for the header from the moment it is queued,
   * under the quote.
   */
  const evaluateComment = async (
    quote: LineQuote,
    change: (quote: LineQuote) => EvaluateQuoteInput | undefined
  ): Promise<void> => {
    const id = quote.id;
    // Runs later, from the queue: an untracked one-off, never an effect.
    await page.saves.track(
      `${typedScope(lineKey())}:quote:${id}:comment`,
      queueSave(lineKey(), () => untrack(() => sendEvaluation(id, change)))
    );
  };
  const tenderId = () => page.tenderId;
  // A decision, the star or a rank shows on its quote at once, and the
  // quote's latest choice is the one saved (quoteChoices.ts, #2926). Each
  // waits in the line's queue, then asks for what the quote isn't yet.
  const choices = createLatestSaves<QuoteChoice>({
    keyOf: quoteChoiceKey,
    queue: queueSave,
    laneOf: choice => choice.lineId,
    send: choice =>
      untrack(() =>
        sendEvaluation(choice.quoteId, current => {
          // The line as the queue reaches this save: its count of acceptable
          // quotes bounds a rank.
          const now = untrack(line);
          return now && choiceInput(tenderId(), now, current, choice);
        })
      ),
  });
  /** A quote as it shows: with its choices still saving over it. */
  const asChosen = (quote: LineQuote): LineQuote =>
    quoteAsChosen(quote, choices.choices());
  /** Whether a quote's rank or star waits on the server's answer. */
  const waits = (quote: LineQuote, field: 'rank' | 'preferred') =>
    waitsOnServer(choices.choices(), lineKey(), quote.id, field);
  /**
   * Shows a press's choice at once and queues its save; resolves once the
   * quote's latest choice is answered. Counted as saving for the header from
   * the moment it is made, under the quote and what it changes.
   */
  const choose = async (
    input: EvaluateQuoteInput | undefined
  ): Promise<void> => {
    const choice = choiceOf(lineKey(), input);
    if (!choice) return;
    await page.saves.track(
      `${shownScope(choice.lineId)}:quote:${choice.quoteId}:${choice.field}`,
      choices.save(choice)
    );
  };
  // Worked out from the quote as it shows, so a second press undoes the
  // first as it reads, even before the first is answered.
  const pressQuote = (quote: LineQuote, option: DecisionOption) =>
    choose(pressDecision(tenderId(), asChosen(quote), option));
  const selectQuote = (quote: LineQuote, value: DecisionOption | '') =>
    choose(selectDecision(tenderId(), asChosen(quote), value));
  const saveComment = (quote: LineQuote, text: string) =>
    void evaluateComment(quote, current =>
      commentChange(tenderId(), current, text)
    );
  // A rank given by hand: the server swaps it with the quote that held the
  // place, and the line answers with every rank as it now stands. The
  // other quotes' ranks wait on that answer.
  const rankQuote = (quote: LineQuote, value: string) => {
    const now = line();
    if (!now) return;
    const shownLine = lineAsChosen(now, choices.choices());
    void choose(rankChange(tenderId(), shownLine, asChosen(quote), value));
  };
  const sendLineEvaluation = async (
    change: (line: PageLine) => LineEvaluationInput | undefined
  ): Promise<boolean> => {
    const current = shown.line;
    const input = current && change(current);
    if (!input) return true;
    setSaveError(undefined);
    const result = await graphqlFetch(UpdateTenderLineEvaluation, {
      storeId: page.storeId,
      input,
      timezoneOffset: browserTimezoneOffsetHours(),
    });
    if (result.kind !== 'success') {
      setSaveError(t('error.problem-saving'));
      return false;
    }
    return saved(result.data.updateTenderLineEvaluation);
  };
  /** Queued with the line's other saves; works out its change in its turn. */
  const evaluateLine = async (
    what: 'note' | 'rank',
    change: (line: PageLine) => LineEvaluationInput | undefined
  ): Promise<void> => {
    await page.saves.track(
      `${what === 'note' ? typedScope(lineKey()) : shownScope(lineKey())}:line:${what}`,
      queueSave(lineKey(), () => untrack(() => sendLineEvaluation(change)))
    );
  };
  const saveNote = (text: string) =>
    evaluateLine('note', current => noteChange(tenderId(), current, text));
  const rankCheapestFirst = () =>
    evaluateLine('rank', current => returnToCostOrder(tenderId(), current));

  // The decision badge under the supplier's name shows while the Decision
  // column is scrolled out of sight (ui-surface EV2 › decision). Each
  // decision cell is watched; the column is in sight while any of them is
  // at least half shown.
  const [decisionInView, setDecisionInView] = createSignal(true);
  const decisionCells = new Map<Element, boolean>();
  const observer =
    typeof IntersectionObserver === 'undefined'
      ? undefined
      : new IntersectionObserver(
          entries => {
            for (const entry of entries)
              decisionCells.set(entry.target, entry.intersectionRatio >= 0.5);
            setDecisionInView(
              decisionCells.size === 0 ||
                [...decisionCells.values()].some(Boolean)
            );
          },
          { threshold: [0, 0.5, 1] }
        );
  onCleanup(() => observer?.disconnect());
  const watchDecision = (el: Element) => {
    onMount(() => observer?.observe(el));
    onCleanup(() => {
      observer?.unobserve(el);
      decisionCells.delete(el);
    });
  };
  // With the Decision column hidden from the table, no cell is watched.
  const decisionShown = () => {
    const hidden =
      tableConfig.config().columnVisibility?.[QUOTE_COLUMN.decision];
    return hidden !== false;
  };

  // The details panel: the line's details, or one quote's in their place.
  // While the tender's log has the panel, its Alt+M / Alt+Shift+M step aside
  // for the log's, so the keys never act on this panel hidden behind it.
  const [panelOpen, setPanelOpen] = createSidePanelOpen({
    disabled: page.logOpen,
  });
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
    // A quote's details take the panel back from the log.
    page.closeLog();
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
  // Change quote opens Source's Change quote window (sourcing ui-surface SR5)
  // for the quote in the panel; a save re-reads the line.
  const [changingQuoteId, setChangingQuoteId] = createSignal<string>();
  const openChangeQuote = () => setChangingQuoteId(panelQuote()?.id);

  // The supplier pinned at the start, and the decision, note and rank at the
  // end (linePage.QUOTE_PINNING). Its own id, so a layout saved before the
  // evaluators' columns were pinned doesn't hold them unpinned.
  const tableConfig = createTableConfig({
    tableId: 'tender-evaluate-line-quotes',
    defaultConfig: {
      base: { columnPinning: QUOTE_PINNING },
      compact: {},
    },
  });

  // Which columns show, compared by value: a re-read of the tender (after
  // the first outcome moves it on) or a save that leaves the visibility as it
  // was must not hand the table new columns, which would redraw every row and
  // take the focus from the control just pressed.
  const visible = createMemo(
    () => quoteColumnVisibility(props.showPrices),
    undefined,
    {
      equals: (a, b) =>
        (Object.keys(a) as (keyof typeof a)[]).every(key => a[key] === b[key]),
    }
  );
  const pageLine = () => line();
  const canPrefer = () => offersPreferred(props.sourcingType);

  // Showing prices scrolls the table to Unit cost, as the price columns sit
  // past the quote's details (ui-surface EV2 › quotes). The table gives its
  // unpinned cells the pinned Supplier column's width as scroll margin, so
  // Unit cost lands just after it. Two frames: the price columns are drawn
  // first.
  let tableBox: HTMLDivElement | undefined;
  createEffect(
    on(
      () => props.showPrices,
      shown => {
        if (!shown) return;
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            tableBox
              ?.querySelector<HTMLElement>(
                `thead [data-column-id="${QUOTE_COLUMN.unitCost}"]`
              )
              ?.scrollIntoView(
                smoothScrollOptions({ inline: 'start', block: 'nearest' })
              )
          )
        );
      },
      { defer: true }
    )
  );

  // The columns follow which are shown: the price columns come and go with
  // Show prices. Headers and cells read the rest as they render.
  const columns = createMemo((): Column<LineQuote, QuoteSortKey>[] => {
    const shown = visible();
    const all: (Column<LineQuote, QuoteSortKey> & { id: string })[] = [
      {
        id: QUOTE_COLUMN.supplier,
        c: { id: QUOTE_COLUMN.supplier, accessor: quote => quote.supplierName },
        sortKey: QUOTE_SORT_KEY.supplier,
        header: () => t('label.supplier'),
        ...getTextCell(),
        size: remToPx(QUOTE_WIDTH_REM.supplier),
        maxSize: remToPx(QUOTE_WIDTH_REM.supplier),
        cell: info => {
          const quote = info.row.original;
          return (
            <span class={styles.nameWithBadge} title={quote.supplierName}>
              <span class={styles.supplierName}>{quote.supplierName}</span>
              <Show
                when={decisionBadgeText(
                  asChosen(quote),
                  decisionShown() && decisionInView()
                )}
              >
                {text => (
                  <span data-testid="quote-decision-badge">
                    <Badge
                      tone={decisionBadgeTone(asChosen(quote))}
                      label={text()}
                    />
                  </span>
                )}
              </Show>
            </span>
          );
        },
      },
      {
        id: QUOTE_COLUMN.manufacturer,
        c: { id: QUOTE_COLUMN.manufacturer, accessor: productText },
        sortKey: QUOTE_SORT_KEY.manufacturer,
        header: () => t('label.manufacturer'),
        ...getTextCell(),
        size: remToPx(QUOTE_WIDTH_REM.manufacturer),
      },
      {
        id: QUOTE_COLUMN.packSize,
        c: { id: QUOTE_COLUMN.packSize, accessor: q => q.offeredPackSize },
        sortKey: QUOTE_SORT_KEY.packSize,
        header: () => t('label.pack-size'),
        ...getTextCell(),
        size: remToPx(QUOTE_WIDTH_REM.packSize),
        cell: info => (
          <Show when={pageLine()}>
            {l => (
              <TwoLines
                first={packSizeText(l(), info.row.original)}
                second={
                  <Show when={packDiffers(l(), info.row.original)}>
                    <StatusBadge
                      tone="warning"
                      testId="quote-flag-pack-differs"
                      label={t('tender.evaluation.pack-differs')}
                    />
                  </Show>
                }
              />
            )}
          </Show>
        ),
      },
      {
        id: QUOTE_COLUMN.quantity,
        c: { id: QUOTE_COLUMN.quantity, accessor: q => q.offeredQuantity },
        sortKey: QUOTE_SORT_KEY.quantity,
        header: () => t('tender.evaluation.offered-quantity'),
        ...getTextCell(),
        size: remToPx(QUOTE_WIDTH_REM.quantity),
        cell: info => {
          const quote = info.row.original;
          return (
            <Show when={pageLine()}>
              {l => (
                <TwoLines
                  first={offeredQuantityText(l(), quote)}
                  second={
                    <Show
                      when={
                        isShort(l(), quote) ||
                        isOver(l(), quote) ||
                        showsPacks(quote)
                      }
                    >
                      <span class={styles.marks}>
                        <QuantityFlag line={l()} quote={quote} />
                        <Show when={showsPacks(quote)}>{packsText(quote)}</Show>
                      </span>
                    </Show>
                  }
                />
              )}
            </Show>
          );
        },
      },
      {
        id: QUOTE_COLUMN.shelfLife,
        c: { id: QUOTE_COLUMN.shelfLife, accessor: q => q.shelfLife },
        sortKey: QUOTE_SORT_KEY.shelfLife,
        header: () => t('tender.evaluation.product-expiry'),
        ...getTextCell(),
        size: remToPx(QUOTE_WIDTH_REM.shelfLife),
        cell: info => (
          <Show when={pageLine()}>
            {l => (
              <TwoLines
                first={shelfLifeText(info.row.original)}
                title={info.row.original.shelfLife}
                second={
                  <Show when={shelfLifeShortOf(l(), info.row.original)}>
                    {months => (
                      <StatusBadge
                        tone="warning"
                        testId="quote-flag-under-shelf-life"
                        label={underMonthsText(months())}
                      />
                    )}
                  </Show>
                }
              />
            )}
          </Show>
        ),
      },
      {
        id: QUOTE_COLUMN.deliveryTime,
        c: { id: QUOTE_COLUMN.deliveryTime, accessor: deliveryTimeText },
        header: () => t('tender.evaluation.delivery-time'),
        ...getTextCell(),
        size: remToPx(QUOTE_WIDTH_REM.deliveryTime),
      },
      {
        id: QUOTE_COLUMN.deliveryMethod,
        c: { id: QUOTE_COLUMN.deliveryMethod, accessor: deliveryMethodText },
        sortKey: QUOTE_SORT_KEY.deliveryMethod,
        header: () => t('label.delivery-method'),
        ...getTextCell(),
        size: remToPx(QUOTE_WIDTH_REM.deliveryMethod),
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
        size: remToPx(QUOTE_WIDTH_REM.supplierComment),
      },
      {
        id: QUOTE_COLUMN.unitCost,
        c: { id: QUOTE_COLUMN.unitCost, accessor: q => q.unitCost },
        sortKey: QUOTE_SORT_KEY.unitCost,
        header: () => unitCostHeader(home()),
        ...getTextCell({ align: 'right' }),
        cell: info => (
          <TwoLines
            first={
              <span class={styles.marks}>
                <Show when={showsLowest(info.row.original, props.showPrices)}>
                  <span data-testid="quote-lowest">
                    <Badge
                      tone="neutral"
                      label={t('tender.evaluation.lowest')}
                    />
                  </span>
                </Show>
                {unitCostText(info.row.original, home())}
              </span>
            }
            second={quotedPricePerPackText(info.row.original, home())}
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
        id: QUOTE_COLUMN.supplierReference,
        c: {
          id: QUOTE_COLUMN.supplierReference,
          accessor: q => q.supplierReference ?? '',
        },
        sortKey: QUOTE_SORT_KEY.supplierReference,
        header: () => t('tender.evaluation.supplier-identifier'),
        ...getTextCell(),
        size: remToPx(QUOTE_WIDTH_REM.supplierReference),
      },
      {
        id: QUOTE_COLUMN.decision,
        c: { id: QUOTE_COLUMN.decision, accessor: decisionText },
        sortKey: QUOTE_SORT_KEY.decision,
        header: () => t('tender.evaluation.acceptable-question'),
        ...getTextCell(),
        size: remToPx(decisionWidthRem(narrow())),
        maxSize: remToPx(decisionWidthRem(narrow())),
        cell: info => (
          <QuoteDecision
            quote={asChosen(info.row.original)}
            mode={mode()}
            sourcingType={props.sourcingType}
            narrow={narrow()}
            reason={notice()}
            ref={watchDecision}
            onPress={option => pressQuote(info.row.original, option)}
            onSelect={value => void selectQuote(info.row.original, value)}
          />
        ),
      },
      {
        id: QUOTE_COLUMN.evaluatorComment,
        c: {
          id: QUOTE_COLUMN.evaluatorComment,
          accessor: q => q.evaluatorComment ?? '',
        },
        sortKey: QUOTE_SORT_KEY.evaluatorComment,
        header: () => (
          <span title={t('tender.evaluation.evaluator-comment')}>
            {t('tender.evaluation.note')}
          </span>
        ),
        ...getTextCell(),
        size: remToPx(QUOTE_WIDTH_REM.evaluatorComment),
        maxSize: remToPx(QUOTE_WIDTH_REM.evaluatorComment),
        cell: info => (
          <QuoteNote
            quote={info.row.original}
            editable={mode() === 'edit'}
            onSave={text => saveComment(info.row.original, text)}
          />
        ),
      },
      {
        id: QUOTE_COLUMN.rank,
        c: { id: QUOTE_COLUMN.rank, accessor: rankText },
        // Price blind, the rank's sort isn't offered: it would give the order
        // of costs away, so the header takes no click.
        sortKey: sortOffered(QUOTE_SORT_KEY.rank, props.showPrices)
          ? QUOTE_SORT_KEY.rank
          : undefined,
        header: () => (
          <HintedHeader
            text={t('tender.evaluation.pref-rank')}
            hint={t('tender.evaluation.rank-hint')}
          />
        ),
        ...getTextCell(),
        size: remToPx(RANK_WIDTH_REM),
        // Read from the row, so a rank or mark a save moves shows in place.
        cell: info => (
          <Show when={pageLine()}>
            {l => (
              <QuoteRank
                line={lineAsChosen(l(), choices.choices())}
                quote={asChosen(info.row.original)}
                showPrices={props.showPrices}
                mode={mode()}
                offersPreferred={canPrefer()}
                rankWaits={waits(info.row.original, 'rank')}
                starWaits={waits(info.row.original, 'preferred')}
                onRank={value => rankQuote(info.row.original, value)}
                onPrefer={() => pressQuote(info.row.original, 'PREFERRED')}
              />
            )}
          </Show>
        ),
      },
    ];
    return all
      .filter(column => shown[column.id as keyof typeof shown])
      .map(({ id: _id, ...column }) => column);
  });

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
            <Show when={notice()}>
              {text => (
                <Alert severity="info" testId="tender-evaluate-notice">
                  {text()}
                </Alert>
              )}
            </Show>
            <Show when={saveError()}>
              {text => (
                <Alert severity="error" testId="tender-evaluate-save-error">
                  {text()}
                </Alert>
              )}
            </Show>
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
                <Show when={!panelOpen() && !page.logOpen()}>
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
              <div class={styles.table} ref={tableBox}>
                <DataTable
                  filters={
                    <>
                      {/* Show prices first: what is left once every quote
                          is judged needs prices, so the button is the
                          primary one then (ui-surface EV2 › quotes). */}
                      <Show when={showsPriceSwitch(props.sourcingType)}>
                        <Button
                          variant={
                            !props.showPrices && showPricesIsNextStep(quotes())
                              ? 'primary'
                              : 'secondary'
                          }
                          size="small"
                          icon={props.showPrices ? <EyeOffIcon /> : <EyeIcon />}
                          data-testid="tender-evaluate-show-prices"
                          onClick={() => props.onShowPrices(!props.showPrices)}
                        >
                          {props.showPrices
                            ? t('tender.evaluation.hide-prices')
                            : t('tender.evaluation.show-prices')}
                        </Button>
                      </Show>
                      <Show
                        when={showsRankCheapestFirst(
                          current(),
                          props.showPrices,
                          mode() === 'edit'
                        )}
                      >
                        <Button
                          variant="secondary"
                          size="small"
                          data-testid="tender-evaluate-rank-cheapest-first"
                          onClick={() => void rankCheapestFirst()}
                        >
                          {t('tender.evaluation.rank-cheapest-first')}
                        </Button>
                      </Show>
                    </>
                  }
                  columns={columns()}
                  rows={quotes()}
                  rowKey={quote => quote.id}
                  sort={{ key: sort().key, desc: !!sort().desc }}
                  onSort={onSort}
                  loading={data.loading}
                  onRowClick={openQuoteDetails}
                  selectedIds={quoteId() ? [quoteId()!] : []}
                  rowTint={quote => quoteTint(asChosen(quote))}
                  rowAccent={quote => quoteAccent(asChosen(quote))}
                  rowState={quote =>
                    asChosen(quote).evaluationOutcome === 'DISQUALIFIED'
                      ? 'disabled'
                      : undefined
                  }
                  config={tableConfig.config()}
                  setConfig={tableConfig.setConfig}
                />
              </div>
              {/* The log, while open, takes the panel over (spec
                  ui-surface S3); closing it brings this one back. */}
              <Show when={panelOpen() && !page.logOpen()}>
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
                      fallback={
                        <LineDetails
                          line={current()}
                          editable={mode() === 'edit'}
                          onSaveNote={text => void saveNote(text)}
                        />
                      }
                    >
                      {quote => (
                        <QuoteDetails
                          line={current()}
                          quote={asChosen(quote())}
                          showPrices={props.showPrices}
                          documents={gated(documents)}
                          changeQuote={changeQuote()}
                          mode={mode()}
                          sourcingType={props.sourcingType}
                          narrow={narrow()}
                          reason={notice()}
                          onPress={option => pressQuote(quote(), option)}
                          onSelect={value => void selectQuote(quote(), value)}
                          onSaveComment={text => saveComment(quote(), text)}
                          onShowPrices={() => props.onShowPrices(true)}
                          onBack={() => setQuoteId(undefined)}
                          onChangeQuote={openChangeQuote}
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
      <Show when={changingQuoteId()}>
        {quoteId => (
          <ChangeQuoteWindow
            storeId={page.storeId}
            tenderId={page.tenderId}
            quoteId={quoteId()}
            tenderLineId={props.lineId}
            onClose={() => setChangingQuoteId(undefined)}
            onSaved={() => void rereadLine()}
          />
        )}
      </Show>
    </div>
  );
};

const LineDetails = (props: {
  line: PageLine;
  editable: boolean;
  onSaveNote: (text: string) => void;
}) => (
  <>
    <SidePanelSection
      value="evaluation-note"
      title={t('tender.evaluation.evaluation-note')}
    >
      <Show
        when={props.editable}
        fallback={
          <p
            class={styles.panelText}
            data-testid="tender-evaluate-evaluation-note"
          >
            {detailText(props.line.evaluationNote)}
          </p>
        }
      >
        <TextArea
          label={t('tender.evaluation.evaluation-note')}
          hideLabel
          data-testid="tender-evaluate-evaluation-note"
          placeholder={t('tender.evaluation.evaluation-note-placeholder')}
          value={props.line.evaluationNote ?? ''}
          onBlur={event => props.onSaveNote(event.currentTarget.value)}
        />
      </Show>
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
  changeQuote: ChangeQuoteAction;
  mode: EvaluationMode;
  sourcingType: SourcingType;
  narrow: boolean;
  reason: string | undefined;
  onPress: (option: DecisionOption) => Promise<void> | void;
  onSelect: (value: DecisionOption | '') => void;
  onSaveComment: (text: string) => void;
  onShowPrices: () => void;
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
    {/* The row's decision buttons, then the Preferred star with its name,
        shown with prices or on the preferred quote (ui-surface EV2 › quote
        details). */}
    <SidePanelSection value="decision" title={t('tender.evaluation.decision')}>
      <FieldRow
        label={t('tender.evaluation.acceptable-question')}
        readOnly={props.mode === 'read'}
      >
        <span
          class={styles.panelDecision}
          data-testid="tender-evaluate-quote-decision"
        >
          <QuoteDecision
            quote={props.quote}
            mode={props.mode}
            sourcingType={props.sourcingType}
            narrow={props.narrow}
            reason={props.reason}
            onPress={props.onPress}
            onSelect={props.onSelect}
          />
          <Show
            when={
              offersPreferred(props.sourcingType) &&
              props.mode !== 'read' &&
              (props.showPrices || props.quote.isPreferred)
            }
          >
            <PreferredStar
              quote={props.quote}
              editable={props.mode === 'edit' && props.showPrices}
              labelled
              onPress={() => props.onPress('PREFERRED')}
            />
          </Show>
        </span>
      </FieldRow>
    </SidePanelSection>
    <SidePanelSection value="offer" title={t('tender.sourcing.section-offer')}>
      <FieldRow label={t('tender.evaluation.offered-quantity')} readOnly>
        <span class={styles.marks}>
          <QuantityFlag line={props.line} quote={props.quote} />
          {offeredQuantityText(props.line, props.quote)}
        </span>
      </FieldRow>
      <FieldRow label={t('tender.evaluation.packs')} readOnly>
        <span class={styles.marks}>
          <Show when={packDiffers(props.line, props.quote)}>
            <StatusBadge
              tone="warning"
              label={t('tender.evaluation.pack-differs')}
            />
          </Show>
          {packsOfText(props.line, props.quote)}
        </span>
      </FieldRow>
      <FieldRow label={t('tender.evaluation.product-expiry')} readOnly>
        <span class={styles.marks}>
          <Show when={shelfLifeShortOf(props.line, props.quote)}>
            {months => (
              <StatusBadge tone="warning" label={underMonthsText(months())} />
            )}
          </Show>
          {shelfLifeText(props.quote)}
        </span>
      </FieldRow>
      <FieldRow label={t('tender.evaluation.delivery-time')} readOnly>
        {deliveryTimeText(props.quote)}
      </FieldRow>
      <FieldRow label={t('label.delivery-method')} readOnly>
        {deliveryMethodText(props.quote)}
      </FieldRow>
    </SidePanelSection>
    <SidePanelSection value="product" title={t('tender.evaluation.product')}>
      <FieldRow label={t('label.manufacturer')} readOnly>
        {detailText(props.quote.manufacturerName)}
      </FieldRow>
      <FieldRow label={t('tender.evaluation.supplier-identifier')} readOnly>
        {detailText(props.quote.supplierReference)}
      </FieldRow>
    </SidePanelSection>
    <SidePanelSection value="price" title={t('label.price')}>
      <Show
        when={props.showPrices}
        fallback={
          <p class={styles.panelText}>
            {t('tender.evaluation.prices-hidden')}{' '}
            <Show when={showsPriceSwitch(props.sourcingType)}>
              <Button
                variant="secondary"
                size="small"
                icon={<EyeIcon />}
                data-testid="tender-evaluate-quote-show-prices"
                onClick={() => props.onShowPrices()}
              >
                {t('tender.evaluation.show-prices')}
              </Button>
            </Show>
          </p>
        }
      >
        <For
          each={linePriceDetails(props.quote, props.showPrices, homeCurrency())}
        >
          {price => (
            <FieldRow label={price.label} readOnly>
              {price.value}
            </FieldRow>
          )}
        </For>
      </Show>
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
      <FieldRow
        label={t('tender.evaluation.evaluator-comment')}
        readOnly={props.mode !== 'edit'}
      >
        <QuoteComment
          quote={props.quote}
          editable={props.mode === 'edit'}
          onSave={text => props.onSaveComment(text)}
        />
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
    <Show when={props.changeQuote.shown}>
      <SidePanelSection value="actions" title={t('heading.actions')}>
        <SidePanelActions>
          <Button
            variant="secondary"
            data-testid="tender-evaluate-change-quote"
            disabled={!!props.changeQuote.disabledReason}
            aria-describedby={
              props.changeQuote.disabledReason
                ? CHANGE_QUOTE_REASON_ID
                : undefined
            }
            onClick={() => props.onChangeQuote()}
          >
            {t('tender.sourcing.change-quote')}
          </Button>
          {/* A disabled button can't show a tooltip or take focus, so its
              reason sits beside it as text. */}
          <Show when={props.changeQuote.disabledReason}>
            <Text
              as="span"
              variant="bodySmall"
              id={CHANGE_QUOTE_REASON_ID}
              data-testid="tender-evaluate-change-quote-reason"
            >
              {props.changeQuote.disabledReason}
            </Text>
          </Show>
        </SidePanelActions>
      </SidePanelSection>
    </Show>
  </>
);
