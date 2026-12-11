import {
  createMemo,
  createEffect,
  createSignal,
  For,
  Match,
  onCleanup,
  onMount,
  Show,
  Switch,
  type JSX,
} from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import { graphqlFetch } from '../../../../api/graphql';
import { t, tPlural } from '../../../../intl';
import { displayNumber, roundedText } from '../../../../intl/numberDisplay';
import { formatCurrency } from '../../../../intl/currency';
import { Dialog, DIALOG_SCROLL } from '../../../../ui/elements/feedback/Dialog';
import {
  Alert,
  type AlertSeverity,
} from '../../../../ui/elements/feedback/Alert';
import { Popover } from '../../../../ui/elements/feedback/Popover';
import { EmptyState } from '@/ui/elements/feedback/EmptyState';
import { InsetPanel } from '@/ui/layout/InsetPanel/InsetPanel';
import { LabelledValue } from '@/ui/elements/typography/LabelledValue';
import {
  CancelButton,
  DialogCloseButton,
  DialogSaveButton,
  SaveAndNextButton,
} from '../../../../ui/elements/buttons/StandardButtons';
import { NumberField } from '../../../../ui/elements/inputs/NumberField';
import { TextField } from '../../../../ui/elements/inputs/TextField';
import { Select } from '../../../../ui/elements/selectors/Select';
import styles from './OutboundLineEditModal.module.css';
import { Stack } from '../../../../ui/layout/Stack/Stack';
import { HStack } from '../../../../ui/layout/Stack/HStack';
import {
  DataTable,
  type CardGroup,
  type Column,
} from '../../../../ui/elements/table/DataTable';
import { Table } from '../../../../ui/elements/table/Table';
import {
  getCellDefinition,
  getFlagCell,
  getNumberCell,
  isNearOrPastExpiry,
} from '../../../../ui/elements/table/tableHelpers';
import { remToPx } from '../../../../ui/utils/rem';
import { createTableConfig } from '../../../../api/createTableConfig';
import {
  AlertCircleIcon,
  AlertTriangleIcon,
  CheckIcon,
  InfoIcon,
  PauseIcon,
} from '../../../../ui/icons';
import { RowStatusBadges } from '../RowStatusBadges';
import { StatusBadge } from '@/ui/elements/feedback/StatusBadge';
import {
  DraftStockOutLines,
  ItemVariants,
  SaveOutboundItemLines,
  type DraftStockOutLinesResult,
  type ItemVariantsResult,
} from './outboundLineEdit.generated';
import { ItemSearch } from '../../../../domain/item';
import { VvmStatusSelect, type VvmStatus } from '@/domain/vvmStatus';
import {
  createFocusTarget,
  createFocusTargets,
} from '../../../../ui/utils/createFocusTarget';
import { toSaveLineInputs } from './saveLineInputs';
import { mirroredIssueValue, roundedLensValue } from './issueMirror';
import {
  availableUnits as sumAvailableUnits,
  issuedUnits as sumIssuedUnits,
  availableDoses as sumAvailableDoses,
  issuedDoses as sumIssuedDoses,
  distinctPackSizes as packSizesIn,
  autoAllocateBarReasons,
  barReasons,
  clampManualPacks,
  deriveIssueWarnings,
  distributionOutcome,
  isExpired,
  rowHasAllocatableStock,
  distributeIssue,
  fillOrderCompare,
  lensToUnits,
  packsToDoses,
  dosesToPacks,
  type AllocateUnit,
  type AllocationPreferences,
  type DistributionOutcome,
  type IssueWarning,
} from '../../../../domain/allocation';
import { outboundShipmentPreferences } from '@/store/storeContext';
import {
  activityMismatch,
  issueWarningMessages,
  shortfallTakesPlaceholder,
} from './allocationWarnings';
import { Num } from '@/ui/elements/typography/Num';
import {
  proposeIssuedBarcode,
  scanExclusions,
  batchLabelNarrowing,
  ScanNarrowedNotice,
  type BatchLabelReceiver,
  type IssueScan,
  type IssueScanReceiver,
} from '@/domain/barcode';

// The line editor (spec S4): the SINGLE surface for issuing an item — set the
// quantity to issue and distribute it across batches. The batch grid is the
// server-computed draft (draftStockOutLines: one row per batch with
// available/in-store packs + the item's existing lines pre-filled); entry in
// the Issue field auto-distributes FEFO client-side (OMS-REG-SMV-11.1 — the policy's
// client face), per-batch packs are directly editable bounded 0…available
// (OMS-REG-DIST-03.19), and quantity beyond available becomes the placeholder
// while NEW (OMS-REG-DIST-03.23/.9). Save is the item-set save
// (saveOutboundShipmentItemLines, OMS-REG-DIST-03.20): lines + placeholder in
// one call; every rejection is a non-typed GraphQL error (contract wire trap)
// surfaced in the footer.
//
// Two modes (spec S4, OMS-REG-DIST-03.31..33): 'update' (opened from a row —
// the picker locks, the clicked batch is scrolled into view + focused, and "OK
// & next" walks the parent's sorted/paginated line list via the parent-owned
// nextItem) and 'add' ("Add item", or fallen into when the walk runs out — the
// picker is active + focused, and "OK & next" reopens empty). The picker shows
// EVERY item — items already on the shipment are NOT excluded; picking one
// loads its existing allocation (the draft pre-fills existing lines).

type DraftLine =
  DraftStockOutLinesResult['draftStockOutLines']['draftLines'][number];

type ItemVariant =
  ItemVariantsResult['items']['nodes'][number]['variants'][number];

// The variant-info popover's body (spec S4 § batch grid): the item's variants
// as a compact read-only table — name · manufacturer · VVM type (vaccine
// items) — with the batch's own variant marked. The old app reuses its
// variant SELECTOR disabled; this is the same information as a plain table.
const VariantInfoTable = (props: {
  variants: ItemVariant[];
  selectedId: string;
  isVaccine: boolean;
}): JSX.Element => (
  <Show
    when={props.variants.length > 0}
    fallback={<p>{t('messages.no-item-variants')}</p>}
  >
    {/* The registry's STATIC SUB-TABLE role: a short, fixed row set inside
        another surface (this popover), where a DataTable's toolbar chrome would
        outweigh the content. The shell owns the row look; cell treatment is its
        data-attribute contract, not our own classes. */}
    <Table label={t('label.item-variant')}>
      <thead>
        <tr>
          <th data-check aria-label={t('label.selected')} />
          <th>{t('label.name')}</th>
          <th>{t('label.manufacturer')}</th>
          <Show when={props.isVaccine}>
            <th>{t('label.vvm-type')}</th>
          </Show>
        </tr>
      </thead>
      <tbody>
        <For each={props.variants}>
          {variant => {
            const selected = variant.id === props.selectedId;
            return (
              <tr aria-current={selected ? 'true' : undefined}>
                <td data-check>
                  <Show when={selected}>
                    <span
                      role="img"
                      aria-label={t('label.selected')}
                      title={t('label.selected')}
                    >
                      <CheckIcon />
                    </span>
                  </Show>
                </td>
                <td>{variant.name}</td>
                <td data-muted>{variant.manufacturer?.name ?? ''}</td>
                <Show when={props.isVaccine}>
                  <td data-muted>{variant.vvmType ?? ''}</td>
                </Show>
              </tr>
            );
          }}
        </For>
      </tbody>
    </Table>
  </Show>
);

// The batch grid presents as CARDS, not a table (the createTableConfig default
// below) — the same shape as the inbound line editor, which this now matches
// group-for-group. TWO groups, not three: `batch` is the always-shown primary
// panel carrying the issue quantity and the stock context it is judged
// against, and it is UNLABELLED — the card's own header field already reads
// "Batch", so a captioned "Batch" subheader immediately under it spent a row
// to repeat the word above it. Everything pre-filled or confirm-only collapses
// into the single "Pricing & additional info" disclosure, the former separate
// Pricing and Other groups merged. Batch is the card HEADER identity
// (meta.headerPosition), so it isn't itself a body group.
type GroupKey = 'batch' | 'pricing';
const CARD_GROUPS: CardGroup<DraftLine, GroupKey>[] = [
  {
    key: 'batch',
    panel: true,
  },
  {
    key: 'pricing',
    labelKey: 'label.pricing-additional-info',
    panel: true,
    disclosure: 'closed',
  },
];

export type LineEditItem = {
  id: string;
  /** For the locked picker's "code - name" label (ItemSearch selectedItem). */
  code: string;
  name: string;
  unitName?: string | null;
  isVaccine?: boolean;
  doses?: number;
};

// Resolve the next item to step to in UPDATE mode ("OK & next"). Owned by the
// PARENT (the list is server-paginated — the next item may be on a later
// page, and finding it advances the detail table forward): given the current
// item id and the set of items already covered THIS iteration, it returns the
// next distinct uncovered item in the parent's filtered/sorted order, or
// undefined when the list is exhausted (→ the modal drops into add mode).
export type ResolveNextItem = (
  currentId: string,
  covered: Set<string>
) => Promise<LineEditItem | undefined>;

interface OutboundLineEditModalProps {
  open: boolean;
  onClose: () => void;
  storeId: string;
  invoiceId: string;
  /** NEW shipments may create placeholders (rules.md § placeholder lines). */
  isNew: boolean;
  /**
   * The shipment's campaign (null = routine): auto-allocation fills only
   * batches of the same campaign. Manual entry is never restricted.
   */
  campaignId: string | null;
  /**
   * The item this open STARTS on (a row click) → UPDATE mode (the picker
   * locks). Omitted for "Add item" → add mode. The modal tracks its own
   * current item as the user advances with "OK & next".
   */
  initialItem?: LineEditItem;
  /**
   * The Activity the originating requisition asked this item be supplied FOR
   * (issue 595), or undefined when the shipment has no requisition, the item
   * is not on it, or the customer asked for nothing in particular. Resolved by
   * the detail view, which already holds the requisition's lines — the editor
   * only compares against it.
   */
  requestedActivity?: (
    itemId: string
  ) => { id: string; name: string } | undefined;
  /**
   * The clicked LINE id for a row-click open — the editor scrolls its batch
   * into view and focuses its packs input (OMS-REG-DIST-03.31; draft rows
   * built from existing lines keep the invoice-line id). Omitted for "Add
   * item"; a clicked placeholder row has no batch row, so the Issue field is
   * focused.
   */
  initialLineId?: string;
  /**
   * UPDATE mode "OK & next": resolve the next item to edit (parent-owned;
   * pages the detail table forward as needed). See ResolveNextItem.
   */
  nextItem: ResolveNextItem;
  /**
   * Whether the shipment's customer is itself a store (a transfer). Non-store
   * (external) customers additionally get the received-packs / difference
   * columns.
   */
  customerIsStore: boolean;
  /**
   * The shipment's currency + rate (the side panel's foreign-currency block)
   * — the FC sell-price column re-expresses each batch's pack price at this
   * rate. Code undefined while the shipment has no currency set (home
   * currency) — the column then renders blank cells.
   */
  currencyCode?: string | null;
  currencyRate: number;
  /**
   * Whether the shipment was raised from a customer requisition. Gates the
   * supplier-comment field: with no requisition there is no requested quantity
   * for a comment to explain, so the field is absent altogether
   * (OMS-REG-DIST-03.42, rules.md § supplier comment).
   */
  fromCustomerRequisition: boolean;
  /**
   * Whether the shipment is still editable (rules.md § editability). When it
   * isn't, a row opens the read-only view: issued batches only, no input, a
   * lone Close (OMS-REG-DIST-03.45/.46).
   */
  editable: boolean;
  /** A save committed — the view refetches the lines page. */
  onCommitted: () => void;
  /**
   * Opened by a scan (spec/barcode-scanning rules § Issuing by scanning) —
   * add mode, on the scan's item where the code resolved. The editor carries
   * it until its first successful save, which proposes the barcode.
   */
  scan?: IssueScan;
  /**
   * While the editor waits for an item (add mode, nothing chosen — "Add
   * item", or after Save & next), it takes a scan as its pick: the screen's
   * scan host hands the resolved scan here instead of discarding it. Called
   * with `undefined` once an item is chosen, while saving, and on close.
   */
  onScanReceiver?: (receiver: IssueScanReceiver | undefined) => void;
  /**
   * A scan arrived while this editor was open (or while the scan that opened
   * it was still being looked up) and was discarded — say so here, where the
   * user is looking, rather than behind the dialog (spec/barcode-scanning
   * rules § Issuing by scanning: "the user is told to close the
   * line editor to scan"; OMS-REG-BAC-01.141).
   */
  scanDiscarded?: boolean;
  /**
   * While it is open on an item, it takes a batch label's batch and narrows
   * its stock to it (OMS-REG-BAC-01.192). Called with `undefined` while it
   * has no item, while loading or saving, and on close.
   */
  onBatchLabelReceiver?: (receiver: BatchLabelReceiver | undefined) => void;
}

// The parent-facing wrapper: mount the editor ONLY while open. `<Show keyed>`
// tears the content down on close and rebuilds it on the next open, so each
// OPEN starts fresh. Within one open the content owns its current item
// (advancing via "OK & next" is imperative — seedItem — not a prop change).
// The keyed `when` is the OPEN identity: the initial item id when opened from
// a row, or the literal 'add' when opened from "Add item".
// The order the batch panel reads in — a decision, front to back: WHICH batch
// (expiry, VVM), in WHAT unit (pack size, doses), HOW MUCH is there
// (available), and HOW MANY am I taking (packs issued, and its unit echo).
// Location and in-store follow: context a user consults occasionally, not part
// of the choice. Available and the issued field sit beside expiry because
// those three ARE the decision — the eye should not travel past stock-on-hand
// and a location code to get from "is this the right batch?" to "how many?".
//
// Declared as the table's default column ORDER rather than by reordering the
// columns array: the array is threaded with preference-gated spreads, so its
// source order is about what renders, and this is about what reads first. The
// user's own reordering (the Columns popover) still overrides it.
const FIELD_ORDER = [
  'canAllocate',
  'batch',
  'expiryDate',
  'vvmStatus',
  'packSize',
  'dosesPerUnit',
  'availablePacks',
  'numberOfPacks',
  'unitsIssued',
  'inStorePacks',
  'location',
  'expired',
  'nearExpiry',
  'onHold',
];

export const OutboundLineEditModal = (
  props: OutboundLineEditModalProps
): JSX.Element => (
  <Show when={props.open && (props.initialItem?.id ?? 'add')} keyed>
    {_openKey => <LineEditContent {...props} />}
  </Show>
);

// Issue-entry lens (spec/stock-allocation § the allocate-in lens): units,
// packs-of-‹size›, and — for vaccine items under manage-vaccines-in-doses —
// doses (OMS-REG-SMV-11.19/.20).

// Resolve the shared distribution warnings (src/domain/allocation
// deriveIssueWarnings) to the editor's inline banner strings. The mapping —
// over-allocation surfaced (OMS-REG-SMV-11.11) and every skipped category reported
// (OMS-REG-SMV-11.7) — is the pure issueWarningMessages (unit-tested in
// ./allocationWarnings); here we only resolve its keys/params via t(), reusing
// the same ported vocabulary the bulk allocate report uses. While NEW the
// shortfall is NOT reported here — it becomes the placeholder, surfaced as the
// dedicated placeholder notice — so deriveIssueWarnings reports it only past
// NEW, where no placeholder can be created and the save issues what was
// allocated (OMS-REG-DIST-03.23, OMS-REG-SMV-11.13).
//
// Each banner carries the test id of the category it reports (e2e/TESTIDS.md
// › Distribution), so a suite can tell an over-allocation from a skip report
// without reading copy. A skip is info — allocation handled it (stock-
// allocation ui-surface § severity); over-allocation is a warning.
type IssueBanner = {
  testId: string;
  message: string;
  severity: AlertSeverity;
};
const warningMessages = (
  derived: readonly IssueWarning[],
  requestedUnits: number,
  lens: AllocateUnit,
  outcome: DistributionOutcome
): IssueBanner[] =>
  issueWarningMessages(derived, requestedUnits, lens, outcome).map(message => {
    switch (message.key) {
      case 'messages.over-allocated':
        return {
          testId: 'outbound-over-allocated-warning',
          message: t(message.key, {
            quantity: roundedText(message.quantity),
            issueQuantity: roundedText(message.issueQuantity),
          }),
          severity: 'warning',
        };
      case 'warning.cannot-create-placeholder-units':
      case 'warning.cannot-create-placeholder-packs':
      case 'warning.cannot-create-placeholder-doses':
        return {
          testId: 'outbound-shortfall-warning',
          message: t(message.key, {
            allocatedQuantity: roundedText(message.allocatedQuantity),
          }),
          severity: 'warning',
        };
      default:
        return {
          testId: `outbound-skipped-stock-warning-${message.reason}`,
          message: t(message.key),
          severity: 'info',
        };
    }
  });

// A distribution's warnings, held unresolved: the over-allocation and
// shortfall figures read in the CURRENT lens, so a lens switch re-expresses
// them in place (OMS-REG-SMV-11.45) — `switchLensTo` changes no allocation and
// raises nothing new. A manual entry's adjustment (below) is held the same
// way; any other banner is already a resolved IssueBanner.
type DistributionReport = {
  derived: readonly IssueWarning[];
  requestedUnits: number;
  outcome: DistributionOutcome;
};
// A manual per-batch entry the whole-pack clamp changed (OMS-REG-SMV-11.33),
// held as packs with the line's own rates so it too reads in the current lens:
// doses under the doses lens, otherwise packs (what the cell takes there).
type AdjustedEntry = {
  appliedPacks: number;
  requestedPacks: number;
  packSize: number;
  dosesPerUnit: number;
};
type WarningEntry = IssueBanner | DistributionReport | AdjustedEntry;
const adjustedEntryBanner = (
  entry: AdjustedEntry,
  lens: AllocateUnit
): IssueBanner => {
  const inLens = (packs: number) =>
    lens.kind === 'doses'
      ? packsToDoses(packs, entry.packSize, entry.dosesPerUnit)
      : packs;
  return {
    testId: 'outbound-adjusted-entry-warning',
    message: t('messages.over-allocated-line', {
      quantity: roundedText(inLens(entry.appliedPacks)),
      issueQuantity: roundedText(inLens(entry.requestedPacks)),
    }),
    severity: 'warning',
  };
};

const LineEditContent = (props: OutboundLineEditModalProps): JSX.Element => {
  const [item, setItem] = createSignal<LineEditItem | undefined>(
    props.initialItem
  );
  // Mode: 'update' (opened from a row — "OK & next" steps to the next item)
  // or 'add' ("Add item", or fallen into when an update walk runs out). Only
  // ever flips update → add, never back.
  const [mode, setMode] = createSignal<'add' | 'update'>(
    props.initialItem ? 'update' : 'add'
  );
  // Items already stepped through THIS iteration (since the modal opened on a
  // row), so the parent's next-item walk never offers one twice — across page
  // advances too. Seeded with each item as it loads; not reactive.
  const coveredItemIds = new Set<string>();
  // The scan this editor was opened by, until the first save consumes it —
  // a Save & next onto the next item must not learn the code against that
  // one too. Read once: the content remounts on every open (the keyed Show
  // above), so there is no later prop change to follow.
  // eslint-disable-next-line solid/reactivity
  const [scan, setScan] = createSignal<IssueScan | undefined>(props.scan);
  // The item is locked in update mode, and on a scan-opened editor once it
  // has an item — resolved by the scan, or chosen after an unknown one (.42,
  // .43: "once an item is chosen the editor locks to it").
  const itemLocked = () =>
    mode() === 'update' || (scan() !== undefined && item() !== undefined);
  // The ITEM's supplier comment: one value for the whole batch set, written
  // onto every line of the item on save. Seeded from the draft and echoed back
  // untouched — the set-save OVERWRITES the column like every other line field
  // (contract § supplier comment wire trap, OMS-REG-DIST-03.43).
  const [transferComment, setTransferComment] = createSignal('');
  // Each batch row's packs-issued field, bound per row and addressed by draft
  // row id — where a row-click open or an advance lands focus. The handle waits
  // for the row to attach, so no load gate is needed here.
  const batchFields = createFocusTargets();

  // The two named focus destinations — the add-mode item search and the Issue
  // field. Entering either state just calls focus(); the handle waits for the
  // control and defers the frame (ui/utils/createFocusTarget).
  const itemSearch = createFocusTarget();
  const issueField = createFocusTarget();

  const [draft, setDraft] = createStore<DraftLine[]>([]);
  // The item's variants — fetched by seedItem only when a draft line carries
  // an itemVariantId (the batch column's variant-info popover, spec S4 §
  // batch grid); empty for the common variant-less item.
  const [variants, setVariants] = createSignal<ItemVariant[]>([]);
  const [placeholderUnits, setPlaceholderUnits] = createSignal(0);
  const [itemIsActive, setItemIsActive] = createSignal(true);
  // Where false, a shortfall is warned about and only what's available is
  // issued, as past NEW (OMS-REG-DIST-03.53).
  const takesPlaceholder = () =>
    shortfallTakesPlaceholder(props.isNew, itemIsActive());
  const [issueValue, setIssueValue] = createSignal<number | undefined>();
  const [allocateIn, setAllocateIn] = createSignal<AllocateUnit>({
    kind: 'units',
  });
  const [loadingLines, setLoadingLines] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  const [errorMessage, setErrorMessage] = createSignal<string | undefined>();
  // Zero-allocation saves need a second confirmation (spec S4 § save).
  const [zeroConfirm, setZeroConfirm] = createSignal(false);
  // So does a zero-packs line whose VVM status changed — the set-save deletes
  // zero-pack lines, silently dropping that status change (spec S4 § save).
  const [vvmConfirm, setVvmConfirm] = createSignal(false);
  // Warnings raised by the last distribution (spec S4 § warnings).
  const [warnings, setWarnings] = createSignal<WarningEntry[]>([]);
  // Dirty gate: OK is disabled until something changed (matches the e2e
  // expectation that OK saves a real change).
  const [dirty, setDirty] = createSignal(false);

  // The header row's slot for the table's own controls (card/table view ·
  // Columns · Settings), portalled there by DataTable.controlsMount. A ref
  // SIGNAL, not a plain variable: the header renders before the table, so the
  // table must re-read this once the element attaches.
  const [tableControls, setTableControls] = createSignal<HTMLDivElement>();

  const tableConfig = createTableConfig({
    tableId: 'outbound-line-edit',
    // Cards by DEFAULT (as the inbound line editor; the stocktake one is
    // table-by-default — counting favours the dense row grid) — the
    // DataTable's showCardToggle offers the flip to a table above the compact
    // breakpoint and setConfig persists it per user (#886). Manufacturer starts
    // hidden (the old app's defaultHidden) — declared per band, since bands
    // don't share; the Columns popover restores it.
    defaultConfig: {
      base: {
        viewMode: 'card',
        columnVisibility: { manufacturer: false },
        columnOrder: FIELD_ORDER,
      },
      compact: {
        viewMode: 'card',
        columnVisibility: { manufacturer: false },
        columnOrder: FIELD_ORDER,
      },
    },
  });
  const prefs = () => outboundShipmentPreferences();

  // Seed one item's draft (server-computed: existing lines + available
  // batches + placeholder). The ONE seed path — sequential imperative fetch,
  // not a resource (issue #428's "do things sequential"): on mount (update
  // mode), on item pick (add mode), and on an "OK & next" advance.
  // `focusLineId` is the clicked batch to scroll/focus once loaded
  // (OMS-REG-DIST-03.31); omitted → the first batch row (an advance), undefined
  // row → Issue field.
  const seedItem = async (picked: LineEditItem, focusLineId?: string) => {
    setItem(picked);
    coveredItemIds.add(picked.id);
    setLoadingLines(true);
    setErrorMessage(undefined);
    setWarnings([]);
    setIssueValue(undefined);
    // Back to the units lens: the previous item's pack lens may not exist on
    // this one, and the auto-allocation below seeds through onIssueChange —
    // a stale packs-of-N lens would multiply the placeholder's units by N.
    setAllocateIn({ kind: 'units' });
    setDirty(false);
    setZeroConfirm(false);
    setVvmConfirm(false);
    const result = await graphqlFetch(DraftStockOutLines, {
      storeId: props.storeId,
      itemId: picked.id,
      invoiceId: props.invoiceId,
    });
    if (result.kind !== 'success') {
      setLoadingLines(false);
      return;
    }
    const data = result.data.draftStockOutLines;
    setItemIsActive(result.data.activeItem.totalCount > 0);
    // Display and distribution order (spec/stock-allocation § ordering,
    // OMS-REG-SMV-11.1): the shared comparator — FEFO, or VVM-priority-then-expiry
    // under the sort-by-VVM preference, matching the server-side bulk
    // allocate's ordering — with rows holding nothing allocatable sunk to
    // the bottom (OMS-REG-SMV-11.37). Snapshot the seeded allocation first: the
    // on-hold manual exception and the sinking both judge it (OMS-REG-SMV-11.35/.36).
    // Each row is DEEP-COPIED into the draft store: the store writes
    // edits into the objects it holds, and graphqlFetch hands back the same
    // parsed response when the server's answer is unchanged — so seeding the
    // raw rows would write a cancelled edit into that shared response, and the
    // next open would show it as if it were saved.
    const sorted = data.draftLines
      .map(line => structuredClone(line))
      .sort((a, b) => fillOrderCompare(a, b, allocationPrefs()));
    seededPacksById = new Map(
      sorted.map(line => [line.id, line.numberOfPacks])
    );
    seededVvmIdById = new Map(
      sorted.map(line => [line.id, line.vvmStatus?.id ?? null])
    );
    nonAllocatableIds = new Set(
      sorted.filter(line => !rowHasAllocatableStock(line)).map(line => line.id)
    );
    // A scanned batch narrows the issue to itself (.44), and the scanned
    // barcode to stock from the same box (.190); the rows they rule out sink
    // and disable with the non-allocatable ones until the user clears it.
    const excluded = scanExclusions(sorted, scan());
    setScanExcludedIds(excluded);
    const sunk = (line: DraftLine) =>
      nonAllocatableIds.has(line.id) || excluded.has(line.id);
    const ordered = [
      ...sorted.filter(line => !sunk(line)),
      ...sorted.filter(sunk),
    ];
    setDraft(reconcile(ordered, { key: 'id' }));
    // Per ITEM, so any row backed by an existing line answers for all of them.
    setTransferComment(
      sorted.find(line => line.transferComment)?.transferComment ?? ''
    );
    const placeholder = data.placeholderQuantity ?? 0;
    setPlaceholderUnits(placeholder);
    // Seed the Issue field with the item's CURRENT requested quantity —
    // issued units + placeholder, the same total the grid footer shows; 0
    // when nothing is issued (spec S4 § issue field seed). Display-only: a
    // bare setIssueValue never re-distributes, so opening an item can't
    // disturb a hand-tuned per-batch spread. (The lens was just reset to
    // units, so the unit sum is the right shape.)
    const seededIssuedUnits = sorted.reduce(
      (sum, line) => sum + line.numberOfPacks * line.packSize,
      0
    );
    setIssueValue(seededIssuedUnits + placeholder);
    // The variant-info popover's data — only when some batch actually carries
    // a variant (most items have none; no read for them). Fire-and-forget,
    // unlike the draft fetch above: nothing below depends on it, so the focus
    // landing and the auto-allocation never wait on this second round-trip.
    // The item guard drops a response that lands after a switch away.
    setVariants([]);
    if (sorted.some(line => line.itemVariantId)) {
      void graphqlFetch(ItemVariants, {
        storeId: props.storeId,
        itemId: picked.id,
      }).then(variantsResult => {
        if (variantsResult.kind === 'success' && item()?.id === picked.id)
          setVariants(variantsResult.data.items.nodes[0]?.variants ?? []);
      });
    }
    // Land ready to type (OMS-REG-DIST-03.31). Update mode: the clicked batch's packs
    // input (draft rows from existing lines keep the invoice-line id), or the
    // first row on an advance (nothing was clicked). A clicked PLACEHOLDER row
    // has no batch row of its own — its line id is absent from the draft, so
    // the id must be MATCHED, not merely present — and an add-mode pick has no
    // clicked row at all: both land on the Issue field.
    const rowId = () => {
      if (mode() !== 'update') return undefined;
      if (focusLineId == null) return sorted[0]?.id;
      return sorted.some(line => line.id === focusLineId)
        ? focusLineId
        : undefined;
    };
    // A scan that narrowed to its batch lands on that batch's packs, as the
    // old app does.
    const scannedRow = () =>
      excluded.size > 0
        ? sorted.find(line => !excluded.has(line.id))?.id
        : undefined;
    const focusRow = rowId() ?? scannedRow();
    if (focusRow) batchFields.focus(focusRow);
    else issueField.focus();
    setLoadingLines(false);

    // Auto-allocate on open (OMS-REG-DIST-03.26): a NEW shipment's *pure*
    // placeholder — an item carrying a requested quantity with nothing yet
    // allocated — is distributed against available stock the moment the editor
    // opens, the same FEFO run the Issue field performs (seeded with the
    // requested quantity), leaving the placeholder holding any remainder. A
    // notice shows only if stock was actually placed. Requisition-sourced and
    // manual-shortfall placeholders carry a quantity; master-list placeholders
    // are zero, so this no-ops for them. An item with stock already allocated
    // is left untouched.
    const allocatedPacks = sorted.reduce(
      (sum, line) => sum + line.numberOfPacks,
      0
    );
    if (takesPlaceholder() && placeholder > 0 && allocatedPacks === 0) {
      onIssueChange(placeholder);
      const placed = draft.reduce((sum, line) => sum + line.numberOfPacks, 0);
      if (placed > 0)
        setWarnings(prev => [
          {
            testId: 'outbound-auto-allocated-notice',
            message: t('messages.auto-allocated-lines'),
            severity: 'warning',
          },
          ...prev,
        ]);
    }

    // Old-app lens-default parity (its OutboundLineEdit Allocation.tsx): a
    // vaccine under manage-vaccines-in-doses opens in doses, so a number typed
    // as doses isn't issued as that many units (OMS-REG-DIST-03.47). Otherwise
    // an item with exactly ONE distinct pack size opens in packs-of-that-size —
    // with the store's pack-to-one preference every batch is pack size 1, so
    // this reads "packs of 1" rather than the item's unit. Applied AFTER
    // auto-allocation so the distribution ran in units; the switch only
    // re-expresses the seeded quantity, so nothing moves.
    const sizes = distinctPackSizes();
    const onlySize = sizes.length === 1 ? sizes[0] : undefined;
    if (prefs().manageVaccinesInDoses && picked.isVaccine)
      switchLensTo({ kind: 'doses', dosesPerUnit: picked.doses ?? 1 });
    else if (onlySize) switchLensTo({ kind: 'packs', size: onlySize });
  };

  // Back to the item-search state — add mode with no item picked. Reached by
  // "OK & next" in add mode, or when an update walk runs out of items.
  const backToSearch = () => {
    setMode('add');
    // Moving on to another item leaves the scan behind — it named this one.
    setScan(undefined);
    setItem(undefined);
    setDraft(reconcile([], { key: 'id' }));
    setPlaceholderUnits(0);
    setIssueValue(undefined);
    setWarnings([]);
    setErrorMessage(undefined);
    setDirty(false);
    setZeroConfirm(false);
    setVvmConfirm(false);
    setLoadingLines(false);
    itemSearch.focus();
  };

  onMount(() => {
    const opening = props.initialItem ?? props.scan?.item;
    if (opening) void seedItem(opening, props.initialLineId);
    else itemSearch.focus();
  });

  // A scan while waiting for an item picks it, as the scan that opened the
  // editor would have (spec/barcode-scanning rules § Issuing by scanning):
  // locked where the code resolved, else the no-match warning over the
  // still-choosable picker. The scan is then this editor's to propose.
  const receiveScan: IssueScanReceiver = next => {
    setScan(next);
    if (next.item) void seedItem(next.item);
    else itemSearch.focus();
  };
  createEffect(() => {
    const waiting = mode() === 'add' && item() === undefined && !saving();
    props.onScanReceiver?.(waiting ? receiveScan : undefined);
  });
  onCleanup(() => props.onScanReceiver?.(undefined));

  // A batch label scanned while the editor is open on an item narrows its
  // stock to that batch, replacing any batch a scan narrowed to (.192). The
  // rows are not re-fetched or reordered — the user may already be entering
  // quantities — only disabled or re-enabled in place; a quantity entered
  // since the editor opened moves onto the label's batch.
  const receiveBatchLabel: BatchLabelReceiver = batch => {
    const { excluded, redistribute } = batchLabelNarrowing(
      draft,
      seededPacksById,
      { batch, code: scan()?.code }
    );
    setScanExcludedIds(excluded);
    if (redistribute)
      distribute(lensToUnits(issueValue() ?? null, allocateIn()) ?? 0);
    const row =
      excluded.size > 0
        ? draft.find(line => !excluded.has(line.id))?.id
        : undefined;
    if (row) batchFields.focus(row);
  };
  createEffect(() => {
    const ready = item() !== undefined && !saving() && !loadingLines();
    props.onBatchLabelReceiver?.(ready ? receiveBatchLabel : undefined);
  });
  onCleanup(() => props.onBatchLabelReceiver?.(undefined));

  // The shared barred-batch policy (spec/stock-allocation § barred batches,
  // OMS-REG-SMV-11.4–.6/.26/.31), fed outbound's resolved preferences — the module owns no
  // preference fetch.
  const allocationPrefs = (): AllocationPreferences => ({
    expiredStockPreventIssue: prefs().expiredStockPreventIssue,
    expiredStockIssueThreshold: prefs().expiredStockIssueThreshold,
    manageVvmStatusForStock: prefs().manageVvmStatusForStock,
    sortByVvmStatusThenExpiry: prefs().sortByVvmStatusThenExpiry,
    issueCampaignId: props.campaignId,
  });
  // TWO bar rules (rules.md § barred batches): the pref-gated ISSUE bar
  // (manual entry disabled, row dimmed — OMS-REG-SMV-11.26/.31) vs the stricter,
  // unconditional AUTO bar (expired / unusable-VVM stock is never
  // auto-allocated, preference or not — OMS-REG-SMV-11.4–.6/.28).
  //
  // The manual bar's on-hold exception and the sunk non-allocatable rows
  // (OMS-REG-SMV-11.35/.36/.37) judge the allocation AS SEEDED at editor open — plain
  // (non-reactive) snapshots set by seedItem, so zeroing a held row mid-edit
  // doesn't lock it and rows don't reorder underneath the user.
  let seededPacksById = new Map<string, number>();
  // Each row's VVM status AS SEEDED — the save guard warns when a zero-packs
  // row's status differs from this (its change won't survive the set-save).
  let seededVvmIdById = new Map<string, string | null>();
  let nonAllocatableIds = new Set<string>();
  // The rows a scan rules out (.44, .190): unlike the non-allocatable ones
  // they may hold stock, so distribution must skip them too. A signal, since
  // a batch label can narrow the open editor's rows in place (.192).
  const [scanExcludedIds, setScanExcludedIds] = createSignal(new Set<string>());
  const isBarred = (line: DraftLine): boolean =>
    barReasons(
      {
        stockLineOnHold: line.stockLineOnHold,
        location: line.location,
        vvmStatus: line.vvmStatus,
        expiryDate: line.expiryDate,
        availablePacks: line.availablePacks,
        numberOfPacks: seededPacksById.get(line.id) ?? 0,
        isVaccineItem: item()?.isVaccine ?? true,
      },
      allocationPrefs()
    ).length > 0;
  // Nothing to allocate OR adjust here — sunk to the bottom, disabled
  // (OMS-REG-SMV-11.37), like the manual bar.
  const isNonAllocatable = (line: DraftLine): boolean =>
    nonAllocatableIds.has(line.id) || scanExcludedIds().has(line.id);
  const rowDisabled = (line: DraftLine): boolean =>
    isBarred(line) || isNonAllocatable(line);
  // What a scan's narrowing left on offer (.210): the one batch left, where
  // it left one, and whether it left nothing — Show all clears it.
  const scanNarrowing = () => {
    const excluded = scanExcludedIds();
    if (excluded.size === 0) return undefined;
    const left = draft.filter(line => !excluded.has(line.id));
    const batches = new Set(left.map(line => line.batch ?? ''));
    const [only] = batches;
    return {
      batch: batches.size === 1 && only ? only : undefined,
      nothingLeft: left.length === 0,
    };
  };
  const inputsDisabled = (line: DraftLine): boolean =>
    !props.editable || rowDisabled(line);
  // Calendar-expired batch (D112) — the card's error tone + Expired badge.
  // Display-only; the bar predicates own the preference/threshold logic.
  const lineExpired = (line: DraftLine): boolean =>
    !!line.expiryDate && isExpired(line.expiryDate);
  // Inside the shared near-expiry window but not yet expired — the "Near
  // expiry" badge tier.
  const lineNearExpiry = (line: DraftLine): boolean =>
    !!line.expiryDate &&
    !lineExpired(line) &&
    isNearOrPastExpiry(line.expiryDate);
  const lineHeld = (line: DraftLine): boolean =>
    line.stockLineOnHold || !!line.location?.onHold;
  // NO status colour on this grid's rows or cards (2026-08-21, D111 revised).
  // It carried three background tints — expired red, held amber, allocated
  // (packs issued) green — and, on cards, a toned batch code; all are gone.
  //
  // Two reasons. The tints were the redundant channel by construction: every
  // fact they showed is stated in words in the same row — the Expired / Near
  // expiry / On hold badges beside the batch code, the On-hold column, the
  // red-and-bold Expiry-date cell, and the issued figures for "allocated" —
  // so removing them costs no information, while a grid washed three colours
  // spent its whole at-a-glance channel on facts already legible. And a toned
  // card title recoloured an IDENTIFIER: a batch code reading in an error
  // colour says the code is wrong, not the stock it names (Ling, 2026-08-19,
  // extended here from expiry to hold — the "On hold" chip sits immediately
  // beside the code, exactly as the "Expired" chip does).
  //
  // The one colour left is the disabled grey on a barred row (rowState at the
  // DataTable below). Outbound's one remaining status tint is the detail
  // table's teal unfinished-work marking, which answers a question this grid
  // does not ask ("which lines are still unissued?").
  //
  // NB this narrows D111 and D112 (a red identity title on an expired card) —
  // both divergence records carry the matching edit (spec/PROCESS.md).
  const lineAutoBarReasons = (line: DraftLine) =>
    autoAllocateBarReasons(line, allocationPrefs());
  // Auto-allocation skips this batch for its campaign — badged so the missing
  // tick has a visible reason (the Campaign/program column sits far right).
  const lineOtherCampaign = (line: DraftLine): boolean =>
    lineAutoBarReasons(line).includes('other-campaign');
  // The tick column's predicate ("will be used in auto-allocation"): auto-
  // fillable AND, under the packs lens, of the selected pack size (the old
  // app's canAutoAllocate contract).
  const willAutoAllocate = (line: DraftLine): boolean => {
    if (line.availablePacks <= 0) return false;
    if (scanExcludedIds().has(line.id)) return false;
    if (lineAutoBarReasons(line).length > 0) return false;
    const lens = allocateIn();
    return lens.kind !== 'packs' || line.packSize === lens.size;
  };

  // Available = allocatable units, EXCLUDING on-hold batches (old-app parity;
  // the shared helper skips on-hold stock/location — kdd/allocation). On-hold
  // rows still render in the grid, disabled.
  const availableUnits = createMemo(() => sumAvailableUnits(draft));

  // A fresh array whenever the draft's SHAPE changes (rows added on load /
  // cleared on item switch). The DataTable/TanStack memoises its row model on
  // the `data` reference, so passing the store proxy directly (whose reference
  // survives an in-place `reconcile`) leaves the grid stuck on its initial
  // empty build. Spreading tracks the array's shape, not each row's nested
  // fields, so per-pack edits still mutate in place without rebuilding the grid
  // (no remount / focus loss — kdd/solid-reactivity-pitfalls).
  // The read-only view lists only the batches this shipment issued.
  const draftRows = createMemo(() =>
    props.editable ? [...draft] : draft.filter(line => line.numberOfPacks > 0)
  );
  const issuedUnits = createMemo(() => sumIssuedUnits(draft));

  // The requisition asked for this item to be supplied for a particular
  // Activity (issue 595). Issuing stock held for anything else — another
  // campaign, or nothing at all — is ALLOWED: the warning informs, it never
  // gates the save, which is why it sits with the advisory banners and not in
  // the footer's message slot. Derived rather than pushed into `warnings`,
  // since it must answer to every allocation — a typed pack count as much as
  // an auto-distribution.
  const activityMismatchBanner = createMemo(() => {
    const currentItem = item();
    return activityMismatch(
      draft,
      currentItem && props.requestedActivity?.(currentItem.id)
    );
  });
  const distinctPackSizes = createMemo(() => packSizesIn(draftRows()));

  const unitName = () => item()?.unitName ?? t('label.unit');

  // The DOSES lens re-expresses the batch grid's stock columns (old-app
  // parity — its dosesView column variants): In store / Available / issued
  // switch to dose quantities, the helper column flips to packs, and
  // Doses-per-unit context appears.
  const dosesView = () => allocateIn().kind === 'doses';
  // Per-batch doses ⇔ packs uses the LINE's own pack size / doses-per-unit (a
  // variant may override the item's), so the grid converts row by row via the
  // shared domain helpers (packsToDoses / dosesToPacks).
  const packsInLens = (line: DraftLine, packs: number) =>
    dosesView() ? packsToDoses(packs, line.packSize, line.dosesPerUnit) : packs;
  const inStoreFigure = (line: DraftLine) =>
    packsInLens(line, line.inStorePacks);
  const availableFigure = (line: DraftLine) =>
    line.stockLineOnHold || line.location?.onHold
      ? 0
      : packsInLens(line, line.availablePacks);

  // The placeholder and the requested total it falls short of, as the footer
  // and the placeholder notice both read them: doses under the doses lens
  // (old-app parity — "Total doses"; #2067), units under the units and packs
  // lenses. One memo, so the two can't drift apart. The doses placeholder
  // rounds as the Issue field does: 301 doses leaves 20.333333333 units,
  // which would read back as 60.999999999 doses.
  const placeholderFigures = createMemo(() => {
    const placeholder = placeholderUnits();
    if (!dosesView())
      return { placeholder, total: issuedUnits() + placeholder };
    const placeholderDoses = roundedLensValue(placeholder, allocateIn());
    return {
      placeholder: placeholderDoses,
      total: sumIssuedDoses(draft) + placeholderDoses,
    };
  });

  // The banners as shown: a distribution's report resolved in the current lens.
  const banners = createMemo(() =>
    warnings().flatMap(entry =>
      'derived' in entry
        ? warningMessages(
            entry.derived,
            entry.requestedUnits,
            allocateIn(),
            entry.outcome
          )
        : 'appliedPacks' in entry
          ? [adjustedEntryBanner(entry, allocateIn())]
          : [entry]
    )
  );

  // Whether the advisory stack above the grid has anything to show — one
  // place for the stack's members, so an advisory added to the stack can't be
  // left out of the gate that renders it. It reads banners(), not warnings():
  // a distribution with nothing to report still leaves its entry in
  // warnings(), and resolves to no banner.
  const hasAdvisories = createMemo(
    () =>
      !!scanNarrowing() ||
      placeholderUnits() > 0 ||
      !!activityMismatchBanner() ||
      banners().length > 0
  );

  // The <Select> value string for the current allocate-in lens. Capture the
  // lens in a local so TS narrows the discriminated union without a cast (a
  // bare second allocateIn() call is not narrowed).
  const allocateInValue = () => {
    const lens = allocateIn();
    if (lens.kind === 'units') return 'units';
    if (lens.kind === 'doses') return 'doses';
    return `packs-${lens.size}`;
  };

  // Switch the display lens WITHOUT redistributing: re-express the current
  // Issue quantity in the new unit — the units equivalent is preserved and
  // nothing redistributes (spec S4 § issue field seed; re-running distribution
  // here would silently rewrite a seeded or hand-tuned allocation on a mere
  // display-unit switch). Shared by the lens <Select> and the on-open default.
  const switchLensTo = (next: AllocateUnit) => {
    const previous = allocateIn();
    setAllocateIn(next);
    const v = issueValue();
    if (v == null) return;
    const units = lensToUnits(v, previous) ?? 0;
    setIssueValue(roundedLensValue(units, next));
  };

  // FEFO auto-distribution across the grid (spec S4 issue field): the shared
  // routine fills usable batches oldest-expiry-first in whole packs
  // (src/domain/allocation distributeIssue — OMS-REG-SMV-11.1/.9–.11's client face); the
  // shortfall becomes the placeholder (NEW only; past NEW it is a warning
  // banner instead), and each condition raises its warning banner.
  const distribute = (units: number) => {
    const lens = allocateIn();
    const result = distributeIssue(
      draft.map(line => ({
        id: line.id,
        packSize: line.packSize,
        // Not a reported skip — staying out of the other batches is what
        // the scan asked for.
        availablePacks: scanExcludedIds().has(line.id)
          ? 0
          : line.availablePacks,
        barred: lineAutoBarReasons(line),
      })),
      units,
      // The packs lens fills only batches of the selected size (OMS-REG-SMV-11.21).
      lens.kind === 'packs' ? { requiredPackSize: lens.size } : undefined
    );
    for (let index = 0; index < draft.length; index++) {
      const packs = result.packsById.get(draft[index]!.id) ?? 0;
      setDraft(index, 'numberOfPacks', packs);
    }
    setPlaceholderUnits(takesPlaceholder() ? result.shortfallUnits : 0);
    // Structured per-category + over-allocation warnings from the shared policy
    // (OMS-REG-SMV-11.7/.11). While NEW the shortfall is surfaced separately as
    // the placeholder notice; past NEW it has no placeholder to land in, so it
    // is reported here instead (OMS-REG-SMV-11.13).
    setWarnings([
      {
        derived: deriveIssueWarnings(result, {
          reportShortfall: !takesPlaceholder(),
        }),
        requestedUnits: units,
        outcome: distributionOutcome(result, allocationPrefs()),
      },
    ]);
    setDirty(true);
    // The allocation just changed — any earlier zero-allocation / unsaved-VVM
    // confirmation no longer applies (spec S4 § save; it must be re-earned
    // against the current quantity, e.g. after raising it back above zero).
    setZeroConfirm(false);
    setVvmConfirm(false);
    return result;
  };

  // NumberField hands us a committed number (already numeric-only and clamped
  // to min 0 — negatives and non-numeric input never reach here) or undefined
  // when the field is cleared.
  const onIssueChange = (value: number | undefined) => {
    setIssueValue(value);
    const units = lensToUnits(value ?? null, allocateIn()) ?? 0;
    // Clearing (or blanking) the Issue field distributes 0 — resetting every
    // batch's packs and the placeholder, not leaving the last distribution
    // behind.
    const result = distribute(units);
    // Past NEW a shortfall has no placeholder to hold it, so — as the old app
    // does — the Issue field drops to what was allocated, beside the shortfall
    // warning. Written inside onChange, so NumberField keeps the typed text
    // until blur and only then shows this figure (never mid-typing). The drop
    // can land on the value already held — the line holding everything
    // available — so the field declares `parentAnswersSynchronously`.
    if (!takesPlaceholder() && result.shortfallUnits > 0)
      setIssueValue(
        roundedLensValue(units - result.shortfallUnits, allocateIn())
      );
  };

  // The Issue field mirrors a manual per-batch edit (OMS-REG-SMV-11.24/.25,
  // OMS-REG-DIST-03.40): the grid's new total — issued + placeholder, the
  // same requested total the seed shows (D61) — in the current lens. A bare
  // setIssueValue never re-distributes.
  const syncIssueValue = () =>
    setIssueValue(
      mirroredIssueValue(issuedUnits(), placeholderUnits(), allocateIn())
    );

  // Direct per-batch edit (OMS-REG-DIST-03.19/OMS-REG-SMV-11.15–.18): whole packs — a
  // fractional entry rounds UP, an entry beyond availability clamps DOWN to the
  // whole-pack floor (rules.md § whole-pack arithmetic). An adjusted entry is
  // reported (OMS-REG-SMV-11.33), and any earlier distribution banners are REPLACED —
  // they describe an allocation this edit just changed.
  const setPacks = (id: string, value: number | null) => {
    const index = draft.findIndex(line => line.id === id);
    if (index < 0) return;
    const line = draft[index]!;
    // Under the doses lens the cell's entry IS doses (the old app's issue()
    // with AllocateInType.Doses): convert through the line's doses-per-unit
    // before the shared whole-pack clamp, and report any adjustment in the
    // entered doses too.
    const inDoses = dosesView();
    const requestedPacks =
      inDoses && value != null
        ? dosesToPacks(value, line.packSize, line.dosesPerUnit)
        : value;
    const applied = clampManualPacks(requestedPacks, line.availablePacks);
    setDraft(index, 'numberOfPacks', applied);
    syncIssueValue();
    const appliedQuantity = inDoses
      ? packsToDoses(applied, line.packSize, line.dosesPerUnit)
      : applied;
    setWarnings(
      requestedPacks != null && appliedQuantity !== value
        ? [
            {
              appliedPacks: applied,
              requestedPacks,
              packSize: line.packSize,
              dosesPerUnit: line.dosesPerUnit,
            },
          ]
        : []
    );
    setDirty(true);
    // As in distribute() — a direct per-batch edit also invalidates a stale
    // zero-allocation / unsaved-VVM confirmation.
    setZeroConfirm(false);
    setVvmConfirm(false);
  };

  // The received count (OMS-REG-DIST-03.21): the packs the destination
  // reported for this batch row — blank (null) until recorded, clearable back
  // to blank. The Difference column derives from it in place; nothing
  // re-distributes.
  const setReceived = (id: string, value: number | null) => {
    const index = draft.findIndex(line => line.id === id);
    if (index < 0) return;
    setDraft(index, 'receivedNumberOfPacks', value);
    setDirty(true);
  };

  // VVM status per batch (spec S4 § batch grid): the save writes the picked
  // status onto the BATCH itself — the stock line, with a status-log entry —
  // not just this shipment line (contract § issuing lines). An UNUSABLE pick
  // zeroes the row's issued packs (unusable stock is never issued —
  // stock-allocation § barred batches); the live bar then disables the row,
  // as in the old app.
  const setVvmStatus = (id: string, status: VvmStatus | null) => {
    const index = draft.findIndex(line => line.id === id);
    if (index < 0) return;
    // A copy, not the picker's own option: the store merges a later choice
    // into the object it holds, which would change the option list.
    setDraft(
      index,
      'vvmStatus',
      status
        ? {
            id: status.id,
            description: status.description,
            unusable: status.unusable,
            priority: status.priority,
          }
        : null
    );
    if (status?.unusable) {
      // The forced zero is a per-batch packs change like any other — the
      // Issue field mirrors it (OMS-REG-SMV-11.24/.25, OMS-REG-DIST-03.40).
      setDraft(index, 'numberOfPacks', 0);
      syncIssueValue();
    }
    setDirty(true);
    // As in distribute()/setPacks() — the confirmations are re-earned against
    // the changed draft.
    setZeroConfirm(false);
    setVvmConfirm(false);
  };

  const save = async (): Promise<boolean> => {
    const current = item();
    if (!current) return false;
    setSaving(true);
    setErrorMessage(undefined);
    const result = await graphqlFetch(
      SaveOutboundItemLines,
      {
        storeId: props.storeId,
        input: {
          invoiceId: props.invoiceId,
          itemId: current.id,
          // The full set, zeros included — the item-set save replaces the
          // item's lines (zero packs removes an existing line), and the
          // explicit placeholder quantity creates/updates/deletes the
          // placeholder to match (OMS-REG-DIST-03.20). Received counts and
          // variance reasons are echoed through (see ./saveLineInputs).
          lines: toSaveLineInputs(draft, transferComment()),
          placeholderQuantity: placeholderUnits(),
          // The scanned barcode (.139): the server records it on the lines;
          // it's proposed for the item once they've saved.
          ...(scan()?.code ? { barcode: scan()?.code } : {}),
        },
      },
      // Wire trap (contract § issuing lines): saveOutboundShipmentItemLines
      // has NO typed errors — everything arrives as a plain GraphQL error.
      { returnGraphqlErrors: true }
    );
    setSaving(false);
    if (result.kind === 'graphqlError') {
      setErrorMessage(t('error.cant-save'));
      return false;
    }
    if (result.kind !== 'success') return false;
    props.onCommitted();
    // The lines are saved whatever this does (proposeIssuedBarcode).
    void proposeIssuedBarcode(props.storeId, scan(), current.id);
    // The scan is spent: it named this item only.
    setScan(undefined);
    return true;
  };

  // Save guards (spec S4 § save), in the old app's precedence: a zero-packs
  // line whose VVM status changed warns FIRST — the set-save deletes
  // zero-pack lines, so that status change is silently dropped (a second Save
  // proceeds without it). The zero-allocation confirmation applies only when
  // no such VVM change is pending.
  const vvmChangeOnZeroPacksLine = () =>
    draft.some(
      line =>
        line.numberOfPacks === 0 &&
        (line.vvmStatus?.id ?? null) !== (seededVvmIdById.get(line.id) ?? null)
    );
  const confirmThen = (proceed: () => void) => {
    if (vvmChangeOnZeroPacksLine()) {
      if (!vvmConfirm()) {
        setVvmConfirm(true);
        return;
      }
    } else if (
      issuedUnits() === 0 &&
      placeholderUnits() === 0 &&
      !zeroConfirm()
    ) {
      setZeroConfirm(true);
      return;
    }
    proceed();
  };

  const onOk = () =>
    confirmThen(() => {
      void save().then(ok => {
        if (ok) props.onClose();
      });
    });

  // OK & next (spec S4, OMS-REG-DIST-03.32): save, then continue rapid entry —
  // never a dead end (matching the stocktake / inbound editors, so never
  // disabled):
  // - UPDATE mode: ask the parent for the next item in its sorted/paginated
  //   order (the covered set guards repeats) and seed it in place; when the
  //   walk is exhausted, drop into add mode (empty, picker focused). An
  //   unchanged item pages on WITHOUT a redundant save (outbound gates saves
  //   on a real change).
  // - ADD mode: reopen empty for rapid entry of the next item.
  // A failed save aborts the advance with the editor unchanged.
  // A walk advance in flight: gates the button (a double-click must not
  // start two concurrent walks — overlapping page advances and covered-set
  // writes) and survives in the button's loading face. `disposed` stops the
  // tail of an advance whose modal was closed mid-walk (the parent's walk
  // also aborts its own paging via its `aborted` dep).
  const [advancing, setAdvancing] = createSignal(false);
  let disposed = false;
  onCleanup(() => (disposed = true));
  const advance = async (currentId: string) => {
    if (advancing()) return;
    setAdvancing(true);
    try {
      const next = await props.nextItem(currentId, coveredItemIds);
      if (disposed) return;
      if (next) await seedItem(next);
      else backToSearch(); // exhausted → add mode
    } finally {
      setAdvancing(false);
    }
  };
  const onOkNext = () => {
    if (advancing()) return;
    const current = item();
    // Nothing changed → no redundant save (outbound gates saves on a real
    // change): update mode pages on, add mode just returns to the picker.
    if (current && !dirty()) {
      if (mode() === 'update') void advance(current.id);
      else backToSearch();
      return;
    }
    confirmThen(() => {
      void (async () => {
        if (!(await save())) return;
        if (mode() === 'add' || !current) {
          backToSearch();
          return;
        }
        await advance(current.id);
      })();
    });
  };

  const updateMode = () => mode() === 'update';

  // Working-size latch (#771): open small in add mode (just the search), grow
  // ONCE when the first item is picked, and never shrink back — clearing the
  // item or "OK & next" returning to the search keeps the working size, so the
  // add loop doesn't pulse. Update mode opens straight at the working size.
  const workingSize = createMemo<boolean>(
    prev => prev || updateMode() || item() !== undefined,
    false
  );

  const columns = (): Column<DraftLine, never, GroupKey>[] => [
    {
      // "Will be used in auto-allocation": the AUTO-fillable predicate
      // (unconditional expired/VVM exclusion + pack-size match under the
      // packs lens) — matches the old app's canAutoAllocate CheckCell;
      // hovering the tick shows the reason. Issue-barred rows are
      // additionally dimmed (rowState).
      //
      // Derived cells (this tick, {unit} issued, Difference) compute from the
      // draft store IN the cell render, never via a column accessor: TanStack
      // caches accessor values per row-model build, and per-batch edits
      // mutate rows in place without a rebuild — an accessor-computed cell
      // freezes at its first value.
      c: { id: 'canAllocate' },
      // getSize() is a min-width floor (auto layout) — without this the
      // header-less tick column gets the default and reads as a gap. Authored
      // in rem like the shared column config, converted for TanStack.
      size: remToPx(2.25),
      header: () => '',
      // Blank in the grid, but NAMED in the Columns popover (the old app's
      // header-string / empty-Header split). On a CARD it's a header badge, not
      // a body field: a bare marker with no label of its own.
      meta: {
        headerPosition: 'badge',
        textLabel: () => t('description.used-in-auto-allocation'),
      },
      cell: info => (
        <Show when={props.editable && willAutoAllocate(info.row.original)}>
          <Popover
            // Two renderings, one per view (DataTable.module.css § flag
            // cells): the bare check in the grid, a green StatusBadge chip
            // on a card — else this tick and the On-hold flag would read as
            // the same anonymous check there.
            trigger={
              <>
                <span data-flag>
                  <CheckIcon />
                </span>
                <span data-flag-chip>
                  <StatusBadge
                    label={t('description.used-in-auto-allocation')}
                    tone="success"
                    icon={<CheckIcon />}
                  />
                </span>
              </>
            }
            triggerLabel={t('description.used-in-auto-allocation')}
            openOnHover
            placement="top"
          >
            <p>{t('description.used-in-auto-allocation')}</p>
          </Popover>
        </Show>
      ),
    },
    {
      c: { key: 'batch' },
      header: () => t('label.batch'),
      // The card's identity field, captioned "Batch" — a header field is
      // unlabelled by default, so opt the label in. Structural (the card
      // identity), so keep it out of the Columns popover. Read-only here, unlike
      // the inbound editor's typed batch code: an outbound line issues from an
      // EXISTING stock batch, so the code is the batch's, not the user's.
      //
      // The meta rides as getCellDefinition's second argument, NOT a sibling
      // `meta:` key — the spread returns its own `meta` and would overwrite one
      // declared beside it (which is exactly how this card lost its header).
      ...getCellDefinition('batch', {
        headerPosition: 'primary',
        showLabel: true,
        hideFromColumnSettings: true,
      }),
      // Room for the batch value AND its status chips by default; still
      // user-resizable in both directions (no cap).
      size: remToPx(13),
      // A batch backed by an ITEM VARIANT carries an info marker beside its
      // name — click reveals the item's variants with this batch's marked
      // (spec S4 § batch grid), matching the old app's variant-info icon.
      // The row-status badges follow (Expired / Near expiry / On hold —
      // ui-standards § table interaction, D111/D112): word chips in table
      // view; cards hide them ([data-row-badges]) and carry the states as
      // their after-the-title chips instead. A batch on an auto-created
      // variant, which only holds a barcode, has no marker: the variant list
      // leaves it out (decisions/2026-09-30_barcodes.md, Option 6).
      cell: info => {
        const line = info.row.original;
        return (
          <span class={styles.batchCell}>
            {line.batch ?? '—'}
            <Show
              when={
                variants().some(variant => variant.id === line.itemVariantId) &&
                line.itemVariantId
              }
            >
              {variantId => (
                <Popover
                  trigger={<InfoIcon />}
                  triggerLabel={t('label.item-variant')}
                  triggerClass={styles.variantInfoTrigger}
                  class={styles.variantPanel}
                >
                  <VariantInfoTable
                    variants={variants()}
                    selectedId={variantId()}
                    isVaccine={!!item()?.isVaccine}
                  />
                </Popover>
              )}
            </Show>
            <RowStatusBadges
              expired={lineExpired(line)}
              nearExpiry={lineNearExpiry(line)}
              held={lineHeld(line)}
              otherCampaign={
                lineOtherCampaign(line)
                  ? `${t('label.activity')}: ${line.campaign?.name ?? t('label.none')}`
                  : undefined
              }
            />
          </span>
        );
      },
    },
    {
      c: { key: 'expiryDate' },
      header: () => t('label.expiry-date'),
      cardGroup: 'batch',
      ...getCellDefinition('expiryDate'),
    },
    // Vaccine items only, under either VVM preference (spec § S4 batch grid;
    // only vaccine stock carries a VVM status). An EDITABLE status picker —
    // unlike the prescriptions editor's read-only text — disabled on the same
    // rows as the Packs-issued cell; the value lives in the draft store, read
    // in the cell render (an accessor-computed cell freezes on in-place store
    // edits — see the canAllocate note above).
    ...(item()?.isVaccine &&
    (prefs().manageVvmStatusForStock || prefs().sortByVvmStatusThenExpiry)
      ? [
          {
            c: { id: 'vvmStatus' },
            header: () => t('label.vvm-status'),
            cardGroup: 'batch',
            // An editable picker, so wider than the read-only vvmStatus preset.
            size: remToPx(10.625),
            cell: info => {
              const line = info.row.original;
              return (
                <VvmStatusSelect
                  label={t('label.vvm-status')}
                  hideLabel
                  size="small"
                  disabled={inputsDisabled(line)}
                  value={line.vvmStatus?.id}
                  onChange={status => setVvmStatus(line.id, status)}
                />
              );
            },
          } satisfies Column<DraftLine, never, GroupKey>,
        ]
      : []),
    // Program and Campaign — two independent fields on the batch, so two
    // read-only columns: one combined column would hide the program on a batch
    // carrying both.
    {
      c: {
        accessor: line => line.program?.name ?? '',
        id: 'program',
      },
      header: () => t('label.program'),
      cardGroup: 'pricing',
      ...getCellDefinition('program'),
    },
    {
      c: {
        accessor: line => line.campaign?.name ?? '',
        id: 'activity',
      },
      header: () => t('label.activity'),
      cardGroup: 'pricing',
      ...getCellDefinition('activity'),
    },
    {
      c: { accessor: line => line.location?.code ?? '', id: 'location' },
      header: () => t('label.location'),
      cardGroup: 'batch',
      ...getCellDefinition('location'),
    },
    ...(prefs().allowTrackingOfStockByDonor
      ? [
          {
            c: {
              accessor: (line: DraftLine) => line.donor?.name ?? '',
              id: 'donor',
            },
            header: () => t('label.donor'),
            cardGroup: 'pricing',
            // The `donor` preset (shortText, 8rem floor, uncapped so it still
            // grows into slack). NOT `manufacturer`: that is the `text` SINK
            // (18.75rem), and a sink with no content is the worst thing to put
            // in a table — this column is usually EMPTY, so it absorbed the
            // modal's slack and pushed the editable Packs-issued columns off
            // the inline-start edge.
            ...getCellDefinition('donor'),
          } satisfies Column<DraftLine, never, GroupKey>,
        ]
      : []),
    {
      c: {
        accessor: line => line.manufacturer?.name ?? '',
        id: 'manufacturer',
      },
      header: () => t('label.manufacturer'),
      cardGroup: 'pricing',
      ...getCellDefinition('manufacturer'),
    },
    {
      c: { key: 'sellPricePerPack' },
      header: () => t('label.pack-sell-price'),
      cardGroup: 'pricing',
      ...getCellDefinition('sellPricePerPack'),
    },
    // Foreign-currency pack price (old-app parity): external customers under
    // the issue-in-foreign-currency store preference — the home price
    // re-expressed at the shipment's currency rate (the side panel's
    // foreign-currency block), formatted in that currency. Blank while the
    // shipment has no currency set. Static per row, so an accessor is safe.
    ...(!props.customerIsStore && prefs().issueInForeignCurrency
      ? [
          {
            c: {
              accessor: (line: DraftLine) =>
                line.sellPricePerPack / (props.currencyRate || 1),
              id: 'foreignCurrencySellPricePerPack',
            },
            header: () => t('label.fc-sell-price'),
            cardGroup: 'pricing',
            meta: { align: 'right' },
            cell: info =>
              props.currencyCode
                ? formatCurrency(info.getValue<number>(), props.currencyCode)
                : '',
            size: remToPx(9),
          } satisfies Column<DraftLine, never, GroupKey>,
        ]
      : []),
    {
      c: { key: 'packSize' },
      header: () => t('label.pack-size'),
      cardGroup: 'batch',
      ...getCellDefinition('packSize'),
    },
    // Doses-per-unit context, under the DOSES lens only (the old app's
    // includeColumn: dosesView — the preference alone previously showed it
    // for non-vaccine items too). The header names the unit.
    ...(dosesView()
      ? [
          {
            c: { key: 'dosesPerUnit' },
            header: () => t('label.doses-per-unit-name', { unit: unitName() }),
            cardGroup: 'batch',
            ...getCellDefinition('dosesPerUnit'),
          } satisfies Column<DraftLine, never, GroupKey>,
        ]
      : []),
    {
      // In-store stock — re-expressed in doses under the doses lens (old-app
      // parity). The cell reads the row, not info.getValue(): TanStack caches
      // each row's accessor value by column id for as long as the row model
      // lives, and a lens flip rebuilds the columns but not the rows — so a
      // cached value would keep the previous lens's figure under the new
      // header (#2067).
      c: { accessor: inStoreFigure, id: 'inStorePacks' },
      header: () =>
        dosesView() ? t('label.in-store-doses') : t('label.in-store'),
      cardGroup: 'batch',
      ...getNumberCell(),
      cell: info => (
        <Num value={displayNumber(inStoreFigure(info.row.original))} />
      ),
      // No CELL_DEF key — "In store (doses)" is the binding constraint.
      size: remToPx(7),
    },
    {
      // Allocatable stock — an ON-HOLD batch (stock line or location) shows 0
      // (old-app parity: nothing here may be issued); doses under the doses
      // lens. Read from the row for the reason In store is.
      c: { accessor: availableFigure, id: 'availablePacks' },
      header: () =>
        dosesView()
          ? t('label.available-doses')
          : t('label.available-in-packs'),
      cardGroup: 'batch',
      ...getCellDefinition('availablePacks'),
      cell: info => (
        <Num value={displayNumber(availableFigure(info.row.original))} />
      ),
    },
    {
      // Packs issued from this batch (OMS-REG-DIST-03.19), bounded 0…available —
      // shown and ENTERED in doses under the doses lens (old-app parity;
      // setPacks converts through the line's doses-per-unit).
      c: { key: 'numberOfPacks' },
      header: () =>
        dosesView() ? t('label.doses-issued') : t('label.pack-quantity-issued'),
      cardGroup: 'batch',
      // The preset's width + right alignment; the editable cell overrides its
      // renderer below. "Pack quantity issued" needs more than the key's width.
      ...getCellDefinition('numberOfPacks'),
      size: remToPx(8),
      cell: info => {
        const line = info.row.original;
        const label = dosesView()
          ? t('label.doses-issued')
          : t('label.pack-quantity-issued');
        return (
          <NumberField
            ref={batchFields.ref(line.id)}
            label={label}
            hideLabel
            size="small"
            min={0}
            max={
              dosesView()
                ? packsToDoses(
                    line.availablePacks,
                    line.packSize,
                    line.dosesPerUnit
                  )
                : line.availablePacks
            }
            decimalLimit={2}
            disabled={inputsDisabled(line)}
            value={
              (dosesView()
                ? packsToDoses(
                    line.numberOfPacks,
                    line.packSize,
                    line.dosesPerUnit
                  )
                : line.numberOfPacks) || undefined
            }
            onChange={value => setPacks(line.id, value ?? null)}
          />
        );
      },
    },
    {
      c: { id: 'unitsIssued' },
      // "Vials issued" — the unit pluralised as a category (old-app parity).
      // Under the doses lens the helpful counterpart flips to PACKS issued.
      header: () =>
        dosesView()
          ? t('label.pack-quantity-issued')
          : t('label.units-issued', { unit: unitName() }),
      cardGroup: 'batch',
      meta: { align: 'right' },
      // No CELL_DEF key — the "{unit} issued" header is the binding constraint.
      size: remToPx(8),
      cell: info => {
        const line = info.row.original;
        return (
          <>
            <Num
              value={
                dosesView()
                  ? line.numberOfPacks
                  : line.numberOfPacks * line.packSize
              }
            />
          </>
        );
      },
    },
    // Received count + derived difference (OMS-REG-DIST-03.21) — non-store
    // customers only (a transfer's counts mirror back from the receiving side).
    // Blank until the destination's count is recorded; disabled on the same
    // rows the Packs-issued cell is.
    ...(props.customerIsStore
      ? []
      : [
          {
            c: { key: 'receivedNumberOfPacks' },
            header: () => t('label.packs-received'),
            cardGroup: 'pricing',
            ...getCellDefinition('receivedNumberOfPacks'),
            cell: info => {
              const line = info.row.original;
              return (
                <NumberField
                  label={t('label.packs-received')}
                  hideLabel
                  size="small"
                  min={0}
                  decimalLimit={2}
                  disabled={inputsDisabled(line)}
                  value={line.receivedNumberOfPacks ?? undefined}
                  onChange={value => setReceived(line.id, value ?? null)}
                />
              );
            },
          } satisfies Column<DraftLine, never, GroupKey>,
          {
            c: { id: 'difference' },
            header: () => t('label.difference'),
            cardGroup: 'pricing',
            ...getCellDefinition('difference'),
            cell: info => {
              const line = info.row.original;
              return (
                <>
                  {/* Displayed to 2 dp (the old app's number-cell default) —
                      the raw subtraction carries float dust (2.34 − 3). */}
                  {line.receivedNumberOfPacks == null ? (
                    ''
                  ) : (
                    <Num
                      value={line.receivedNumberOfPacks - line.numberOfPacks}
                    />
                  )}
                </>
              );
            },
          } satisfies Column<DraftLine, never, GroupKey>,
        ]),
    {
      // Volume this batch's issue occupies (old-app parity): volume-per-pack
      // × packs issued. Computed in the CELL render — numberOfPacks mutates
      // in place (see the canAllocate note above).
      c: { id: 'volume' },
      header: () => t('label.volume'),
      cardGroup: 'pricing',
      meta: { align: 'right' },
      // No CELL_DEF key — the "Volume (m³)" header is the binding constraint.
      size: remToPx(6),
      cell: info => {
        const line = info.row.original;
        return (
          <>
            <Num
              value={(line.volumePerPack ?? 0) * line.numberOfPacks}
              volume
            />
          </>
        );
      },
    },
    {
      // On-hold flag (the stock line or its location) — the row is already
      // disabled and its Available shows 0; the check names WHY (old-app
      // parity).
      c: {
        accessor: line => line.stockLineOnHold || !!line.location?.onHold,
        id: 'onHold',
      },
      header: () => t('label.on-hold'),
      // A row-level status flag — the card's badge slot, like the inbound
      // editor's own status badge. It stays a real table column here (D111:
      // the editor keeps its On-hold column, old-app parity; the detail table
      // has none) but is NOT user-hideable: `columnVisibility` is one axis
      // across both views (CARD_TABLE_MODEL § pitfalls), so switching the
      // column off in table view — a reasonable thing to want, the badge
      // beside the batch code says the same thing there — would also strip
      // this chip from the CARDS, where the badge cluster is hidden and the
      // chip is the only worded hold indicator left now that the amber tint
      // is gone. Same reasoning as the detail table's Batch column.
      //
      // The flag is enough on its own: DataTable resolves a structural column
      // to VISIBLE whatever the persisted config says, so an `onHold: false`
      // carried over from when this column WAS hideable cannot strand the chip
      // (resolveColumnVisibility in columnTypes.ts) — nothing to write here.
      ...getFlagCell(
        t('label.on-hold'),
        { headerPosition: 'badge', hideFromColumnSettings: true },
        'warning',
        () => <PauseIcon />
      ),
    },
    {
      // Expired flag, CARD-ONLY (D112): the grid already reddens the Expiry
      // date cell under its header, but a card buries that in the body — the
      // chip puts the word after the card title.
      c: { accessor: lineExpired, id: 'expired' },
      header: () => t('label.expired'),
      ...getFlagCell(
        t('label.expired'),
        {
          headerPosition: 'badge',
          hideOnTable: true,
          hideFromColumnSettings: true,
        },
        'error',
        () => <AlertCircleIcon />
      ),
    },
    {
      // Near-expiry flag, CARD-ONLY (D112's lower tier) — the companion to the
      // chip above. The table's red "Near expiry" badge beside the batch code
      // carries the tier; the card hides that cluster, so without this chip the
      // tier would reach a card as the reddened Expiry-date field ALONE — colour
      // with no word (styling principle 9 / WCAG 1.4.1), and indistinguishable
      // at a glance from the expired tier. Tiered, never both: the predicate
      // excludes an already-expired batch.
      c: { accessor: lineNearExpiry, id: 'nearExpiry' },
      header: () => t('label.near-expiry'),
      ...getFlagCell(
        t('label.near-expiry'),
        {
          headerPosition: 'badge',
          hideOnTable: true,
          hideFromColumnSettings: true,
        },
        'error',
        () => <AlertTriangleIcon />
      ),
    },
    {
      // Other-campaign flag, CARD-ONLY — the companion to the table's "Not for
      // this activity" badge beside the batch code, which cards hide.
      c: { accessor: lineOtherCampaign, id: 'otherCampaign' },
      header: () => t('label.not-for-this-activity'),
      ...getFlagCell(
        t('label.not-for-this-activity'),
        {
          headerPosition: 'badge',
          hideOnTable: true,
          hideFromColumnSettings: true,
        },
        undefined,
        () => <InfoIcon />
      ),
    },
  ];

  return (
    <Dialog
      open
      onClose={props.onClose}
      dismissable={!saving()}
      size={workingSize() ? 'full' : 'auto'}
      // `full`, not `large`: this line table is 20 columns wide, so there is
      // no card width that fits it. #771's "~900px if the tables fit" does
      // NOT fit here — narrowing only pushes columns out of view, and the
      // empty space it was filed against is VERTICAL, which the workbench's
      // 60-80vh height band already answers. Recorded as a deliberate
      // deviation from the 900px modal standard in the DESIGN_STANDARDS
      // ledger.
      //
      // widthRem sizes the PRE-PICK state only (it is inert at `full`): a
      // command-palette-shaped card at the standard create-modal width (the
      // CreateStocktake/CreateInternalOrder family), with a body tall enough to
      // OWN the open suggestions list — the search takes initial focus and the
      // combobox opens on focus, so the list is this state's resting face, and
      // without the reserved height it would dangle past the card onto the
      // scrim. The popup itself matches its trigger's width. The reserved
      // height is likewise dropped once the latch flips — the body flexes to
      // fill the tall box instead.
      widthRem={44}
      minBodyHeightRem={28}
      testId="add-item-modal"
      // The heading stays the dialog's accessible name but paints nothing: as a
      // visible row it spent ~2.5rem of a modal whose working area is the batch
      // grid, restating a mode the header panel and footer buttons already carry.
      // The sibling line editors already read this way — requisitions and
      // internal orders hide theirs too, and inbound's / stocktakes' title slot
      // is the item selector itself, so none of them paints a text heading (#872).
      title={
        !props.editable
          ? t('heading.view-line')
          : updateMode()
            ? t('heading.edit-line')
            : t('button.add-item')
      }
      titleHidden
      actionsLead={
        // The footer's message slot, sharing the buttons' row rather than
        // spending one of its own. It carries everything that GATES the save,
        // pinned beside the button it blocks — a rejection first, then the two
        // press-again confirmations — and falls back to the consequence of
        // Save (the running total and any placeholder) when nothing is in the
        // way (#872). Advisories don't belong here: they inform rather than
        // block, so they sit in the work area with the cards they describe.
        <Switch
          fallback={
            <Show when={item()}>
              <HStack gap="md">
                {/* In doses under the doses lens, units otherwise — see
                  placeholderFigures. */}
                <span data-testid="outbound-unallocated-units">
                  {t('label.unallocated')}:{' '}
                  <Num value={placeholderFigures().placeholder} />
                </span>
                <span data-testid="outbound-total-units">
                  {dosesView()
                    ? t('label.total-doses')
                    : t('label.total-units')}
                  : <Num value={placeholderFigures().total} />
                </span>
              </HStack>
            </Show>
          }
        >
          <Match when={errorMessage()}>
            {message => <Alert severity="error">{message()}</Alert>}
          </Match>
          {/* A zero-packs line's VVM change won't survive the save — its own
              distinct confirmation, taking precedence over the zero-allocation
              one (spec S4 § save). */}
          <Match when={vvmConfirm()}>
            <Alert severity="warning">
              {t('messages.unsaved-outbound-vvm-status-press-save')}
            </Alert>
          </Match>
          {/* Zero-allocation second confirmation (spec S4 § save). */}
          <Match when={zeroConfirm()}>
            <Alert severity="info">
              {t('messages.confirm-zero-quantity-press-save')}
            </Alert>
          </Match>
        </Switch>
      }
      actions={
        <Show
          when={props.editable}
          fallback={
            <DialogCloseButton
              data-testid="dialog-button-cancel"
              onClick={props.onClose}
            />
          }
        >
          <CancelButton
            data-testid="dialog-button-cancel"
            onClick={props.onClose}
          />
          <DialogSaveButton
            data-testid="dialog-button-ok"
            disabled={!item() || !dirty()}
            loading={saving()}
            onClick={onOk}
          />
          {/* Save & next (spec S4 § footer button matrix) — never disabled,
              like the stocktake / inbound editors:
               · add mode    — HIDDEN until the item carries a NON-ZERO
                 quantity (seeded from an existing allocation, or entered);
                 then saves any change + returns to the picker to add
                 another. A zero quantity keeps it hidden.
               · update mode — SHOWN throughout; saves any change, then
                 advances the parent-owned walk, or drops into add mode once
                 it is exhausted.
              Save stays visible-but-disabled as the always-discoverable
              confirm. */}
          <Show
            when={
              mode() === 'update'
                ? item()
                : item() && issuedUnits() + placeholderUnits() > 0
            }
          >
            <SaveAndNextButton
              data-testid="dialog-button-next-and-ok"
              // loadingLines too (the stocktake editor's busy()), and the
              // walk itself (advancing): the page-through is a fetch, so the
              // button must not accept clicks while one is in flight.
              loading={saving() || loadingLines() || advancing()}
              onClick={onOkNext}
            />
          </Show>
        </Show>
      }
    >
      {/* The header row (spec S4, D76): Item picker · Issue + Allocate-in ·
          Available · placeholder notice on ONE wrapping flex row — each piece
          drops to its own row as space runs out (see the module CSS). The
          registry's inset grouping panel holds them, so the cluster reads as one
          thing the modal acts on rather than four controls loose against the
          panel (#872). In the full-screen sheet the panel is the dialog's
          heading strip instead (`dialogHeader`, #246): the title is hidden,
          so this cluster stands where the stocktake editor's picker does. */}
      <InsetPanel class={styles.headerPanel} dialogHeader>
        <div class={styles.headerRow}>
          {/* The shared server-searched item lookup (spec S4 — the registry's
            async catalogue-lookup; no client-side cached cap), locked in
            update mode. `selectedItem` labels the current value when it isn't
            in the search's own paginated results (a row-click open / walk
            advance). Clearing (×) returns to the empty search state — like an
            add-mode item switch, unsaved edits are discarded (OMS-REG-DIST-03.33). */}
          <div class={styles.itemField}>
            <ItemSearch
              label={t('label.item')}
              storeId={props.storeId}
              includeHiddenWithStock
              includeInactiveWithStock
              disabled={itemLocked() || saving()}
              focusTarget={itemSearch}
              value={item()?.id}
              selectedItem={item()}
              placeholder={t('placeholder.enter-an-item-code-or-name')}
              onSelect={option => {
                if (option)
                  void seedItem({
                    id: option.id,
                    code: option.code,
                    name: option.name,
                    unitName: option.unitName,
                    isVaccine: option.isVaccine,
                    doses: option.doses,
                  });
                else backToSearch();
              }}
            />
          </div>
          <Show when={item()}>
            {/* Issue + Allocate-in wrap as a unit. Both controls at the default
              height — NumberField's "small" (2.25rem) and Select's "sm"
              (1.75rem — the Pagination scale) don't align with each other. */}
            <div class={styles.issueGroup}>
              {/* onIssueChange answers in place, and past New its answer can
                  be the figure the field already holds (an over-request where
                  the line holds everything available) — which the field could
                  not tell from no answer, so it is told (NumberField's
                  contract). */}
              <NumberField
                label={t('label.issue')}
                min={0}
                parentAnswersSynchronously
                data-testid="issue-quantity-input"
                ref={issueField.ref}
                value={issueValue()}
                disabled={saving() || !props.editable}
                onChange={onIssueChange}
              />
              <Select
                label={t('label.units')}
                testId="allocate-in-select"
                value={allocateInValue()}
                disabled={!props.editable}
                options={[
                  { value: 'units', label: unitName() },
                  // The doses lens (OMS-REG-SMV-11.19/.20): vaccine items under the
                  // manage-vaccines-in-doses preference only.
                  ...(prefs().manageVaccinesInDoses && item()?.isVaccine
                    ? [{ value: 'doses', label: t('label.doses') }]
                    : []),
                  ...distinctPackSizes().map(size => ({
                    value: `packs-${size}`,
                    label: t('label.packs-of-pack-size', {
                      packSize: roundedText(size),
                    }),
                  })),
                ]}
                onValueChange={value => {
                  const next: AllocateUnit =
                    value === 'units'
                      ? { kind: 'units' }
                      : value === 'doses'
                        ? { kind: 'doses', dosesPerUnit: item()?.doses ?? 1 }
                        : { kind: 'packs', size: Number(value.slice(6)) };
                  switchLensTo(next);
                }}
              />
            </div>
            {/* Available follows the two inputs, as the figure they're judged
              against rather than a preamble to them — set off by a hairline and
              presented as a labelled value so its label reads exactly like
              Issue's and Units' (the registry's read-only labelled value at
              variant="field": read-only reads from the ABSENCE of an input box,
              never from a different label treatment). #872, Ling's mockup. */}
            <Show when={props.editable}>
              <div class={styles.availableStat}>
                <LabelledValue label={t('label.available')} variant="field">
                  {/* The value takes an input's height so this label lands on the
                    same line as Issue's and Units': a labelled value is shorter
                    than a labelled input, and the row's end-alignment would
                    otherwise drop its label below theirs. */}
                  <span class={styles.availableValue}>
                    {/* Under the doses lens: doses, with the units behind them
                      (old-app parity — "Available: 99,968 doses (9,997
                      vials)", whole numbers both; #2067). */}
                    <Show
                      when={dosesView()}
                      fallback={
                        <>
                          <Num value={availableUnits()} /> {unitName()}
                        </>
                      }
                    >
                      {t('label.available-doses-with-units', {
                        doseCount: roundedText(sumAvailableDoses(draft), 0),
                        unitCount: roundedText(Math.round(availableUnits()), 0),
                        unitName: unitName(),
                      })}
                    </Show>
                  </span>
                </LabelledValue>
              </div>
            </Show>
            {/* The supplier comment (spec S4) — this store's reason for
                sending a different quantity than the customer asked for.
                Labelled plain "Comment" here: this store IS the supplier, so
                "Supplier comment" reads ambiguously on this side (issue #629);
                the receiving store sees it as "Supplier comment". It follows
                Available because it explains the gap between that figure and
                what was requested. ONE field for the ITEM, not per batch: the
                save writes it onto every line of the item, so its batches can
                never disagree about the reason (OMS-REG-DIST-03.41). Absent
                without a customer requisition — there is no requested quantity
                for it to explain (OMS-REG-DIST-03.42). */}
            <Show when={props.fromCustomerRequisition}>
              <div class={styles.supplierCommentField}>
                <TextField
                  label={t('label.comment')}
                  data-testid="supplier-comment-input"
                  value={transferComment()}
                  disabled={!props.editable || saving()}
                  onInput={e => {
                    setTransferComment(e.currentTarget.value);
                    setDirty(true);
                  }}
                />
              </div>
            </Show>
          </Show>
          {/* The table's own controls (card/table view · Columns · Settings),
              lifted onto this row by DataTable's controlsMount — they sat in a
              toolbar of their own a few pixels above the cards, spending a
              whole row of a modal whose scarce axis is vertical. Docked at the
              row's inline end by its own auto margin, so it holds that edge
              however the pieces before it wrap, and empty
              (invisible) until an item is picked, since the table only exists
              then. */}
          <div ref={setTableControls} class={styles.headerTableControls} />
        </div>
      </InsetPanel>

      <Show when={props.scanDiscarded}>
        <Alert severity="warning" testId="scan-discarded">
          {t('messages.close-line-editor-to-scan')}
        </Alert>
      </Show>

      {/* The grid + footer + banners keep their own item gate — the header
          row above renders its picker item-less in add mode. Before a pick, a
          centred prompt says what the empty body is waiting for (as the
          stocktake editor's, #884) rather than leaving the modal blank. */}
      <Show
        when={item()}
        fallback={
          <Stack gap="sm">
            {/* A scan that resolved no item (.43): say so, then wait for the
                pick like any add-mode open. */}
            <Show when={scan() && !scan()?.item}>
              <Alert severity="warning" testId="scan-no-matching-item">
                {t('error.no-matching-item')}
              </Alert>
            </Show>
            <EmptyState
              graphic={false}
              message={t('messages.select-item-to-issue')}
            />
          </Stack>
        }
      >
        {/* ADVISORY messages — they inform, they don't gate the save. Pinned
            above the batch grid, so they stay in view however many batches
            the item has (issue #885); on a screen too short to pin them they
            scroll away with the body instead (.workArea). Anything that gates
            Save (a rejection, the zero-allocation and VVM confirmations) is in
            the footer's message slot instead, pinned beside the button it
            blocks. Gated as a whole so an empty stack spends no gap over the
            grid. */}
        <Show when={hasAdvisories()}>
          <Stack gap="sm">
            {/* A scan narrowed the batches: say so, and let the user clear it
                (.211) — the rows it ruled out sink and disable. It explains
                what the grid no longer offers, so it stays with the other
                advisories rather than scrolling away with the cards. */}
            <Show when={scanNarrowing()}>
              {narrowing => (
                <ScanNarrowedNotice
                  batch={narrowing().batch}
                  nothingLeft={narrowing().nothingLeft}
                  onShowAll={() => setScanExcludedIds(new Set<string>())}
                />
              )}
            </Show>

            {/* The shortfall that became a placeholder — a consequence of the
                Issue entry, so it reads with the batches it failed to fill,
                not up in the header row where it reflowed the inputs as the
                user typed. In the footer's figures, doses under the doses
                lens (old-app parity). */}
            <Show when={placeholderUnits() > 0}>
              <Alert severity="info" testId="outbound-placeholder-notice">
                {t(
                  dosesView()
                    ? 'messages.placeholder-allocated-doses'
                    : 'messages.placeholder-allocated-units',
                  {
                    requestedQuantity: roundedText(placeholderFigures().total),
                    placeholderQuantity: roundedText(
                      placeholderFigures().placeholder
                    ),
                  }
                )}
              </Alert>
            </Show>

            {/* Issuing stock that is not held for the Activity the customer
                asked for — advisory only (issue 595). */}
            <Show when={activityMismatchBanner()}>
              {mismatch => (
                <Alert
                  severity="warning"
                  testId="outbound-activity-mismatch-warning"
                >
                  {tPlural(
                    'messages.issued-stock-not-for-activity',
                    mismatch().batches,
                    {
                      count: mismatch().batches,
                      activity: mismatch().activity,
                    }
                  )}
                </Alert>
              )}
            </Show>

            {/* Stacked warning banners (spec S4 § warnings). */}
            <For each={banners()}>
              {banner => (
                <Alert severity={banner.severity} testId={banner.testId}>
                  {banner.message}
                </Alert>
              )}
            </For>
          </Stack>
        </Show>

        {/* The working area: the batch grid scrolls here, under the pinned
            advisories (the table lays out at content height — DataTable's
            `fitContent` — instead of owning a scroll box of its own). */}
        {/* DIALOG_SCROLL: this is the editor's OWN scroll box between the
            dialog body and its main table, so in the full-screen sheet the
            Dialog widens it to the sheet edges the way it widens its own
            scroll region — otherwise the grid's edge-to-edge bleed would be
            clipped here, hiding the first and last columns (the chain rule on
            DialogProps.size, #246). */}
        <div class={styles.workArea} {...DIALOG_SCROLL}>
          {/* Batch grid: one row per available batch, FEFO-ordered; barred rows
              disabled (OMS-REG-SMV-11.26/.31). */}
          <div class={styles.batchGrid}>
            <DataTable
              dialogTable
              columns={columns()}
              rows={draftRows()}
              rowKey={line => line.id}
              loading={loadingLines()}
              cardGroups={CARD_GROUPS}
              showCardToggle
              showFullScreen={false}
              // The controls ride the header row instead of a toolbar of their
              // own a few pixels above the cards — a whole row of a modal whose
              // scarce axis is vertical. With nothing else to put in it, the
              // table's toolbar row then doesn't render at all.
              controlsMount={tableControls()}
              // Lay out at content height so THIS modal's scroll area (the work
              // area around us) scrolls the cards, under the pinned advisories.
              // Card view only — see the prop.
              fitContent
              // The ONE row colour this grid spends: the disabled grey on a
              // barred or non-allocatable batch (OMS-REG-SMV-11.26/.31/.37). Its former
              // status tints — expired red, held amber, allocated green — are
              // gone (2026-08-21, D111 revised); the badges beside each batch
              // code, the On-hold column, the reddened Expiry-date cell and
              // the issued figures carry every one of those facts in words.
              rowState={line => (rowDisabled(line) ? 'disabled' : undefined)}
              emptyMessage={t('messages.no-stock-available')}
              config={tableConfig.config()}
              setConfig={tableConfig.setConfig}
              configIsDefault={tableConfig.isConfigDefault()}
              onSaveGlobalDefault={
                tableConfig.offerGlobalDefault()
                  ? tableConfig.saveGlobalTableConfig
                  : undefined
              }
              saveGlobalDefaultReason={tableConfig.globalDefaultReason()}
            />
          </div>
        </div>
      </Show>
    </Dialog>
  );
};
