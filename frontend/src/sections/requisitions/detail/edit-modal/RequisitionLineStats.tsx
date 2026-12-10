import { For, Show, type Component, type JSX } from 'solid-js';
import { measureWord, t } from '@/intl';
import { formatNumber } from '@/intl/formatNumber';
import { displayVolume, roundedText } from '@/intl/numberDisplay';
import { Tabs, TabList, TabPanel } from '@/ui/elements/tabs/Tabs';
import { InfoIcon } from '@/ui/icons';
import { ForecastBlock, type ForecastLineFragment } from '@/domain/forecast';
import {
  myStoreFigures,
  targetFigures,
  unitsToMode,
  type EntryMode,
  type LineStats,
  type StatsTabState,
} from './requisitionLineEdit';
import styles from './RequisitionLineStats.module.css';
import { Num } from '@/ui/elements/typography/Num';

// The line editor's two read-only stats tabs (spec S4 § stats tabs): My store
// — the proportional stacked our-stock / requested bars — and Customer — the
// target-quantity breakdown, the customer's forecast beneath it on a
// transfer-linked line (OMS-REG-DIST-05.37), and the volume block beneath both
// (OMS-REG-DIST-05.34).
// Every quantity displays re-expressed in the active representation at the
// figure rows' rounding (the table's display rounding; AMC rounds UP), and
// swapping the representation recalculates the bars. Both summaries come from
// a server read keyed on the SAVED line — a not-yet-saved item has none (D75).
// Until the stats are in, each tab says why (unsaved, loading, failed) rather
// than drawing empty charts that read as no stock (OMS-REG-DIST-06.51).

// The two sections' relative widths (the reference's calculatePercentage):
// each section's bar is sized against the OTHER section's total, so the two
// read against each other.
const percent = (part: number, total: number): number =>
  total === 0 ? 0 : part >= total ? 100 : Math.round((100 * part) / total);

// The month-axis text shows only when the axis is wide enough for it.
const MIN_AXIS_WIDTH_FOR_TEXT = 5;
// A value bar shows its number only when wider than 5% of the target, and its
// label only when wider than 10%, so a narrow bar never stacks its label a
// letter per line; the bar's tooltip carries both.
const MIN_BAR_WIDTH_FOR_VALUE = 5;
const MIN_BAR_WIDTH_FOR_LABEL = 10;

type Segment = {
  label: string;
  value: number;
  fillClass: string;
  /** The legend row can be withheld while the bar segment still draws
   *  (other-requested on a Finalised requisition). */
  legend: boolean;
};

export const RequisitionLineStats: Component<{
  stats: LineStats | undefined;
  entryMode: EntryMode;
  packSize: number;
  unitName: string | null;
  itemName: string;
  /** Withholds the other-stores legend row (spec S4 § stats tabs). */
  finalised: boolean;
  /** Whether there are stats to draw (statsTabState); only 'ready' has. */
  state: StatsTabState;
  /**
   * The customer's forecast, shown read-only beneath the breakdown — on a
   * transfer-linked line only (OMS-REG-DIST-05.37); null otherwise.
   */
  forecast: ForecastLineFragment | null;
  /**
   * The volume block's live figures (OMS-REG-DIST-05.34); null on a
   * snapshot-less line.
   */
  volume: {
    locationTypeName: string;
    availableVolume: number;
    itemVolume: number;
  } | null;
}> = props => {
  // The heading's measure word is a category (always plural); a legend value's
  // inflects for the figure it suffixes.
  const measure = () => measureWord(props.entryMode, props.unitName);
  const legendValue = (value: number) =>
    `${roundedText(value)} ${measureWord(props.entryMode, props.unitName, value)}`;

  // One stats section: heading, the proportional stacked bar (sized against
  // the sibling section via `width`), and its legend — or the italic info
  // note when every value is zero.
  const BarSection = (p: {
    heading: string;
    width: number;
    segments: Segment[];
    emptyMessage: string;
  }): JSX.Element => {
    const total = () => p.segments.reduce((sum, s) => sum + s.value, 0);
    return (
      <Show
        when={total() > 0}
        fallback={
          <p class={styles.emptyNote} role="status">
            {/* The shared info glyph (one icon set — registry § icons, D4);
                decorative (aria-hidden by default) beside the message text. */}
            <InfoIcon /> {p.emptyMessage}
          </p>
        }
      >
        <section class={styles.section}>
          <h3 class={styles.sectionHeading}>{p.heading}</h3>
          <div class={styles.barTrack} style={{ width: `${p.width}%` }}>
            <For each={p.segments}>
              {segment => (
                <Show when={segment.value !== 0}>
                  <div
                    class={`${styles.segment} ${segment.fillClass}`}
                    style={{
                      'flex-basis': `${Math.min(Math.round((100 * segment.value) / total()), 100)}%`,
                    }}
                    title={`${segment.label}: ${legendValue(segment.value)}`}
                  />
                </Show>
              )}
            </For>
          </div>
          <ul class={styles.legend}>
            <For each={p.segments.filter(s => s.legend)}>
              {segment => (
                <li class={styles.legendRow}>
                  <span
                    class={`${styles.swatch} ${segment.fillClass}`}
                    aria-hidden="true"
                  />
                  <span class={styles.legendLabel}>{segment.label}</span>
                  <span class={styles.legendValue}>
                    {legendValue(segment.value)}
                  </span>
                </li>
              )}
            </For>
          </ul>
        </section>
      </Show>
    );
  };

  // A tab with no stats to draw — the same italic info note as an empty
  // section, saying why, so it never reads as the store having no stock.
  const StateNote = (): JSX.Element => (
    <Show
      when={props.state === 'unsaved'}
      fallback={
        <p class={styles.emptyNote} role="status" data-testid="line-stats-note">
          <Show when={props.state === 'failed'} fallback={t('loading')}>
            <InfoIcon /> {t('error.something-wrong')}
          </Show>
        </p>
      }
    >
      <p
        class={styles.emptyNote}
        role="status"
        data-testid="line-stats-unsaved"
      >
        <InfoIcon /> {t('messages.save-line-to-see-stats')}
      </p>
    </Show>
  );

  // My store (spec S4 § stats tabs): our stock through the neutral ramp,
  // requested through the primary ramp — each darkest-first.
  const MyStore = (): JSX.Element => {
    const figures = () =>
      myStoreFigures(props.stats, props.entryMode, props.packSize);
    const soh = () => figures().stockOnHand;
    const incoming = () => figures().incomingStock;
    const onOrder = () => figures().stockOnOrder;
    const requested = () => figures().requested;
    const other = () => figures().otherRequested;
    const ourTotal = () => soh() + incoming() + onOrder();
    const requestedTotal = () => requested() + other();
    return (
      <>
        <BarSection
          heading={t('label.our-stock')}
          width={percent(ourTotal(), requestedTotal())}
          emptyMessage={t('messages.requisition-no-stock')}
          segments={[
            {
              label: t('label.stock-on-hand'),
              value: soh(),
              fillClass: styles.stockDarkFill,
              legend: true,
            },
            {
              label: t('label.incoming-stock'),
              value: incoming(),
              fillClass: styles.stockMainFill,
              legend: true,
            },
            {
              label: t('label.stock-on-order'),
              value: onOrder(),
              fillClass: styles.stockLightFill,
              legend: true,
            },
          ]}
        />
        <BarSection
          heading={t('label.customer-requested')}
          width={percent(requestedTotal(), ourTotal())}
          emptyMessage={t('messages.no-requested-quantities')}
          segments={[
            {
              label: t('label.requested-quantity'),
              value: requested(),
              fillClass: styles.requestedFill,
              legend: true,
            },
            {
              label: t('label.other-requested-quantity'),
              value: other(),
              fillClass: styles.otherRequestedFill,
              legend: !props.finalised,
            },
          ]}
        />
      </>
    );
  };

  // The Customer tab's target-quantity breakdown (spec S4 § stats tabs): a
  // months-of-stock axis (0 → max months, each division the cumulative AMC)
  // over the stock-on-hand and suggested-order bars, proportioned to the
  // target quantity. The unable-to-calculate notes — both can show at once —
  // REPLACE the breakdown: while either holds there is nothing to draw (no
  // AMC → no target; no stock and no suggested → no bars), so the heading,
  // axis, and bars are withheld (D87; the reference renders a degenerate
  // zero-width axis beneath the notes).
  const TargetBreakdown = (): JSX.Element => {
    const figures = () =>
      targetFigures(props.stats, props.entryMode, props.packSize);
    const amc = () => figures().amc;
    const soh = () => figures().stockOnHand;
    const suggested = () => figures().suggested;
    const maxMonths = () => figures().maxMonths;
    const target = () => maxMonths() * amc();
    const canCalculate = () => amc() > 0 && !(soh() === 0 && suggested() === 0);
    // The axis shrinks when stock exceeds the target, else spans the row.
    const axisWidth = () =>
      soh() > target() ? Math.round((100 * target()) / soh()) : 100;
    const showText = () => axisWidth() > MIN_AXIS_WIDTH_FOR_TEXT;
    const months = () =>
      Array.from({ length: Math.ceil(maxMonths()) }, (_, i) => i + 1);
    const monthNumber = (m: number) => formatNumber(Math.ceil(amc() * m));
    const fullCount = (m: number) =>
      ` (${m} ${m === 1 ? t('label.month') : t('label.months')})`;
    const monthCount = (m: number) => (showText() ? fullCount(m) : '');
    const monthText = (m: number) => `${monthNumber(m)}${monthCount(m)}`;
    const barFlex = (value: number) =>
      target() === 0 ? 0 : Math.min(Math.round((100 * value) / target()), 100);
    // A bar's number or label shows only when the bar is wide enough for it.
    const valueClass = (value: number) =>
      barFlex(value) > MIN_BAR_WIDTH_FOR_VALUE
        ? styles.valueNum
        : styles.srOnly;
    const labelClass = (value: number) =>
      barFlex(value) > MIN_BAR_WIDTH_FOR_LABEL
        ? styles.valueLabel
        : styles.srOnly;
    return (
      <section class={styles.section}>
        <Show when={amc() === 0}>
          <p class={styles.calcNote} role="status">
            {t('error.unable-to-calculate')}: {t('error.amc-is-zero')}
          </p>
        </Show>
        <Show when={soh() === 0 && suggested() === 0}>
          <p class={styles.calcNote} role="status">
            {t('error.unable-to-calculate')}:{' '}
            {t('error.soh-and-suggested-quantity-are-zero')}
          </p>
        </Show>
        <Show when={canCalculate()}>
          <h3 class={styles.sectionHeading}>
            {`${t('heading.target-quantity')} (${measure()})`}
          </h3>
          <div
            class={styles.monthAxis}
            classList={{ [styles.numbersOnly ?? '']: !showText() }}
            style={{ width: `${axisWidth()}%` }}
          >
            <div class={styles.monthEdge}>
              <Show when={showText()}>
                <span class={styles.monthEdgeLabel}>0</span>
              </Show>
            </div>
            <For each={months()}>
              {m => (
                <div class={styles.monthCell} title={monthText(m)}>
                  <div class={styles.monthValue}>
                    <span class={styles.monthNumber}>{monthNumber(m)}</span>
                    {/* A count the axis has no room for stays for screen
                        readers. */}
                    <Show
                      when={showText()}
                      fallback={
                        <span class={styles.srOnly}>{fullCount(m)}</span>
                      }
                    >
                      {monthCount(m)}
                    </Show>
                  </div>
                </div>
              )}
            </For>
          </div>
          <div class={styles.valueBars}>
            <div class={styles.divider} />
            <Show when={soh() > 0}>
              <div
                class={styles.valueBar}
                style={{ 'flex-basis': `${barFlex(soh())}%` }}
                title={`${t('label.stock-on-hand')}: ${legendValue(soh())}`}
              >
                {/* Text too big for a thin bar stays for screen readers. */}
                <div class={`${styles.valueFill} ${styles.stockMainFill}`}>
                  <span class={valueClass(soh())}>
                    <Num value={soh()} />
                  </span>
                </div>
                <div class={labelClass(soh())}>{t('label.stock-on-hand')}</div>
              </div>
              <div class={styles.divider} />
            </Show>
            <Show when={suggested() > 0}>
              <div
                class={styles.valueBar}
                style={{ 'flex-basis': `${barFlex(suggested())}%` }}
                title={`${t('label.suggested-order-quantity')}: ${legendValue(suggested())}`}
              >
                <div class={`${styles.valueFill} ${styles.otherRequestedFill}`}>
                  <span class={valueClass(suggested())}>
                    <Num value={suggested()} />
                  </span>
                </div>
                <div class={labelClass(suggested())}>
                  {t('label.suggested-order-quantity')}
                </div>
              </div>
              <div class={styles.divider} />
            </Show>
          </div>
        </Show>
      </section>
    );
  };

  // The volume block (OMS-REG-DIST-05.34), beneath the breakdown and the
  // forecast, on a line carrying the customer's volume snapshot.
  // Guidance only: the live item volume at the typed supply, then the remaining
  // capacity or the bold no-capacity message.
  const VolumeBlock = (): JSX.Element => {
    const remaining = () =>
      props.volume!.availableVolume - props.volume!.itemVolume;
    return (
      <section class={styles.section}>
        <h3 class={styles.sectionHeading}>{t('label.volume')}</h3>
        {/* A volume's own places, not the configured ones (intl/numberDisplay
            displayVolume; ui-surface § volume block). The hover reading carries
            whatever those drop — on the line rather than the figure, since the
            translated sentence leaves no element around the figure alone. */}
        <p
          class={styles.volumeLine}
          title={displayVolume(props.volume!.itemVolume).exact}
        >
          {t('label.volume-for-item', {
            itemVolume: displayVolume(props.volume!.itemVolume).text,
          })}
        </p>
        <Show
          when={remaining() > 0}
          fallback={
            <p class={`${styles.volumeLine} ${styles.volumeFull}`}>
              {t('label.location-type-full', {
                locationType: props.volume!.locationTypeName,
              })}
            </p>
          }
        >
          <p class={styles.volumeLine} title={displayVolume(remaining()).exact}>
            {t('label.available-volume-for-location-type', {
              locationType: props.volume!.locationTypeName,
              availableVolume: displayVolume(remaining()).text,
            })}
          </p>
        </Show>
      </section>
    );
  };

  return (
    <div class={styles.tabs}>
      <Tabs defaultValue="my-store">
        <TabList
          label={t('label.details')}
          tabs={[
            { value: 'my-store', label: t('label.my-store') },
            { value: 'customer', label: t('label.customer') },
          ]}
        />
        <TabPanel value="my-store">
          <div class={styles.panelBody}>
            <Show when={props.state === 'ready'} fallback={<StateNote />}>
              <MyStore />
            </Show>
          </div>
        </TabPanel>
        <TabPanel value="customer">
          <div class={styles.panelBody}>
            <Show when={props.state === 'ready'} fallback={<StateNote />}>
              <TargetBreakdown />
            </Show>
            <Show when={props.forecast}>
              {forecast => (
                <ForecastBlock
                  line={forecast()}
                  // The response requisition's own target months — what the
                  // line's targetStock resolves from (requestStoreStats reads
                  // the line's requisition). Undefined while the stats load:
                  // the caption waits rather than reading "× 0 months".
                  targetMonths={props.stats?.requestStoreStats.maxMonthsOfStock}
                  unitName={props.unitName}
                  itemName={props.itemName}
                  formatQuantity={units => {
                    const figure = unitsToMode(
                      units,
                      props.entryMode,
                      props.packSize
                    );
                    return `${roundedText(figure)} ${measureWord(props.entryMode, props.unitName, figure)}`;
                  }}
                  testId="customer-forecast"
                />
              )}
            </Show>
            <Show when={props.volume}>
              <VolumeBlock />
            </Show>
          </div>
        </TabPanel>
      </Tabs>
    </div>
  );
};
