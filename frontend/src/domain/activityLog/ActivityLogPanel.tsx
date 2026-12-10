import {
  For,
  Show,
  createMemo,
  createEffect,
  createResource,
  createSignal,
  on,
  type Component,
  type JSX,
} from 'solid-js';
import { graphqlFetch } from '../../api/graphql';
import { gated } from '../../api/gated';
import { createTableConfig } from '../../api/createTableConfig';
import { hasTranslation, localisedDateTime, t } from '../../intl';
import type { LocaleKey } from '../../intl/locales';
import { DataTable, type Column } from '../../ui/elements/table/DataTable';
import {
  getCellDefinition,
  getTextCell,
} from '../../ui/elements/table/tableHelpers';
import {
  FilterBar,
  FilterCheckbox,
  FilterMultiSelect,
  constructFilters,
} from '../../ui/elements/selectors/FilterBar';
import { MultiSelect } from '../../ui/elements/selectors/MultiSelect';
import { ToggleSwitch } from '../../ui/elements/inputs/ToggleSwitch';
import { Badge } from '../../ui/elements/feedback/Badge';
import { Spinner } from '../../ui/elements/feedback/Spinner';
import { Timeline, TimelineItem } from '../../ui/elements/display/Timeline';
import { Text } from '../../ui/elements/typography/Text';
import { UserLabel } from '../../ui/elements/typography/UserLabel';
import { AlertTriangleIcon, SettingsIcon, UserIcon } from '../../ui/icons';
import { remToPx } from '../../ui/utils/rem';
import {
  ActivityLog as ActivityLogDoc,
  type ActivityLogFragment,
  type ActivityLogVariables,
} from './activityLog.generated';
import { customFieldDefinitions } from '../customFields';
import {
  customFieldLabel,
  customFieldLookup,
  customFieldText,
  describeChange,
  fieldLabel,
  movedLineText,
  valueLines,
  type CustomFieldLookup,
} from './changeDetails';
import { eventsInLog, filterLogRows, type LogFilter } from './logFilters';
import {
  highRiskLabels,
  listEmptyMessage,
  orderLogRows,
  type HighRiskWords,
} from './logList';
import styles from './ActivityLogPanel.module.css';

// The shared "Log" tab surface: the activity-log entries recorded against ONE
// record, scoped by recordId. A read-only, non-paginated table — Date · Time ·
// User · Event · Details — mirroring the real OMS ActivityLogList. Its own
// query (kdd/state-management), independent of the record's other resources, so
// switching to the tab fetches it once. The log is append-only and short per
// record, so — like OMS — we pull a generous single page and don't paginate.
//
// THE Log tab for every vertical (kdd/domain-modules): stocktakes, inbound
// shipments and both returns each grew their own copy while their verticals
// were built separately, and the copies drifted — two lost the Columns/Settings
// toolbar, two rendered no Details column, two labelled events from a
// hand-written switch instead of the `log.*` catalogue, and one wire bug had to
// be fixed in three places. A vertical that needs a different row ORDER passes
// `order`; anything else it needs belongs here, not in a fifth copy.

type Log = ActivityLogFragment;

const LOG_PAGE_SIZE = 1000;

// The event name: the enum maps to a `log.<kebab>` translation key (OMS
// Formatter.logTypeTranslation parity — TYPE → `log.<lower, _→->`). t() has no
// react-i18next `defaultValue`, so look the key up on the translation ladder
// first and fall back to the raw enum value when unmapped.
const eventLabel = (type: Log['type']): string => {
  const key = `log.${type.toLowerCase().replace(/_/g, '-')}` as LocaleKey;
  return hasTranslation(key) ? t(key) : type;
};

// A detail's value in words (changeDetails.ts `valueLines`): a list of
// records, such as the quotes a replacement removed, reads one record a line,
// set in under the detail's label.
const showValue = (
  key: string,
  value: unknown,
  type: Log['type']
): JSX.Element => {
  const lines = valueLines(key, value, type);
  if (lines.length === 1) return lines[0];
  return (
    <For each={lines}>
      {line => (
        <div style={{ 'padding-inline-start': 'var(--space-4)' }}>{line}</div>
      )}
    </For>
  );
};

// A change's before/after detail (`from`/`to`): one line per field when either
// side is a JSON object (changeDetails.ts), else the scalar "[from] to [to]"
// form. (Ported from OMS's formatChangeDetails.) With `customFields` (the
// log's `customFieldScope` definitions), each custom field is a line of its
// own under the name and in the words the record's Custom fields tab uses.
const changeDetails = (
  from: string | null,
  to: string | null,
  type: Log['type'],
  customFields: CustomFieldLookup | undefined
): JSX.Element => {
  const lines = describeChange(from, to, {
    splitCustomFields: customFields !== undefined,
  });

  if (lines) {
    return (
      <span
        style={{
          display: 'inline-flex',
          'flex-direction': 'column',
          gap: '0.25rem',
        }}
      >
        <For each={lines}>
          {line => {
            if (line.kind === 'moved') {
              const moved = movedLineText(line);
              return (
                <div>
                  <strong>{moved.label}:</strong> {moved.text}
                </div>
              );
            }
            const label = (
              <strong>
                {line.customField
                  ? customFieldLabel(line.key, customFields)
                  : fieldLabel(line.key)}
                :
              </strong>
            );
            const value = (raw: unknown) =>
              line.customField
                ? customFieldText(line.key, raw, customFields)
                : showValue(line.key, raw, type);
            switch (line.kind) {
              case 'changed':
                return (
                  <div>
                    {label} {value(line.before)}{' '}
                    <strong>{t('log.changed-to')}</strong> {value(line.after)}
                  </div>
                );
              case 'removed':
                return (
                  <div>
                    {label} {t('log.removed')} {value(line.before)}
                  </div>
                );
              case 'value':
                return (
                  <div>
                    {label} {value(line.value)}
                  </div>
                );
            }
          }}
        </For>
      </span>
    );
  }

  if (from && to)
    return <span>{`[${from}] ${t('log.changed-to')} [${to}]`}</span>;
  if (from) return <span>{`${t('log.changed-from')} [${from}]`}</span>;
  return <span />;
};

// The two optional filters (`filterable`): the events in this log, and high
// risk only. Both chips are present from the start, as a filter bar's default
// filters are.
const EMPTY_FILTER: LogFilter = { events: null, highRisk: null };

export const ActivityLogPanel: Component<{
  storeId: string;
  recordId: string;
  /**
   * Row order, by datetime. The consuming vertical's spec decides:
   * items/patients mandate most-recent-first (the default),
   * requisitions/internal-orders mandate oldest-first (OMS-REG-DIST-06.42 /
   * OMS-REG-REPL-15.1 — matching the real OMS ActivityLogList, which sends no sort and
   * gets the server's datetime-ascending default).
   */
  order?: 'newest-first' | 'oldest-first';
  /**
   * Offer an Event multi-select (from the events in this log) and a High risk
   * only checkbox in the table's filter bar. Default false. They filter the
   * page the panel holds, which is the record's whole log.
   */
  filterable?: boolean;
  /**
   * `table` (the default) for a Log tab. `list` for a side panel: one entry a
   * row, stacked (when and who, the event, then its details), so the log
   * reads at the panel's width, with the filters above it as a switch for
   * high-risk entries and an Event select.
   */
  layout?: 'table' | 'list';
  /**
   * The list layout's words for its high-risk entries, where the record has
   * a name for them (a tender's are its quote corrections): the switch's
   * label, the tag on each entry, and what shows when the switch is on and
   * there are none. Default: High risk only, High risk, and the log's empty
   * message.
   */
  highRiskWords?: HighRiskWords;
  /**
   * For a log in a side panel that stays mounted while closed: whether the
   * panel is open. The log is read the first time it opens and afresh each
   * time it opens again, and not at all before. Omitted (a Log tab, mounted
   * only while selected): read when it mounts.
   */
  open?: boolean;
  /**
   * The record's custom-field scope, for a record that has custom fields
   * (`prescription_request`). Each custom field a change touches then reads
   * as a line of its own, under the name and in the words the record's Custom
   * fields tab gives it, rather than its stored key and value. Omitted: the
   * custom fields read as one value, as any other detail.
   */
  customFieldScope?: string;
}> = props => {
  const [filter, setFilter] = createSignal<LogFilter>(EMPTY_FILTER);
  // Read non-suspending, like the log itself: [] until the definitions land,
  // when the lines take their names.
  const customFields = createMemo(() =>
    props.customFieldScope
      ? customFieldLookup(
          customFieldDefinitions(props.customFieldScope).noSuspense()
        )
      : undefined
  );
  // Another record's log starts unfiltered: a panel kept mounted can be
  // handed a new record (a tender page moving to another tender).
  createEffect(
    on(
      () => props.recordId,
      () => setFilter(EMPTY_FILTER),
      { defer: true }
    )
  );
  // Column config (order/sizing/pinning/visibility/density), resolved default →
  // global → user (kdd/table-state). It is also what puts the Columns and
  // Settings controls in the table's toolbar at all — DataTable renders both
  // only when `setConfig` is wired — so a panel without it silently loses them
  // on every vertical's Log tab.
  //
  // ONE id shared by every consumer, not a `tableId` prop per vertical: the log
  // columns are identical everywhere, and OMS keys this same table on one id
  // ('activity-log-list'). So a reader who hides Details hides it on every Log
  // tab — one layout to configure rather than four that drift.
  const tableConfig = createTableConfig({ tableId: 'activity-log' });

  // Keyed on serialised variables (stable string) so identical content doesn't
  // refetch (kdd/solid-reactivity-pitfalls). No sort — the row order is a
  // client-side concern (see `rows`).
  //
  // A panel kept mounted (`open`) has no source while closed, so nothing is
  // read before it first opens. Each opening switches the source from `false`
  // back to the query, and the resource reloads on that change: the log is
  // read afresh every time the panel opens, so what happened while it was
  // closed is there.
  const variables = (): ActivityLogVariables => ({
    storeId: props.storeId,
    recordId: props.recordId,
    page: { first: LOG_PAGE_SIZE, offset: 0 },
  });
  const [logData] = createResource(
    () => (props.open === false ? false : JSON.stringify(variables())),
    async serialised => {
      const result = await graphqlFetch(
        ActivityLogDoc,
        JSON.parse(serialised) as ActivityLogVariables
      );
      if (result.kind !== 'success') return undefined;
      return result.data.activityLogs;
    }
  );

  // Ordered by datetime client-side: the wire has no datetime sort key, and an
  // id sort scrambles the chronology (ids are UUIDs). The server hands us the
  // whole log datetime-ascending, so this is a reorder of a complete set, not a
  // re-sort of one page.
  //
  // The Log tab mounts fresh when selected (inactive TabPanels unmount), so
  // this resource FIRST fetches on an interaction — it MUST be read
  // non-suspending, or it suspends the already-open detail screen's boundary
  // and remounts it (kdd/solid-reactivity-pitfalls › No remounts on
  // interaction). The table's own `loading` covers the wait.
  const orderedRows = createMemo((): Log[] =>
    orderLogRows(gated(logData)?.nodes ?? [], props.order)
  );
  const rows = (): Log[] =>
    props.filterable ? filterLogRows(orderedRows(), filter()) : orderedRows();

  // The Event chip offers the events that occur in this log, by name. A memo:
  // both filters read it more than once, and the list's MultiSelect matches
  // its chosen options against these objects.
  const eventOptions = createMemo(() =>
    eventsInLog(orderedRows())
      .map(type => ({ value: type, label: eventLabel(type) }))
      .sort((a, b) => a.label.localeCompare(b.label))
  );
  const filters = constructFilters<LogFilter>({
    events: {
      label: () => t('label.event'),
      render: props => (
        <FilterMultiSelect
          label={t('label.event')}
          placeholder={t('label.any')}
          testId={props.testId}
          options={eventOptions()}
          values={props.filter().events ?? []}
          onChange={values =>
            props.setPartialFilter({ events: values.length ? values : null })
          }
        />
      ),
    },
    highRisk: {
      label: () => t('label.high-risk-only'),
      render: props => (
        <FilterCheckbox
          label={t('label.high-risk-only')}
          testId={props.testId}
          checked={props.filter().highRisk === true}
          onChange={checked =>
            props.setPartialFilter({ highRisk: checked ? true : null })
          }
        />
      ),
    },
  });

  // Date / time / user take their cell-type presets (rendering AND width —
  // ui/docs/CELL_TYPES.md); the accessors hand over the RAW instant and the
  // presets localise it. Pre-formatting the time here would hand the `time`
  // preset a clock string and throw "Invalid time value".
  const columns = (): Column<Log, never>[] => [
    {
      c: { key: 'datetime' },
      header: () => t('label.date'),
      ...getCellDefinition('date'),
    },
    {
      c: { accessor: log => log.datetime, id: 'time' },
      header: () => t('label.time'),
      ...getCellDefinition('time'),
    },
    {
      c: { accessor: log => log.user?.username ?? '', id: 'user' },
      header: () => t('label.user'),
      ...getCellDefinition('user'),
    },
    // Event / details have no CELL_DEF key: the event name is a sentence-ish
    // label and details is the run of changed fields, so both size here — with
    // details the widest, as the table's sink column.
    {
      c: { accessor: log => eventLabel(log.type), id: 'event' },
      header: () => t('label.event'),
      ...getTextCell(),
      // A high-risk event carries its mark as an icon and the words, never
      // colour alone.
      cell: info => (
        <span
          style={{
            display: 'inline-flex',
            'align-items': 'center',
            gap: '0.25rem',
          }}
        >
          {eventLabel(info.row.original.type)}
          <Show when={info.row.original.isHighRisk}>
            <strong
              style={{
                display: 'inline-flex',
                'align-items': 'center',
                gap: '0.125rem',
              }}
              data-testid="log-high-risk"
            >
              <AlertTriangleIcon aria-hidden="true" />
              {t('label.high-risk')}
            </strong>
          </Show>
        </span>
      ),
      size: remToPx(props.filterable ? 16 : 12),
    },
    {
      c: { id: 'details' },
      header: () => t('label.details'),
      ...getTextCell({ wrapLines: 3 }),
      size: remToPx(20),
      cell: info =>
        changeDetails(
          info.row.original.from,
          info.row.original.to,
          info.row.original.type,
          customFields()
        ),
    },
  ];

  const table = () => (
    <DataTable
      columns={columns()}
      rows={rows()}
      rowKey={log => log.id}
      filters={
        props.filterable ? (
          <FilterBar filters={filters} filter={filter()} onChange={setFilter} />
        ) : undefined
      }
      loading={logData.loading}
      emptyMessage={t('messages.no-log-entries')}
      config={tableConfig.config()}
      setConfig={tableConfig.setConfig}
      configIsDefault={tableConfig.isConfigDefault()}
      // Save as default: offered on the central server only, and
      // there disabled with the reason without the central-data
      // permission (createTableConfig).
      onSaveGlobalDefault={
        tableConfig.offerGlobalDefault()
          ? tableConfig.saveGlobalTableConfig
          : undefined
      }
      saveGlobalDefaultReason={tableConfig.globalDefaultReason()}
    />
  );

  return (
    <Show when={props.layout === 'list'} fallback={table()}>
      <ActivityLogList
        rows={rows()}
        // The first read only: a reread on reopening keeps the entries on
        // screen until the new ones arrive.
        loading={logData.state === 'pending'}
        filterable={!!props.filterable}
        filter={filter()}
        setFilter={setFilter}
        eventOptions={eventOptions()}
        highRiskWords={props.highRiskWords}
        customFields={customFields()}
      />
    </Show>
  );
};

type EventOption = { value: Log['type']; label: string };

// The user the server records for what it did itself, marked on the rail
// with the system glyph rather than a person (as the equipment history does).
const SYSTEM_USER = 'omsupply_system';

// The list layout (`layout="list"`): the log in a side panel, as a record
// timeline (the registry's Timeline: a record's history, newest first). Each
// entry has a person or system mark on the rail, when and who in secondary
// text, the event, with its high-risk tag in words, then the details, as the
// table's Details column has them. Its filters are a switch and an Event
// select above the timeline rather than the table's filter bar: a panel is
// too narrow for the bar's chips, and the switch is the one filter a record's
// log names in its own words (a tender's quote corrections).
const ActivityLogList: Component<{
  rows: Log[];
  loading: boolean;
  filterable: boolean;
  filter: LogFilter;
  setFilter: (filter: LogFilter) => void;
  eventOptions: EventOption[];
  highRiskWords?: HighRiskWords;
  customFields: CustomFieldLookup | undefined;
}> = props => {
  const selectedEvents = () =>
    props.eventOptions.filter(option =>
      (props.filter.events ?? []).includes(option.value)
    );
  const labels = () => highRiskLabels(props.highRiskWords);
  const emptyMessage = () =>
    listEmptyMessage(props.filter, props.highRiskWords);
  return (
    <div class={styles.list}>
      <Show when={props.filterable}>
        <div class={styles.filters}>
          <ToggleSwitch
            label={labels().filter}
            checked={props.filter.highRisk === true}
            onChange={checked =>
              props.setFilter({
                ...props.filter,
                highRisk: checked ? true : null,
              })
            }
            testId="log-high-risk-filter"
          />
          <MultiSelect
            label={t('label.event')}
            size="small"
            placeholder={t('label.any')}
            items={props.eventOptions}
            itemToString={option => option.label}
            itemToValue={option => option.value}
            renderItem={option => (
              <span data-testid={`filter-option-${option.value}`}>
                {option.label}
              </span>
            )}
            selectedItems={selectedEvents()}
            onChange={options =>
              props.setFilter({
                ...props.filter,
                events: options.length
                  ? options.map(option => option.value)
                  : null,
              })
            }
            inputTestId="filter-input-events"
          />
        </div>
      </Show>
      <Show when={!props.loading} fallback={<Spinner center />}>
        <Show
          when={props.rows.length}
          fallback={
            <p class={styles.empty} data-testid="log-empty">
              {emptyMessage()}
            </p>
          }
        >
          <Timeline>
            <For each={props.rows}>
              {log => (
                <TimelineItem
                  icon={
                    log.user?.username === SYSTEM_USER ? (
                      <SettingsIcon />
                    ) : (
                      <UserIcon />
                    )
                  }
                >
                  <div class={styles.entry} data-testid="log-entry">
                    <Text
                      variant="bodySmall"
                      class={styles.secondary}
                      data-testid="log-when"
                    >
                      {localisedDateTime(log.datetime)}
                      <Show when={log.user?.username}>
                        {username => (
                          <>
                            {' · '}
                            <UserLabel
                              username={username()}
                              label={t('label.user')}
                            />
                          </>
                        )}
                      </Show>
                    </Text>
                    <span class={styles.event}>
                      <span data-testid="log-event">
                        {eventLabel(log.type)}
                      </span>
                      <Show when={log.isHighRisk}>
                        <span data-testid="log-high-risk">
                          <Badge tone="warning" label={labels().tag} />
                        </span>
                      </Show>
                    </span>
                    <Show when={log.from || log.to}>
                      <span class={`${styles.secondary} ${styles.details}`}>
                        {changeDetails(
                          log.from,
                          log.to,
                          log.type,
                          props.customFields
                        )}
                      </span>
                    </Show>
                  </div>
                </TimelineItem>
              )}
            </For>
          </Timeline>
        </Show>
      </Show>
    </div>
  );
};
