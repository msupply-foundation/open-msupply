import {
  createResource,
  createSignal,
  createMemo,
  createEffect,
  on,
  Show,
  Suspense,
  type Component,
} from 'solid-js';
import { createStore } from 'solid-js/store';
import { useNavigate, useParams } from '@solidjs/router';
import { graphqlFetch } from '../../../api/graphql';
import { gated, notFound } from '../../../api/gated';
import { t } from '../../../intl';
import { Page } from '../../../ui/layout/Page/Page';
import { Header } from '../../../ui/layout/Header/Header';
import { Breadcrumb } from '../../../ui/layout/Header/Breadcrumb';
import { HeaderButtons } from '../../../ui/layout/Header/HeaderButtons';
import { ContentFooter } from '../../../ui/layout/ContentFooter/ContentFooter';
import { ContentFooterActions } from '../../../ui/layout/ContentFooter/ContentFooterActions';
import { ContentFooterMessage } from '../../../ui/layout/ContentFooter/ContentFooterMessage';
import { createArrivalFlash } from '../../../ui/utils/createArrivalFlash';
import { ContentContainer } from '../../../ui/layout/ContentContainer/ContentContainer';
import { Stack } from '../../../ui/layout/Stack/Stack';
import { FormColumns } from '../../../ui/layout/Form/FormColumns';
import { FormColumn } from '../../../ui/layout/Form/FormColumn';
import { FormSection } from '../../../ui/layout/Form/FormSection';
import { FormRow } from '../../../ui/layout/Form/FormRow';
import {
  Tabs,
  TabList,
  TabPanel,
  type TabDef,
} from '../../../ui/elements/tabs/Tabs';
import { Button } from '../../../ui/elements/buttons/Button';
import { createAction, createAddAction } from '../../../ui/utils/keyActions';
import { ALT_R } from '../../../ui/utils/shortcuts';
import { Spinner } from '../../../ui/elements/feedback/Spinner';
import { Alert } from '../../../ui/elements/feedback/Alert';
import { ConfirmDialog } from '../../../ui/elements/feedback/ConfirmDialog';
import { TextField } from '../../../ui/elements/inputs/TextField';
import { NumberField } from '../../../ui/elements/inputs/NumberField';
import { CurrencyField } from '../../../ui/elements/inputs/CurrencyField';
import { DateField } from '../../../ui/elements/inputs/DateField';
import { Checkbox } from '../../../ui/elements/inputs/Checkbox';
import { IdentityHeader } from '../../../ui/layout/IdentityHeader/IdentityHeader';
import { LabelledValue } from '../../../ui/elements/typography/LabelledValue';
import { RecordLink } from '../../../ui/elements/typography/RecordLink';
import {
  StockIcon,
  BarIcon,
  SaveIcon,
  XCircleIcon,
  CheckCircleIcon,
} from '../../../ui/icons';
import { LocationVolumeSelect } from '../../../domain/location';
import { NameSearch } from '../../../domain/name';
import { ActivitySelect, ProgramSelect } from '@/domain/campaign';
import { ActivityLogPanel } from '../../../domain/activityLog';
import { createConfirmOnLeave } from '@/domain/confirmOnLeave';
import {
  barcodeFieldFill,
  createScanControl,
  proposeBarcode,
  ScanFieldButton,
  ScanNotice,
  scanFieldHelper,
} from '../../../domain/barcode';
import { stockPreferences, hasPermission } from '../../../store/storeContext';
import { runUpdateStockLine } from '../stockApi';
import { totalVolume } from '../stockCalc';
import { todayCalendarDate } from '../../../intl/calendarDate';
import { fetchStockLocations, locationsForItem } from '../stockLocations';
import { NotFoundNotice } from '../../../ui/elements/feedback/NotFoundNotice';
import {
  StockLineById,
  type StockLineDetailFragment,
  type StockLineByIdResult,
  type StockLineVvmLogFragment,
} from './stockLine.generated';
import { buildPatch, invalidLocation, seedEdit, type Edit } from './stockEdit';
import { LedgerPanel } from './LedgerPanel';
import { VvmHistoryPanel } from './VvmHistoryPanel';
import { AdjustModal } from './AdjustModal';
import { RepackModal } from './RepackModal';
import { VvmStatusEntryModal } from './VvmStatusEntryModal';
import { Num } from '../../../ui/elements/typography/Num';

// The stock-line detail view (spec/stock S2). Inspect one line, edit its
// attributes (buffered locally, committed on an explicit Save with a pre-save
// confirmation; leaving while dirty prompts to discard), and launch the
// quantity-changing flows (adjust S4, repack S5). Quantities + pack size are
// read-only everywhere here (spec/stock rules). Tabs: Details · VVM history
// (vaccine + preference) · Log (shared activity-log surface) · Ledger.

// The fetched detail node — the StockLineDetail fragment plus its VVM history
// (the byId query selects vvmStatusLogs). A superset of
// StockLineDetailFragment, so it passes straight to the adjust/repack/VVM
// modals that take the fragment.
type Line = StockLineByIdResult['stockLines']['nodes'][number];

const StockLineDetailView: Component = () => {
  const params = useParams<{ storeId: string; stockLineId: string }>();
  const navigate = useNavigate();
  const prefs = () => stockPreferences();

  const [activeTab, setActiveTab] = createSignal('details');
  const [edit, setEdit] = createStore<Edit>({
    costPricePerPack: 0,
    sellPricePerPack: 0,
    batch: '',
    barcode: '',
    manufactureDate: null,
    expiryDate: null,
    onHold: false,
    location: null,
    volumePerPack: 0,
    manufacturer: null,
    donorId: null,
    donorName: null,
    campaignId: null,
    programId: null,
  });
  const [seededId, setSeededId] = createSignal<string>();
  const [saving, setSaving] = createSignal(false);
  const [saveError, setSaveError] = createSignal<string | undefined>();
  const [confirmSaveOpen, setConfirmSaveOpen] = createSignal(false);
  const [adjustOpen, setAdjustOpen] = createSignal(false);
  const [repackOpen, setRepackOpen] = createSignal(false);
  // A full repack's new line, offered once the repack modal has closed (spec
  // OMS-REG-SMV-08.21, .28).
  const [repackedToLineId, setRepackedToLineId] = createSignal<string>();
  const [vvmEntry, setVvmEntry] = createSignal<
    { entry?: StockLineVvmLogFragment } | undefined
  >();

  // The Details form's fields and Save need the stock-edit permission, which
  // the server checks on every save (spec/stock rules § permissions). Without
  // it the fields are disabled and Save is disabled with this reason
  // (ui-standards/validation § permission gating). The read-only notice above
  // the form waits on its wording being settled (#2340).
  const editReason = () =>
    hasPermission('STOCK_LINE_MUTATE')
      ? undefined
      : t('messages.edit-stock-not-allowed');
  const readOnly = () => editReason() !== undefined;

  // Scanning into the Barcode field (spec/stock S2; barcode-scanning rules §
  // Setting a code on a stock line): a scan fills the code, batch and expiry
  // into the draft, which saves like any other edit. With a hardware scanner
  // the whole screen listens (OMS-REG-BAC-01.137) and the scan never also
  // types into the focused field; with a camera the field's button takes one
  // (.138). Not behind one of this screen's dialogs, where the scan would
  // land in a form the user cannot see (.134).
  const scanner = createScanControl({
    owner: 'stock-line',
    mode: 'field',
    disabled: () =>
      readOnly() ||
      saving() ||
      confirmSaveOpen() ||
      leaveGuard.open() ||
      adjustOpen() ||
      repackOpen() ||
      vvmEntry() !== undefined,
    onScan: scan => setEdit(barcodeFieldFill(scan)),
  });

  // Fetch the line (there is no single-record query — filter stockLines by id).
  // A stocktake-LEVEL save writes back via mutate (no refetch); adjust/repack
  // refetch to refresh quantities without touching the editable draft.
  const [data, { mutate, refetch }] = createResource(
    () => ({ storeId: params.storeId, stockLineId: params.stockLineId }),
    async v => {
      const result = await graphqlFetch(StockLineById, {
        storeId: v.storeId,
        id: { equalTo: v.stockLineId },
      });
      // A failed read resolves undefined (the global error modal's case); an
      // id that is no line of this store's resolves null — the not-found
      // notice (api/gated.ts › notFound, #1746).
      if (result.kind !== 'success') return undefined;
      return result.data.stockLines.nodes[0] ?? null;
    }
  );
  const line = (): Line | undefined => data.latest ?? undefined;
  // "Stockline added", when the new-stock flow opened this line
  // (OMS-REG-SMV-02.48): shown once the line has loaded, in the footer. Read
  // through `gated`: this effect sits above the screen's Suspense, where a
  // first pending `.latest` would suspend the whole section.
  const added = createArrivalFlash(() => gated(data)?.id);

  // Seed the editable draft from a line: sets the draft and records the seeded
  // id. Called on load / line-id change (the effect below) and after a save
  // (re-seed to clear the dirty state) — a refetch on the same id never
  // re-seeds, so an in-progress edit isn't clobbered by an adjust/repack
  // refresh.
  const seedFor = (node: StockLineDetailFragment) => {
    setEdit(seedEdit(node));
    setSeededId(node.id);
  };
  createEffect(
    on(line, node => {
      if (node && node.id !== seededId()) seedFor(node);
    })
  );

  const [allLocations, { refetch: refetchLocations }] = createResource(
    () => params.storeId,
    fetchStockLocations
  );
  // Non-suspending read: the line and the locations resolve independently, so
  // once the line has arrived a still-pending `.latest` read here would suspend
  // this view's boundary and tear the rendered form down again — and the same
  // read runs after an adjust/repack refetch, with a modal potentially open
  // (kdd/solid-reactivity-pitfalls › No remounts on interaction). `loading`
  // below still gives LocationVolumeSelect its spinner.
  const locations = () =>
    locationsForItem(
      gated(allLocations) ?? [],
      line()?.item.restrictedLocationTypeId
    );

  // Read-only computed quantities (units = packs × pack size).
  const availUnits = () => {
    const l = line();
    return l ? l.availableNumberOfPacks * l.packSize : 0;
  };
  const sohUnits = () => {
    const l = line();
    return l ? l.totalNumberOfPacks * l.packSize : 0;
  };

  // Dose context for vaccine items when manageVaccinesInDoses is on (spec
  // OMS-REG-INV-02.54) — the read-only quantity fields (pack qty, available
  // packs, SOH, available stock) append the dose equivalent (units × the
  // item's doses-per-unit) as a muted note beside the value.
  const showDoses = () =>
    prefs().manageVaccinesInDoses && !!line()?.item.isVaccine;
  // The value node for a read-only quantity field: the number, plus the dose
  // equivalent in muted small text when the dose gate is on for a vaccine item.
  const qtyValue = (main: number, doseUnits: number) => (
    <>
      <Num value={main} />
      <Show when={showDoses()}>
        {' '}
        <span
          style={{
            color: 'var(--text-secondary)',
            'font-size': 'var(--text-xs)',
          }}
        >
          (
          <Num value={doseUnits * (line()?.item.doses ?? 0)} />{' '}
          {t('label.doses')})
        </span>
      </Show>
    </>
  );

  // Dirty when any editable field differs from the fetched line.
  const isDirty = createMemo(() => {
    const l = line();
    if (!l || seededId() === undefined) return false;
    return (
      edit.costPricePerPack !== l.costPricePerPack ||
      edit.sellPricePerPack !== l.sellPricePerPack ||
      edit.batch !== (l.batch ?? '') ||
      edit.barcode !== (l.barcode ?? '') ||
      edit.manufactureDate !== (l.manufactureDate ?? null) ||
      edit.expiryDate !== (l.expiryDate ?? null) ||
      edit.onHold !== l.onHold ||
      (edit.location?.id ?? null) !== (l.location?.id ?? null) ||
      edit.volumePerPack !== l.volumePerPack ||
      (edit.manufacturer?.id ?? null) !== (l.manufacturer?.id ?? null) ||
      (edit.donorId ?? null) !== (l.donor?.id ?? null) ||
      edit.campaignId !== (l.campaign?.id ?? null) ||
      edit.programId !== (l.program?.id ?? null)
    );
  });

  // Saving records the barcode on the line, then proposes it for the line's
  // item; it never changes the barcode for other items (barcode-scanning
  // rules § Setting a barcode on a stock line).
  const commitSave = async () => {
    const l = line();
    if (!l) return;
    setSaving(true);
    setSaveError(undefined);
    const patch = buildPatch(edit, l);
    const outcome = await runUpdateStockLine(params.storeId, patch);
    setSaving(false);
    if (!outcome) return;
    if (outcome.kind === 'error') {
      setSaveError(outcome.message); // keep the edits, surface inline
      return;
    }
    // Success: overlay the saved attributes onto the line (keeping its VVM
    // history) and re-seed (clears dirty). No toast.
    const saved = outcome.data;
    mutate(prev => (prev ? { ...prev, ...saved } : prev));
    seedFor(saved);
    // The line is saved whatever this does; it's learned next time if not now.
    if (patch.barcode)
      void proposeBarcode(params.storeId, {
        barcode: patch.barcode,
        itemId: l.item.id,
        packSize: l.packSize,
      });
  };

  // Any leave with unsaved edits prompts to discard (OMS-REG-INV-02.37).
  // Discard re-seeds: a leave to another stock line keeps this view mounted.
  const leaveGuard = createConfirmOnLeave({
    isDirty,
    onDiscard: () => {
      const l = line();
      if (l) seedFor(l);
    },
  });

  const leave = () => navigate(`/${params.storeId}/inventory/stock`);

  const afterQuantityChange = () => {
    void refetch();
    void refetchLocations();
  };

  // Adjust is disabled with the reason beside it, never hidden, without the
  // inventory-adjustment permission (ui-standards/validation § permission
  // gating, OMS-REG-SMV-02.42).
  const adjustReason = () =>
    hasPermission('INVENTORY_ADJUSTMENT_MUTATE')
      ? undefined
      : t('messages.adjust-stock-not-allowed');

  // The VVM tab exists only for a vaccine item with manageVvmStatusForStock on.
  const showVvmTab = () =>
    !!line()?.item.isVaccine && prefs().manageVvmStatusForStock;
  // The VVM status FIELD shows when either VVM preference is on (vaccine item).
  const showVvmField = () =>
    !!line()?.item.isVaccine &&
    (prefs().manageVvmStatusForStock || prefs().sortByVvmStatusThenExpiry);

  /*
   * Alt+N — this screen's add action (spec/keyboard KB-R2,
   * OMS-REG-KBD-01.14/.15): the VVM tab's New status entry, which is the only
   * add this screen offers. The control lives in VvmHistoryPanel and carries
   * `shortcut={ALT_N}` for its badge; the SCREEN declares the action, as
   * everywhere else.
   *
   * Disabled — and so unlisted in the palette — unless the VVM tab is both offered
   * and showing. KB-R2's "unclaimed only where the thing is absent": on the
   * Details, Log and Ledger tabs this screen has no add action. Without the VVM
   * permission it is listed as unavailable with the control's reason (KB-R3).
   *
   * Gated on `.state` rather than through `showVvmTab()`, which reads
   * `data.latest` and suspends on the first pending read — the palette evaluates
   * every action's `disabled()` in its own render (kdd/keyboard-layer).
   */
  createAddAction({
    name: 'button.new-status-entry',
    run: () => setVvmEntry({}),
    disabled: () => {
      if (data.state !== 'ready' && data.state !== 'refreshing') return true;
      const node = data.latest;
      return (
        activeTab() !== 'vvm' ||
        !node?.item.isVaccine ||
        !prefs().manageVvmStatusForStock
      );
    },
    disabledReason: () =>
      hasPermission('VIEW_AND_EDIT_VVM_STATUS')
        ? undefined
        : t('messages.vvm-status-not-allowed'),
  });

  /*
   * Alt+R — Repack (spec/keyboard KB-R1, OMS-REG-SMV-08.29). A SPECIFIC action,
   * gated on this screen because this is the only place it exists (KB-R2's
   * contrast). Always offered once the line has loaded, like the button, and
   * inert while any of this screen's dialogs is up so it never stacks the
   * repack modal on another. Gated on `.state`, as the add action above.
   */
  createAction({
    name: 'button.repack',
    shortcut: ALT_R,
    run: () => setRepackOpen(true),
    disabled: () =>
      (data.state !== 'ready' && data.state !== 'refreshing') ||
      !data.latest ||
      adjustOpen() ||
      repackOpen() ||
      vvmEntry() !== undefined ||
      repackedToLineId() !== undefined ||
      confirmSaveOpen() ||
      leaveGuard.open(),
  });

  const tabs = (): TabDef[] => [
    { value: 'details', label: t('label.details') },
    ...(showVvmTab() ? [{ value: 'vvm', label: t('label.vvm-status') }] : []),
    { value: 'log', label: t('label.log') },
    { value: 'ledger', label: t('label.ledger') },
  ];

  const crumbs = (l: Line) => [
    { label: t('stock'), to: `/${params.storeId}/inventory/stock` },
    { label: l.itemName },
  ];

  const supplierText = (l: Line) =>
    l.supplierName && l.supplierName.length > 0
      ? l.supplierName
      : t('label.inventory-adjustment');

  return (
    <Suspense fallback={<Spinner center />}>
      {/* Non-suspending read (`.latest`) survives the post-adjust/repack refetch
          without remounting the view (kdd/solid-reactivity-pitfalls), so the
          Suspense boundary won't fire on the initial load — the Show's own
          fallback shows the first-load spinner, or a not-found state once the
          fetch has resolved to nothing (a stale/other-store id —
          OMS-REG-INV-02.49). A failed read keeps the spinner, under the global
          error modal (#1746). */}
      <Show
        when={line()}
        fallback={
          <Show when={notFound(data)} fallback={<Spinner center />}>
            <NotFoundNotice
              testId="stock-line-not-found-notice"
              title={t('error.stock-not-found')}
              description={t('messages.click-to-return-to-stock')}
              onClose={() => navigate(`/${params.storeId}/inventory/stock`)}
            />
          </Show>
        }
      >
        {l => (
          <Tabs value={activeTab()} onValueChange={setActiveTab}>
            <Page
              // Fill (no body padding, child fills the region) is for the
              // self-scrolling table tabs; the Details form tab keeps the
              // standard padded scrolling body.
              fillBody={activeTab() !== 'details'}
              header={
                <Header>
                  <Breadcrumb crumbs={crumbs(l())} />
                  <HeaderButtons>
                    <Button
                      variant="secondary"
                      icon={<StockIcon />}
                      shortcut={ALT_R}
                      data-testid="repack-button"
                      onClick={() => setRepackOpen(true)}
                    >
                      {t('button.repack')}
                    </Button>
                    <Button
                      icon={<BarIcon />}
                      data-testid="adjust-button"
                      disabled={!!adjustReason()}
                      disabledReason={adjustReason()}
                      onClick={() => setAdjustOpen(true)}
                    >
                      {t('button.adjust')}
                    </Button>
                  </HeaderButtons>
                  <TabList tabs={tabs()} />
                </Header>
              }
              contentFooter={
                <Show when={activeTab() === 'details'}>
                  <ContentFooter>
                    <ContentFooterMessage
                      message={added()}
                      recordId={l().id}
                      testId="create-success"
                    />
                    <ContentFooterActions>
                      <Button
                        variant="secondary"
                        icon={<XCircleIcon />}
                        data-testid={
                          isDirty()
                            ? 'dialog-button-cancel'
                            : 'dialog-button-close'
                        }
                        onClick={leave}
                      >
                        {isDirty() ? t('button.cancel') : t('button.close')}
                      </Button>
                      <Button
                        icon={<SaveIcon />}
                        loading={saving()}
                        disabled={readOnly() || !isDirty() || saving()}
                        disabledReason={editReason()}
                        data-testid="save-button"
                        onClick={() => setConfirmSaveOpen(true)}
                      >
                        {t('button.save')}
                      </Button>
                    </ContentFooterActions>
                  </ContentFooter>
                </Show>
              }
            >
              <TabPanel value="details">
                <ContentContainer size="form">
                  <Stack>
                    <IdentityHeader
                      title={
                        <RecordLink
                          href={`/${params.storeId}/catalogue/items/${l().itemId}`}
                        >
                          {l().itemName}
                        </RecordLink>
                      }
                      subtitle={
                        <>
                          {t('label.code')}: {l().item.code} · {t('label.unit')}
                          : {l().item.unitName ?? '—'}
                        </>
                      }
                    />

                    <Show when={invalidLocation(l())}>
                      <Alert
                        severity="warning"
                        testId="invalid-location-warning"
                      >
                        {t('messages.stock-in-invalid-location')}
                      </Alert>
                    </Show>

                    <Show when={saveError()}>
                      {message => (
                        <Alert severity="error" testId="stock-line-save-error">
                          {message()}
                        </Alert>
                      )}
                    </Show>

                    {/* The sectioned edit form (spec/ui-standards detail-views):
                      titled sections in two column stacks that wrap to one when
                      squeezed. Editable fields are live inputs (label above);
                      read-only facts are LabelledValue in field variant (no
                      input chrome). Sections and rows per spec/stock S2
                      Layout. */}
                    <FormColumns>
                      <FormColumn>
                        <FormSection title={t('heading.stock-levels')}>
                          <FormRow>
                            <LabelledValue
                              variant="field"
                              label={t('label.pack-qty')}
                              data-testid="field-pack-quantity"
                            >
                              {qtyValue(l().totalNumberOfPacks, sohUnits())}
                            </LabelledValue>
                            <LabelledValue
                              variant="field"
                              label={t('label.available-packs')}
                              data-testid="field-available-packs"
                            >
                              {qtyValue(
                                l().availableNumberOfPacks,
                                availUnits()
                              )}
                            </LabelledValue>
                          </FormRow>
                          <FormRow>
                            <LabelledValue
                              variant="field"
                              label={t('label.available-stock')}
                              data-testid="field-available-stock"
                            >
                              {qtyValue(availUnits(), availUnits())}
                            </LabelledValue>
                            <LabelledValue
                              variant="field"
                              label={t('label.soh')}
                              data-testid="field-soh"
                            >
                              {qtyValue(sohUnits(), sohUnits())}
                            </LabelledValue>
                          </FormRow>
                        </FormSection>

                        <FormSection title={t('heading.batches-and-dates')}>
                          <TextField
                            label={t('label.batch')}
                            data-testid="field-batch"
                            disabled={readOnly()}
                            value={edit.batch}
                            onInput={e =>
                              setEdit('batch', e.currentTarget.value)
                            }
                          />
                          <TextField
                            label={t('label.barcode')}
                            data-testid="field-barcode"
                            disabled={readOnly()}
                            value={edit.barcode}
                            onInput={e =>
                              setEdit('barcode', e.currentTarget.value)
                            }
                            helperText={scanFieldHelper(scanner)}
                            endAction={
                              scanner.needsPress() ? (
                                <ScanFieldButton control={scanner} />
                              ) : undefined
                            }
                          />
                          <ScanNotice control={scanner} />
                          <FormRow>
                            <DateField
                              label={t('label.expiry-date')}
                              testId="field-expiry-date"
                              disabled={readOnly()}
                              value={edit.expiryDate}
                              onChange={v => setEdit('expiryDate', v)}
                            />
                            <DateField
                              label={t('label.manufacture-date')}
                              testId="field-manufacture-date"
                              disabled={readOnly()}
                              max={todayCalendarDate()}
                              value={edit.manufactureDate}
                              onChange={v => setEdit('manufactureDate', v)}
                            />
                          </FormRow>
                          <Show when={showVvmField()}>
                            {/* Read-only here — changes go through the VVM history
                              flow (spec/stock S2 / OMS-REG-INV-06.3). */}
                            <LabelledValue
                              variant="field"
                              label={t('label.vvm-status')}
                              data-testid="field-vvm-status"
                            >
                              {l().vvmStatus?.description ?? '—'}
                            </LabelledValue>
                          </Show>
                        </FormSection>

                        <FormSection title={t('heading.pricing')}>
                          <FormRow>
                            <CurrencyField
                              label={t('label.cost-price')}
                              data-testid="field-cost-price"
                              disabled={readOnly()}
                              value={edit.costPricePerPack}
                              emptyValue={0}
                              onChange={v =>
                                setEdit('costPricePerPack', v ?? 0)
                              }
                            />
                            <CurrencyField
                              label={t('label.sell-price')}
                              data-testid="field-sell-price"
                              disabled={readOnly()}
                              value={edit.sellPricePerPack}
                              emptyValue={0}
                              onChange={v =>
                                setEdit('sellPricePerPack', v ?? 0)
                              }
                            />
                          </FormRow>
                        </FormSection>
                      </FormColumn>

                      <FormColumn>
                        <FormSection title={t('heading.storage-and-pack')}>
                          <LocationVolumeSelect
                            label={t('label.location')}
                            inputTestId="field-location"
                            disabled={readOnly()}
                            locations={locations()}
                            loading={allLocations.loading}
                            value={edit.location?.id}
                            placeholder={t('label.none')}
                            // This field PLACES stock, so "Available" is
                            // measured against what's being placed — the DRAFT
                            // volume per pack (what the user is editing), not
                            // the saved figure (spec/stock/rules.md › location
                            // fields).
                            requiredVolume={
                              (edit.volumePerPack ?? 0) * l().totalNumberOfPacks
                            }
                            // The SAVED location, not the draft one: once the
                            // user picks elsewhere, where the stock actually
                            // still sits must stay offered under "Available".
                            originalLocationId={l().location?.id}
                            onChange={loc =>
                              setEdit(
                                'location',
                                loc
                                  ? {
                                      id: loc.id,
                                      code: loc.code,
                                      name: loc.name,
                                    }
                                  : null
                              )
                            }
                          />
                          <FormRow>
                            <LabelledValue
                              variant="field"
                              label={t('label.pack-size')}
                              data-testid="field-pack-size"
                            >
                              <Num value={l().packSize} />
                            </LabelledValue>
                            <Checkbox
                              label={t('label.on-hold')}
                              testId="field-on-hold"
                              disabled={readOnly()}
                              checked={edit.onHold}
                              onChange={v => setEdit('onHold', v)}
                            />
                          </FormRow>
                          <FormRow>
                            <NumberField
                              label={t('label.volume-per-pack')}
                              data-testid="field-volume-per-pack"
                              disabled={readOnly()}
                              decimalLimit={10}
                              value={edit.volumePerPack}
                              emptyValue={0}
                              onChange={v => setEdit('volumePerPack', v ?? 0)}
                            />
                            {/* Derived from the DRAFT volume per pack, not the
                              saved figure, so it tracks what's being edited
                              (the server derives its stored value the same
                              way). */}
                            <LabelledValue
                              variant="field"
                              label={t('label.total-volume')}
                              data-testid="field-total-volume"
                            >
                              <Num
                                value={totalVolume(
                                  edit.volumePerPack,
                                  l().totalNumberOfPacks
                                )}
                                volume
                              />
                            </LabelledValue>
                          </FormRow>
                        </FormSection>

                        <FormSection title={t('heading.supply-chain')}>
                          <NameSearch
                            label={t('label.manufacturer')}
                            inputTestId="field-manufacturer"
                            disabled={readOnly()}
                            storeId={params.storeId}
                            role="manufacturer"
                            selected={
                              edit.manufacturer
                                ? {
                                    id: edit.manufacturer.id,
                                    name: edit.manufacturer.name,
                                  }
                                : undefined
                            }
                            placeholder={t('label.none')}
                            onSelect={name =>
                              setEdit(
                                'manufacturer',
                                name ? { id: name.id, name: name.name } : null
                              )
                            }
                          />
                          <LabelledValue
                            variant="field"
                            label={t('label.supplier')}
                          >
                            {supplierText(l())}
                          </LabelledValue>
                          <FormRow>
                            <Show when={prefs().allowTrackingOfStockByDonor}>
                              <NameSearch
                                label={t('label.donor')}
                                inputTestId="field-donor"
                                disabled={readOnly()}
                                storeId={params.storeId}
                                role="donor"
                                selected={
                                  edit.donorId
                                    ? {
                                        id: edit.donorId,
                                        name: edit.donorName ?? '',
                                      }
                                    : undefined
                                }
                                placeholder={t('label.none')}
                                onSelect={name => {
                                  setEdit('donorId', name?.id ?? null);
                                  setEdit('donorName', name?.name ?? null);
                                }}
                              />
                            </Show>
                            <ProgramSelect
                              inputTestId="field-program"
                              disabled={readOnly()}
                              storeId={params.storeId}
                              itemIds={[l().itemId]}
                              programId={edit.programId ?? undefined}
                              onChange={p =>
                                setEdit('programId', p?.id ?? null)
                              }
                            />
                            <ActivitySelect
                              inputTestId="field-activity"
                              disabled={readOnly()}
                              campaignId={edit.campaignId ?? undefined}
                              campaign={l().campaign}
                              onChange={c =>
                                setEdit('campaignId', c?.id ?? null)
                              }
                            />
                          </FormRow>
                        </FormSection>
                      </FormColumn>
                    </FormColumns>
                  </Stack>
                </ContentContainer>
              </TabPanel>

              <Show when={showVvmTab()}>
                <TabPanel value="vvm">
                  <VvmHistoryPanel
                    logs={l().vvmStatusLogs?.nodes ?? []}
                    onNewEntry={() => setVvmEntry({})}
                    onEditEntry={entry => setVvmEntry({ entry })}
                  />
                </TabPanel>
              </Show>

              <TabPanel value="log">
                <ActivityLogPanel storeId={params.storeId} recordId={l().id} />
              </TabPanel>

              <TabPanel value="ledger">
                <LedgerPanel storeId={params.storeId} stockLineId={l().id} />
              </TabPanel>

              {/* Quantity-changing flows — overlays, kept as direct children so
                  they open regardless of the active tab. */}
              <AdjustModal
                open={adjustOpen()}
                storeId={params.storeId}
                line={l()}
                onClose={() => setAdjustOpen(false)}
                onAdjusted={afterQuantityChange}
              />
              <RepackModal
                open={repackOpen()}
                storeId={params.storeId}
                line={l()}
                onClose={() => setRepackOpen(false)}
                onRepacked={newLineId => {
                  afterQuantityChange();
                  setRepackedToLineId(newLineId);
                }}
              />
              {/* Full repack → offer navigation to the new line (spec
                  OMS-REG-SMV-08.21). The repack is already saved when this
                  opens, so it is a notice with a choice of where to go — Stay
                  or Go to new line — not an "Are you sure?" whose Cancel would
                  read as undoing it (#1222); its icon is a check, not the
                  help mark, for the same reason. Go navigates, then every close
                  path clears the signal — the detail route component is reused
                  across :stockLineId changes, so a signal left set would reopen
                  this over the new line. */}
              <ConfirmDialog
                open={repackedToLineId() !== undefined}
                icon={<CheckCircleIcon />}
                title={t('title.repack-complete')}
                message={t('messages.full-repack-go-to-new-line')}
                confirmLabel={t('button.go-to-new-line')}
                cancelLabel={t('button.stay')}
                onConfirm={() => {
                  const id = repackedToLineId();
                  if (id) navigate(`/${params.storeId}/inventory/stock/${id}`);
                }}
                onClose={() => setRepackedToLineId(undefined)}
              />
              <VvmStatusEntryModal
                open={vvmEntry() !== undefined}
                storeId={params.storeId}
                stockLineId={l().id}
                entry={vvmEntry()?.entry}
                onClose={() => setVvmEntry(undefined)}
                onSaved={afterQuantityChange}
              />

              {/* Pre-save confirmation (spec/stock OMS-REG-INV-02.35). */}
              <ConfirmDialog
                open={confirmSaveOpen()}
                title={t('heading.are-you-sure')}
                message={t('messages.confirm-save-stock')}
                confirmAction="save"
                onConfirm={() => void commitSave()}
                onClose={() => setConfirmSaveOpen(false)}
              />
              {/* Discard prompt when leaving with unsaved edits. */}
              <ConfirmDialog
                open={leaveGuard.open()}
                title={t('heading.are-you-sure')}
                message={t('messages.discard-changes')}
                confirmLabel={t('button.discard')}
                onConfirm={leaveGuard.confirm}
                onClose={leaveGuard.cancel}
              />
            </Page>
          </Tabs>
        )}
      </Show>
    </Suspense>
  );
};

export default StockLineDetailView;
