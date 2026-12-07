import { For, Show } from 'solid-js';
import type { JSX } from 'solid-js';
import {
  type Cell as TanCell,
  type Column as TanColumn,
  type Row as TanRow,
} from '@tanstack/solid-table';
import { t } from '../../../intl';
import { renderTemplate } from './renderTemplate';
import { isKeyboardFocus } from './createRowFocus';
import { BareCheckbox } from '../inputs/BareCheckbox';
import { ChevronDownIcon } from '../../icons';
import { RowLink, leftToBrowser } from './RowLink';
import {
  groupLabelColumnId,
  isGroupSelected,
  type GroupPosition,
} from './rowGroups';
import styles from './DataTable.module.css';

// The alignment convention carried on a column's meta (set by the cell
// helpers).
const cellAlign = <T,>(
  cell: TanCell<T, unknown>
): 'left' | 'right' | 'center' | undefined => cell.column.columnDef.meta?.align;

// The wrap-lines convention: how many lines a cell may wrap to before
// truncating. Absent (or <= 1) means the default single-line nowrap. Returns
// the clamp count when > 1.
const cellWrapLines = <T,>(cell: TanCell<T, unknown>): number | undefined => {
  const lines = cell.column.columnDef.meta?.wrapLines;
  return lines && lines > 1 ? lines : undefined;
};

// The monospace convention: code-like value cells render in --font-mono (set by
// the `code` cell kind). Value cells only — the header label stays sans.
const cellMono = <T,>(cell: TanCell<T, unknown>): boolean =>
  cell.column.columnDef.meta?.mono ?? false;

// The control-line convention: a short cell in a start-aligned editor table
// centres on the row's inputs (meta.controlLine; the CSS is DataTable's).
const cellControlLine = <T,>(cell: TanCell<T, unknown>): boolean =>
  cell.column.columnDef.meta?.controlLine ?? false;

// The grouped-rows convention: a column whose runs of equal values show once
// (meta.groupRows). Only its cells look up their place in a run.
const cellGroupRows = <T,>(cell: TanCell<T, unknown>): boolean =>
  cell.column.columnDef.meta?.groupRows ?? false;

// Row grouping (DataTable rowGroup): a group row shows a column's figure only
// where the column names its own aggregationFn. TanStack's default is 'auto',
// which sums ANY number column — a pack size summed over batches is not a
// figure anyone wants — so 'auto' counts as no aggregate.
const cellAggregates = <T,>(cell: TanCell<T, unknown>): boolean => {
  const aggregationFn = cell.column.columnDef.aggregationFn;
  return aggregationFn !== undefined && aggregationFn !== 'auto';
};

// The column-rule convention: a rule down the column's inline-end edge
// (meta.dividerEnd; the CSS is DataTable's).
const cellDividerEnd = <T,>(cell: TanCell<T, unknown>): boolean =>
  cell.column.columnDef.meta?.dividerEnd ?? false;

// A column's real growth cap in px (delivered as max-width), or undefined.
// TanStack merges its default maxSize (Number.MAX_SAFE_INTEGER) into every
// columnDef, so only a value below that sentinel counts as an actual cap.
const cellMaxWidthPx = <T,>(cell: TanCell<T, unknown>): number | undefined => {
  const max = cell.column.columnDef.maxSize;
  return max != null && max < Number.MAX_SAFE_INTEGER ? max : undefined;
};

// The full string a truncated single-line cell would reveal (issue #432): the
// plain-string leaf value. Strings only — numbers/dates/booleans render short
// and objects aren't display text — and only for non-wrapping cells (a wrapping
// cell shows its full text already). Cheap: a value read, no measurement.
const cellTitle = <T,>(cell: TanCell<T, unknown>): string | undefined => {
  if (cellWrapLines(cell)) return undefined;
  const value = cell.getValue();
  return typeof value === 'string' && value !== '' ? value : undefined;
};

// Native hover-reveal, gated on ACTUAL clipping (issue #432 follow-up, PR
// #638): a single-line cell overflows exactly when its content is wider than
// its box, so expose the full value as a `title` only then — a short value that
// fits gets no tooltip. Measured lazily on pointer-enter: one scrollWidth read
// on the single hovered cell, set well before the native tooltip's hover delay
// elapses — no render-time pass and no whole-table measurement, so the width
// model's perf posture is unchanged. Applies to every list table (shared row
// renderer).
const revealIfClipped = <T,>(
  td: HTMLTableCellElement,
  cell: TanCell<T, unknown>
): void => {
  const full = cellTitle(cell);
  if (full && td.scrollWidth > td.clientWidth) td.title = full;
  else td.removeAttribute('title');
};

// A body row: its cells, clickable when onRowClick is set. Extracted from
// DataTable.tsx (table-view row rendering).
export function TableRow<T>(props: {
  row: TanRow<T>;
  enableSelection: boolean;
  /**
   * Draw the leading expander column (DataTable rowGroup, while grouped): a
   * group row's cell holds its expand/collapse chevron, a line's is blank.
   */
  expander?: boolean;
  /** Render the row's selection checkbox disabled (see DataTable's prop). */
  selectionDisabled?: boolean;
  onRowClick?: (row: T) => void;
  /** Whether `onRowClick` applies to this row (see DataTable's prop). */
  rowClickable?: (row: T) => boolean;
  /** The address a clickable row opens, as a link (see DataTable's prop). */
  rowHref?: (row: T) => string | undefined;
  /**
   * Keyboard row navigation (spec/keyboard KB-N1). When set, this row can take
   * the keyboard highlight: the arrows move real DOM focus onto it and `Enter`
   * opens it. Absent on tables that aren't keyboard-navigable (a line editor's
   * grid, where Tab walks the inputs instead).
   *
   * ACCESSORS, not values. An object literal that read the signals as it was
   * built made Solid memoize the whole prop expression, and the row's own
   * `onFocus` then triggered the first read from a bare native listener with no
   * owner in scope — "computations created outside a createRoot". Lazy fields
   * read inside the element's own bindings instead, where the owner exists.
   */
  rowFocus?: {
    focused: () => boolean;
    onFocus: () => void;
  };
  /**
   * Semantic row state (ui-standards § tables row states) — 'verified' /
   * 'warning' / 'disabled', derived by the page from the record's own facts
   * (see DataTable's prop doc). Stamps data-row-state, styled in CSS.
   */
  rowState?: (row: T) => 'verified' | 'warning' | 'disabled' | undefined;
  /**
   * Semantic text tone for this row: 'info' for records awaiting an action
   * (placeholder / uncounted lines take rowTint + rowAccent 'unfinished'
   * instead — see DataTable's prop doc), 'warning' for a record needing
   * attention before it can proceed (a held batch), 'error' for a line the
   * server refused (a failed bulk operation). Stamps data-tone, styled in CSS.
   * Semantic names only, mapped to palette tokens by the CSS — never colours.
   */
  rowTone?: (row: T) => 'info' | 'warning' | 'error' | undefined;
  /**
   * Semantic record-status BACKGROUND tint, always on (see DataTable's prop
   * doc — spec D111). Stamps data-tint, styled in CSS.
   */
  rowTint?: (
    row: T
  ) => 'unfinished' | 'success' | 'warning' | 'error' | undefined;
  /**
   * Semantic LEFT-EDGE accent bar (see DataTable's prop doc). Stamps
   * data-accent, drawn in CSS on the row's leading cell.
   */
  rowAccent?: (
    row: T
  ) => 'unfinished' | 'success' | 'warning' | 'error' | undefined;
  /**
   * A grouped column's cell's place in its run of equal values
   * (meta.groupRows), worked out by DataTable over the rows as rendered;
   * undefined for a cell of an ungrouped column.
   */
  groupPosition?: (cell: TanCell<T, unknown>) => GroupPosition | undefined;
  /**
   * Sticky-pin style for a pinned data column's cell
   * (position/offset/z-index), else undefined.
   */
  pinnedStyle: (column: TanColumn<T>) => JSX.CSSProperties | undefined;
  /**
   * Sticky-pin style for a leading (select) cell at the given index (always
   * pinned left).
   */
  leadingPinnedStyle: (index: number) => JSX.CSSProperties;
  /**
   * Which frozen block's OUTER edge this column sits on, if any — the boundary
   * the scrolling content passes. Carries the freeze cue (see
   * DataTable.module.css); columns inside a block carry none.
   */
  frozenEdge: (column: TanColumn<T>) => 'left' | 'right' | undefined;
  /**
   * Is the leading (select) column itself that left edge? True when no data
   * column is pinned left, so the leading column IS the whole left block.
   */
  leadingIsFrozenEdge: boolean;
  /**
   * Display-time tab filter: render a cell only when this returns true (see
   * columnInActiveTab).
   */
  cellVisible: (cell: TanCell<T, unknown>) => boolean;
}): JSX.Element {
  // A group row (DataTable rowGroup) stands in for its lines: a click expands
  // or collapses it rather than opening a record, and its checkbox selects
  // every line in it.
  const isGroup = () => props.row.getIsGrouped();
  // A group row's label (grouped value + line count) leads the first VISIBLE
  // column that shows no figure of its own — not the grouped column's own
  // cell, which is user-hideable and re-orderable, and not a column whose
  // subtotal the label would hide (groupLabelColumnId). The grouped value is
  // read from the grouped column's cell wherever it sits, so the label reads
  // the same value whether or not that column is on screen.
  const labelColumnId = () =>
    groupLabelColumnId(
      props.row
        .getVisibleCells()
        .filter(cell => props.cellVisible(cell))
        .map(cell => ({ id: cell.column.id, aggregates: cellAggregates(cell) }))
    );
  const groupedCell = () =>
    props.row.getAllCells().find(cell => cell.getIsGrouped());
  // The row is drawn under a group row. A group of one row is drawn as that
  // row alone (displayedRows), so although it is still its group's child it
  // stands at the top level, and isn't indented.
  const underGroupRow = () =>
    (props.row.getParentRow()?.subRows.length ?? 0) > 1;
  // A cell's rendered content (renderTemplate, not flexRender — see the For
  // body below). Shared so the group label can render the grouped column's
  // value from a DIFFERENT cell than the one it lands in.
  const renderCellContent = (cell: TanCell<T, unknown>): JSX.Element => (
    <Show
      when={cellControlLine(cell)}
      fallback={renderTemplate(cell.column.columnDef.cell, cell.getContext())}
    >
      <span class={styles.controlLine}>
        {renderTemplate(cell.column.columnDef.cell, cell.getContext())}
      </span>
    </Show>
  );
  const clickable = () =>
    isGroup() ||
    (props.onRowClick !== undefined &&
      (props.rowClickable?.(props.row.original) ?? true));
  // Only a row that opens something can be a link to it; a group row opens
  // nothing (a click expands or collapses it).
  const href = () =>
    clickable() && !isGroup() ? props.rowHref?.(props.row.original) : undefined;
  const selected = () =>
    isGroup() ? isGroupSelected(props.row) : props.row.getIsSelected();
  return (
    <tr
      // A group row is not a record, so it does not answer to `table-row`
      // (e2e/TESTIDS.md).
      data-testid={isGroup() ? 'table-group-row' : 'table-row'}
      data-group-row={isGroup() ? '' : undefined}
      // The row's key (TanStack getRowId = the table's rowKey), so a caller can
      // address a specific row in the DOM (e.g. scroll it into view).
      data-row-key={props.row.id}
      class={clickable() ? styles.rowClickable : undefined}
      data-row-state={
        !props.row.getIsGrouped()
          ? props.rowState?.(props.row.original)
          : undefined
      }
      data-tone={
        !props.row.getIsGrouped()
          ? props.rowTone?.(props.row.original)
          : undefined
      }
      data-tint={
        !props.row.getIsGrouped()
          ? props.rowTint?.(props.row.original)
          : undefined
      }
      data-accent={
        !props.row.getIsGrouped()
          ? props.rowAccent?.(props.row.original)
          : undefined
      }
      // Selected rows get the same brand tint as selected cards (consistent
      // selection signal across both views); styled on the cells
      // (data-selected) in CSS.
      data-selected={selected() ? '' : undefined}
      // A group row expands/collapses on click and on Enter, so it carries its
      // own expanded state (not only the chevron button inside it) — a screen
      // reader moving by row then hears whether the group is open. Omitted on a
      // plain row, which expands nothing.
      aria-expanded={isGroup() ? props.row.getIsExpanded() : undefined}
      /*
       * Programmatically focusable, never a tab stop (KB-N1/KB-T2): the <table>
       * holds the single tabindex=0 and the arrows move DOM focus between rows
       * from there, so the tab order cannot move underneath the user when the
       * row set changes. KB-T1 forbids a positive tab index anywhere.
       */
      tabindex={props.rowFocus ? -1 : undefined}
      // The row-focus indication (OMS-REG-KBD-02.27/.28): "a background
      // distinct from row striping"; styled in CSS, and a focus state rather
      // than a meaning, so colour independence is satisfied by it also being
      // the focused element.
      data-row-focused={props.rowFocus?.focused() ? '' : undefined}
      // Keep the highlight in step when focus arrives some way other than the
      // arrows — but only when it arrived from the KEYBOARD (see
      // isKeyboardFocus): a click focuses the row too, and painting a highlight
      // for the instant before the click navigates is noise.
      onFocus={event => {
        if (isKeyboardFocus(event)) props.rowFocus?.onFocus();
      }}
      onClick={event => {
        if (isGroup()) props.row.toggleExpanded();
        else if (clickable() && !leftToBrowser(event, Boolean(href())))
          props.onRowClick?.(props.row.original);
      }}
    >
      <Show when={props.expander}>
        {/* The expander shares the selection column's fixed box, fills and
            tints (.selectCell), so the two leading columns read as one band. */}
        <td
          class={`${styles.selectCell} ${styles.expanderCell}`}
          data-pinned="left"
          data-frozen-edge={
            props.leadingIsFrozenEdge && !props.enableSelection
              ? 'left'
              : undefined
          }
          style={props.leadingPinnedStyle(0)}
        >
          <Show when={isGroup()}>
            <button
              type="button"
              class={styles.groupExpander}
              data-testid="group-expander"
              aria-expanded={props.row.getIsExpanded()}
              aria-label={
                props.row.getIsExpanded()
                  ? t('table.collapse-group')
                  : t('table.expand-group')
              }
              data-expanded={props.row.getIsExpanded() ? '' : undefined}
              onClick={event => {
                event.stopPropagation();
                props.row.toggleExpanded();
              }}
            >
              <ChevronDownIcon />
            </button>
          </Show>
        </td>
      </Show>
      <Show when={props.enableSelection}>
        <td
          class={styles.selectCell}
          data-pinned="left"
          data-frozen-edge={props.leadingIsFrozenEdge ? 'left' : undefined}
          style={props.leadingPinnedStyle(props.expander ? 1 : 0)}
        >
          {/* A group row's box reflects its lines — ticked when all are,
              the dash when some are — and toggles them all at once. Only
              line ids ever reach the page's selection (DataTable's
              enableRowSelection refuses a group row itself). */}
          <BareCheckbox
            class={styles.selectBox}
            aria-label={t('table.select-row')}
            data-testid="select-row-checkbox"
            disabled={props.selectionDisabled}
            checked={selected()}
            indeterminate={isGroup() && props.row.getIsSomeSelected()}
            onChange={event => {
              if (isGroup())
                props.row.toggleSelected(!props.row.getIsAllSubRowsSelected());
              else props.row.getToggleSelectedHandler()(event);
              // Same DOM resync as the header's select-all: the native click
              // already flipped the box, and if the page didn't take the
              // change (a group from the dash, or a row the page drops from
              // the selection) the controlled value never moves to undo it.
              event.currentTarget.checked = selected();
            }}
            onClick={event => event.stopPropagation()}
          />
        </td>
      </Show>
      <For each={props.row.getVisibleCells()}>
        {cell => {
          // Only a grouped column's cell (meta.groupRows) looks up its place
          // in its run; every other cell skips the lookup and the extra <Show>.
          const grouped = cellGroupRows(cell);
          const position = () =>
            grouped ? props.groupPosition?.(cell) : undefined;
          // Just render the column's cell — TanStack's merged default cell
          // renders the leaf value (a column's custom `cell` overrides).
          // renderTemplate, not TanStack's flexRender: the latter untracks the
          // call, freezing every locale-derived value (numbers, dates, money)
          // until a reload.
          const content = () => renderCellContent(cell);
          return (
            <Show when={props.cellVisible(cell)}>
              <td
                class={styles.td}
                // Cross-FE test-id contract (e2e/TESTIDS.md):
                // `cell-<columnId>`, scoped by row
                // (row.getByTestId('cell-batch')).
                data-testid={`cell-${cell.column.id}`}
                // Hover-reveal for an ellipsised value — set only when the
                // cell is actually clipped, measured on pointer-enter (issue
                // #432 follow-up, PR #638). No static `title`, so cells that
                // fit show no tooltip.
                onMouseEnter={event =>
                  revealIfClipped(event.currentTarget, cell)
                }
                data-align={cellAlign(cell)}
                data-mono={cellMono(cell) ? '' : undefined}
                data-cell-tone={cell.column.columnDef.meta?.cellTone?.(
                  cell.row.original
                )}
                data-pinned={cell.column.getIsPinned() || undefined}
                data-frozen-edge={props.frozenEdge(cell.column)}
                // Grouped rows (meta.groupRows): a cell the next row continues
                // joins it (no divider — the CSS is DataTable's); a cell that
                // continues the previous row's value shows blank, so it names
                // its value to assistive technology instead.
                data-group-continues={
                  position()?.continuesNext ? '' : undefined
                }
                aria-label={
                  position()?.continuesPrevious
                    ? String(cell.getValue())
                    : undefined
                }
                data-divider-end={cellDividerEnd(cell) ? '' : undefined}
                // A group's row (rowGroup) indents the cell under its group
                // row's label, so the rows read as belonging to it. The label
                // column depends only on which columns aggregate, so it is the
                // same column on the group row and on each of its rows.
                data-group-child={
                  underGroupRow() && cell.column.id === labelColumnId()
                    ? ''
                    : undefined
                }
                // data-wrap + --wrap-lines: when a column sets meta.wrapLines
                // > 1, the cell clamps to that many lines then ellipsises (CSS
                // line-clamp); otherwise the default single-line nowrap
                // applies. No min-width here: the column's width floor
                // (getSize()) sits on its header cell alone, since a table
                // column is as wide as its widest cell — on every body cell
                // too, a resize drag restyled the whole column on each tick
                // (#1890). maxSize is the growth cap, applied as max-width
                // (docs/CELL_TYPES.md). TanStack merges its default maxSize
                // (MAX_SAFE_INTEGER) into every columnDef, so only a value
                // below that sentinel is a real cap. A pinned column
                // additionally gets sticky position + offset.
                data-wrap={cellWrapLines(cell) ? '' : undefined}
                // The row's link fills this cell behind its content (RowLink).
                data-row-link={href() ? '' : undefined}
                style={{
                  ...(cellMaxWidthPx(cell) !== undefined
                    ? { 'max-width': `${cellMaxWidthPx(cell)}px` }
                    : {}),
                  ...(cellWrapLines(cell)
                    ? { '--wrap-lines': String(cellWrapLines(cell)) }
                    : {}),
                  ...props.pinnedStyle(cell.column),
                }}
              >
                <Show when={href()}>{link => <RowLink href={link()} />}</Show>
                {/* A group row (rowGroup) shows the grouped value with its line
                  count in the first figure-free visible column (labelColumnId),
                  and a figure only in a column that aggregates; every other
                  cell is blank. The value is read from the grouped column's own
                  cell, so it reads the same whether or not that column is on
                  screen. When every visible column aggregates, the label lands
                  on one and that column's figure is drawn after it, so no
                  subtotal is lost. A grouped cell continuing the previous row's
                  value (meta.groupRows) renders nothing. */}
                {isGroup() ? (
                  cell.column.id === labelColumnId() ? (
                    <>
                      <span class={styles.groupLabel}>
                        {renderCellContent(groupedCell() ?? cell)}
                        <span
                          class={styles.groupCount}
                          data-testid="group-line-count"
                        >
                          ({props.row.subRows.length})
                        </span>
                      </span>
                      <Show when={cellAggregates(cell)}>{content()}</Show>
                    </>
                  ) : (
                    <Show when={cellAggregates(cell)}>{content()}</Show>
                  )
                ) : grouped ? (
                  <Show when={!position()?.continuesPrevious}>{content()}</Show>
                ) : (
                  content()
                )}
              </td>
            </Show>
          );
        }}
      </For>
    </tr>
  );
}
