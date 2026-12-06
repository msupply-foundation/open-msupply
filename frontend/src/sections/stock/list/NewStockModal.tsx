import {
  canConfirmNewStock,
  followingSellPrice,
  packSizeValid,
} from './newStockEntry';
import { generateUUID } from '../../../uuid';
import {
  createEffect,
  createResource,
  createSignal,
  on,
  Show,
  type JSX,
} from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import { graphqlFetch } from '../../../api/graphql';
import { gated } from '../../../api/gated';
import { t } from '../../../intl';
import { Dialog } from '../../../ui/elements/feedback/Dialog';
import { Alert } from '../../../ui/elements/feedback/Alert';
import { Button } from '../../../ui/elements/buttons/Button';
import { TextField } from '../../../ui/elements/inputs/TextField';
import { NumberField } from '../../../ui/elements/inputs/NumberField';
import { CurrencyField } from '../../../ui/elements/inputs/CurrencyField';
import { DateField } from '../../../ui/elements/inputs/DateField';
import { Checkbox } from '../../../ui/elements/inputs/Checkbox';
import { Combobox } from '../../../ui/elements/selectors/Combobox';
import { ContentContainer } from '../../../ui/layout/ContentContainer/ContentContainer';
import { Stack } from '../../../ui/layout/Stack/Stack';
import { FormColumns } from '../../../ui/layout/Form/FormColumns';
import { FormColumn } from '../../../ui/layout/Form/FormColumn';
import { FormSection } from '../../../ui/layout/Form/FormSection';
import { FormRow } from '../../../ui/layout/Form/FormRow';
import { XCircleIcon, CheckIcon } from '../../../ui/icons';
import { createFocusTarget } from '../../../ui/utils/createFocusTarget';
import { ItemSearch, type ItemOption } from '../../../domain/item';
import { LocationVolumeSelect } from '../../../domain/location';
import { NameSearch } from '../../../domain/name';
import { VvmStatusSelect } from '../../../domain/vvmStatus';
import {
  ItemVariantChoiceDialog,
  variantVolumeForLine,
  variantVolumePerPack,
} from '../../../domain/itemVariant';
import { ReasonSelect, reasonsOfKind } from '../../../domain/reasonOptions';
import { ActivitySelect, ProgramSelect } from '@/domain/campaign';
import {
  barcodeFieldFill,
  createScanControl,
  proposeBarcode,
  ScanFieldButton,
  ScanNotice,
  scanFieldHelper,
} from '../../../domain/barcode';
import { stockPreferences } from '../../../store/storeContext';
import { runInsertStockLine } from '../stockApi';
import { todayCalendarDate } from '../../../intl/calendarDate';
import { fetchStockLocations, locationsForItem } from '../stockLocations';
import {
  NewStockItem,
  type NewStockItemResult,
  type InsertStockLineVariables,
} from './newStock.generated';

// The new-stock modal (spec/stock S3). Item-first: the rest of the form
// appears once an item is chosen (its defaults seed pack size + sell price; its
// variants are offered). Mechanically a finalised inventory addition
// (insertStockLine). Follows the shared dialog lifecycle (busy OK, close on
// success + navigate to the new line's S2, in-dialog error on failure — no
// toast). Field validations that the wire reports only as Internal errors
// (contract trap) are pre-validated here (pack size >= 1, pack count >= 0,
// future manufacture date, location-type restriction).

type ItemNode = Extract<
  NewStockItemResult['items'],
  { __typename: 'ItemConnector' }
>['nodes'][number];
type ItemVariant = ItemNode['variants'][number];
type Reason = { id: string; type: string; reason: string };

// What the item's default sell price is read from.
const sellPriceDefaults = (node: ItemNode) => ({
  defaultPackSize: node.defaultPackSize,
  defaultSellPricePerPack: node.itemStoreProperties?.defaultSellPricePerPack,
});

interface Draft {
  numberOfPacks?: number;
  packSize?: number;
  costPricePerPack?: number;
  sellPricePerPack?: number;
  // Whether the user has typed the sell price: until they do, it follows the
  // pack size at the store's default (spec/stock rules › Default sell price
  // for new stock).
  sellTyped: boolean;
  batch: string;
  barcode: string;
  expiryDate: string | null;
  manufactureDate: string | null;
  onHold: boolean;
  location: { id: string; code: string; name: string } | null;
  volumePerPack?: number;
  manufacturer: { id: string; name: string } | null;
  itemVariantId: string | null;
  vvmStatus: { id: string; description: string; code: string } | null;
  donorId: string | null;
  donorName: string | null;
  reasonOption: Reason | null;
  // Campaign and program are two INDEPENDENT fields (separate pickers) — a
  // new line may carry either, both, or neither.
  campaignId: string | null;
  programId: string | null;
}

const EMPTY_DRAFT: Draft = {
  sellTyped: false,
  batch: '',
  barcode: '',
  expiryDate: null,
  manufactureDate: null,
  onHold: false,
  location: null,
  manufacturer: null,
  itemVariantId: null,
  vvmStatus: null,
  donorId: null,
  donorName: null,
  reasonOption: null,
  campaignId: null,
  programId: null,
};

export interface NewStockModalProps {
  open: boolean;
  storeId: string;
  onClose: () => void;
  onCreated: (stockLineId: string) => void;
}

export const NewStockModal = (props: NewStockModalProps): JSX.Element => (
  // Keyed so each open starts from a fresh draft/content (no stale state).
  <Show when={props.open} keyed>
    <NewStockContent
      storeId={props.storeId}
      onClose={props.onClose}
      onCreated={props.onCreated}
    />
  </Show>
);

const NewStockContent = (props: {
  storeId: string;
  onClose: () => void;
  onCreated: (id: string) => void;
}): JSX.Element => {
  const [item, setItem] = createSignal<ItemOption | undefined>();
  const [draft, setDraft] = createStore<Draft>({ ...EMPTY_DRAFT });
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<string | undefined>();
  // Item-first: the modal always opens with nothing picked, so the flow starts
  // by typing (spec S3).
  const itemSearch = createFocusTarget();

  // The Barcode field's scan affordance — the same as the stock line
  // detail's (barcode-scanning rules § Setting a code on a stock line:
  // "Creating a new stock line with a code does the same"). The field only
  // exists once an item is chosen, so until then a scan has nowhere to go
  // and a hardware scanner is not listening (.134).
  const scanner = createScanControl({
    owner: 'new-stock',
    mode: 'field',
    disabled: () => saving() || !item(),
    onScan: scan => setDraft(barcodeFieldFill(scan)),
  });

  const prefs = () => stockPreferences();
  const today = todayCalendarDate();

  // The chosen item's defaults + variants (spec S3: seed pack size + sell
  // price; offer variants). Keyed on the item id; undefined until an item is
  // picked.
  const [itemDetail] = createResource(
    () => item()?.id,
    async itemId => {
      const result = await graphqlFetch(NewStockItem, {
        storeId: props.storeId,
        itemId: { equalTo: itemId },
      });
      if (result.kind !== 'success') return undefined;
      const node =
        result.data.items.__typename === 'ItemConnector'
          ? result.data.items.nodes[0]
          : undefined;
      // Seed pack size + sell price from the item's defaults — but only if this
      // is still the chosen item (guards a slow fetch for a previous item
      // resolving after the user has already switched: Solid discards the stale
      // RETURN, but the in-fetcher side-effect would otherwise still run) and
      // only when the user hasn't already typed a value. The sell price is the
      // default at the pack size the form holds (followingSellPrice).
      if (node && item()?.id === itemId) {
        setDraft(d => {
          const packSize = d.packSize ?? node.defaultPackSize;
          return {
            ...d,
            packSize,
            sellPricePerPack: followingSellPrice({
              sellPricePerPack: d.sellPricePerPack,
              sellTyped: d.sellTyped,
              item: sellPriceDefaults(node),
              packSize,
            }),
          };
        });
      }
      return node;
    }
  );

  // The store's locations, narrowed to the item's restricted location type.
  const [allLocations] = createResource(
    () => props.storeId,
    fetchStockLocations
  );
  // Read the item detail WITHOUT ever suspending. It first fetches on an
  // INTERACTION (picking an item) while this dialog is already open, and
  // `.latest` alone STILL suspends on that first pending read — which collapses
  // the ancestor <Suspense> and detaches the open <dialog>, losing the top
  // layer (no backdrop, modal re-rendered in normal flow). Gate on `.state`
  // (kdd/solid-reactivity-pitfalls › No remounts on interaction). The value
  // also lingers after the item is cleared, so every read stays gated on there
  // still being a chosen item — else a cleared search would keep the old item's
  // variants / location narrowing. And while the next item loads, the resource
  // is 'refreshing' with the PREVIOUS item's detail, so it's only read when it
  // is the chosen item's — else, on a slow connection, the Item variant field
  // would offer the previous item's variants for the new line.
  const detail = () => {
    const node = gated(itemDetail);
    return node && node.id === item()?.id ? node : undefined;
  };

  const locations = () =>
    locationsForItem(
      gated(allLocations) ?? [],
      detail()?.restrictedLocationTypeId
    );

  const variants = (): ItemVariant[] => detail()?.variants ?? [];

  // The variant choice dialog (#225), put up once a picked item's variants
  // have landed — keyed on the loaded item, so it opens with that item's
  // variants and not the previous one's. "Enter values manually" and Escape
  // both just close it: there is one stock line here, and the Item variant
  // field stays for a later change.
  const [variantPromptOpen, setVariantPromptOpen] = createSignal(false);
  createEffect(
    on(
      () => detail()?.id,
      id => {
        if (id && variants().length > 0) setVariantPromptOpen(true);
      },
      { defer: true }
    )
  );

  // Choosing a variant fills the variant id, manufacturer, and volume per pack
  // — the volume from the packaging level matching the pack size, as the line
  // editors do (variantVolumePerPack); with no level there it stays as it was.
  const chooseVariant = (variant: ItemVariant | null) => {
    if (!variant) {
      setDraft('itemVariantId', null);
      return;
    }
    setDraft(d => ({
      ...d,
      itemVariantId: variant.id,
      manufacturer: variant.manufacturer
        ? { id: variant.manufacturer.id, name: variant.manufacturer.name }
        : d.manufacturer,
      volumePerPack:
        variantVolumePerPack(variant.packagingVariants, d.packSize) ??
        d.volumePerPack,
    }));
  };

  // A pack-size change moves a sell price the user hasn't typed to the
  // default at the new pack size (followingSellPrice), and re-seeds the volume
  // from the chosen variant's level at the new size, when it has one.
  const changePackSize = (packSize: number | undefined) => {
    const node = detail();
    setDraft(d => ({
      ...d,
      packSize,
      sellPricePerPack: followingSellPrice({
        sellPricePerPack: d.sellPricePerPack,
        sellTyped: d.sellTyped,
        item: node && sellPriceDefaults(node),
        packSize,
      }),
    }));
    const volume = variantVolumeForLine(
      variants(),
      draft.itemVariantId,
      packSize
    );
    if (volume !== undefined) setDraft('volumePerPack', volume);
  };

  const positiveReasonsRequired = () => reasonsOfKind('positive').length > 0;

  const chosenItem = () => item();

  // OK is available once item + pack size + pack quantity are set
  // (spec OMS-REG-SMV-02.37), pack size >= 1 (pre-validation), and — when
  // positive reasons are configured — a reason is chosen. The conditions
  // themselves are pure, in newStockEntry.ts.
  const canConfirm = () =>
    canConfirmNewStock({
      hasItem: !!chosenItem(),
      packSize: draft.packSize,
      numberOfPacks: draft.numberOfPacks,
      positiveReasonsRequired: positiveReasonsRequired(),
      hasReason: !!draft.reasonOption,
    });

  // OK records the barcode on the new line and learns it for the item; it
  // never changes what the barcode is mapped to for other items
  // (barcode-scanning rules § Setting a barcode on a stock line).
  const commit = async () => {
    const it = chosenItem();
    if (!it || !canConfirm()) return;
    setSaving(true);
    setError(undefined);
    const input: InsertStockLineVariables['input'] = {
      id: generateUUID(),
      itemId: it.id,
      numberOfPacks: draft.numberOfPacks ?? 0,
      packSize: draft.packSize ?? 0,
      costPricePerPack: draft.costPricePerPack ?? 0,
      sellPricePerPack: draft.sellPricePerPack ?? 0,
      onHold: draft.onHold,
      batch: draft.batch || null,
      location: { value: draft.location?.id ?? null },
      expiryDate: draft.expiryDate || null,
      manufactureDate: draft.manufactureDate || null,
      reasonOptionId: draft.reasonOption?.id ?? null,
      barcode: draft.barcode || null,
      itemVariantId: draft.itemVariantId ?? null,
      vvmStatusId: draft.vvmStatus?.id ?? null,
      donorId: draft.donorId ?? null,
      volumePerPack: draft.volumePerPack ?? null,
      manufacturerId: draft.manufacturer?.id ?? null,
      campaignId: draft.campaignId,
      programId: draft.programId,
    };
    const outcome = await runInsertStockLine(props.storeId, input);
    setSaving(false);
    if (!outcome) return; // handled globally
    if (outcome.kind === 'error') {
      setError(outcome.message);
      return;
    }
    // The line is saved whatever this does; it's learned next time if not now.
    if (draft.barcode)
      void proposeBarcode(props.storeId, {
        barcode: draft.barcode,
        itemId: it.id,
        packSize: draft.packSize,
      });
    props.onCreated(outcome.data.id);
  };

  const editor = (
    <Dialog
      open
      onClose={props.onClose}
      dismissable={!saving()}
      // A form dialog, not a workbench (#771): fixed at the width the
      // two-column form needs, growing downward as the sections reveal once
      // an item is chosen. The body reserves enough height to OWN the item
      // search's open suggestions list (the create/search-modal convention —
      // CustomerSearchModal et al), which otherwise dangles past the card:
      // header + field + the listbox's 18rem cap + padding (#1029 — the old
      // 24 left the bottom ~2rem of a full listbox hanging past the
      // dialog).
      widthRem={56}
      minBodyHeightRem={27}
      testId="new-stock-modal"
      initialFocus={itemSearch}
      title={t('heading.stock-line-details')}
      actionsLead={
        <Show when={error()}>
          {message => (
            <Alert severity="error" testId="new-stock-error">
              {message()}
            </Alert>
          )}
        </Show>
      }
      actions={
        <>
          <Button
            variant="secondary"
            icon={<XCircleIcon />}
            confirms="cancel"
            disabled={saving()}
            data-testid="dialog-button-cancel"
            onClick={props.onClose}
          >
            {t('button.cancel')}
          </Button>
          <Button
            icon={<CheckIcon />}
            loading={saving()}
            confirms="plain"
            disabled={!canConfirm()}
            data-testid="dialog-button-ok"
            onClick={() => void commit()}
          >
            {t('button.ok')}
          </Button>
        </>
      }
    >
      <ContentContainer size="form">
        <Stack>
          {/* Item first — the rest of the form appears once an item is chosen. */}
          <Stack gap="sm">
            <ItemSearch
              label={t('label.item')}
              required
              storeId={props.storeId}
              focusTarget={itemSearch}
              value={item()?.id}
              selectedItem={item()}
              onSelect={picked => {
                // Picking (or clearing) an item resets the form, so the newly
                // chosen item's defaults (pack size, sell price) seed cleanly
                // rather than carrying over the previous item's typed values.
                // Reconciled, not merged: EMPTY_DRAFT leaves the number fields
                // out, and a merge would keep the previous item's pack size.
                setItem(picked ?? undefined);
                setDraft(reconcile({ ...EMPTY_DRAFT }));
                setVariantPromptOpen(false);
              }}
              placeholder={t('placeholder.enter-an-item-code-or-name')}
            />
            <Show when={variants().length > 0}>
              <Combobox<ItemVariant>
                label={t('label.item-variant')}
                items={variants()}
                itemToString={v => v.name}
                itemToValue={v => v.id}
                value={draft.itemVariantId ?? undefined}
                placeholder={t('label.none')}
                onChange={chooseVariant}
              />
            </Show>
          </Stack>

          <Show when={chosenItem()}>
            {/* The sectioned edit form (spec/ui-standards detail-views): S2's
            sections adapted to this field set (spec/stock S3 Layout). */}
            <FormColumns>
              <FormColumn>
                <FormSection title={t('heading.stock-levels')}>
                  <FormRow>
                    {/* NumberField's default min is 0 (no negatives), so the pack
                    count can't go negative from the input
                        (spec OMS-REG-SMV-02.34). */}
                    <NumberField
                      label={t('label.pack-qty')}
                      data-testid="field-pack-quantity"
                      required
                      decimalLimit={2}
                      value={draft.numberOfPacks}
                      onChange={v => setDraft('numberOfPacks', v)}
                    />
                    <NumberField
                      label={t('label.pack-size')}
                      data-testid="field-pack-size"
                      required
                      min={1}
                      decimalLimit={2}
                      value={draft.packSize}
                      error={
                        draft.packSize != null && !packSizeValid(draft.packSize)
                          ? t('error.pack-size-min')
                          : undefined
                      }
                      onChange={changePackSize}
                    />
                  </FormRow>
                </FormSection>

                <FormSection title={t('heading.batches-and-dates')}>
                  <TextField
                    label={t('label.batch')}
                    data-testid="field-batch"
                    value={draft.batch}
                    onInput={e => setDraft('batch', e.currentTarget.value)}
                  />
                  <TextField
                    label={t('label.barcode')}
                    data-testid="field-barcode"
                    value={draft.barcode}
                    onInput={e => setDraft('barcode', e.currentTarget.value)}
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
                      value={draft.expiryDate}
                      onChange={v => setDraft('expiryDate', v)}
                    />
                    <DateField
                      label={t('label.manufacture-date')}
                      testId="field-manufacture-date"
                      max={today}
                      value={draft.manufactureDate}
                      onChange={v => setDraft('manufactureDate', v)}
                    />
                  </FormRow>
                  {/* VVM status editable when the gate is on
                    (spec OMS-REG-INV-06.11: the field
                  shows when manageVvmStatusForStock OR sortByVvmStatusThenExpiry). */}
                  <Show
                    when={
                      prefs().manageVvmStatusForStock ||
                      prefs().sortByVvmStatusThenExpiry
                    }
                  >
                    <VvmStatusSelect
                      label={t('label.vvm-status')}
                      inputTestId="field-vvm-status"
                      value={draft.vvmStatus?.id}
                      placeholder={t('label.none')}
                      onChange={s =>
                        setDraft(
                          'vvmStatus',
                          s
                            ? {
                                id: s.id,
                                description: s.description,
                                code: s.code,
                              }
                            : null
                        )
                      }
                    />
                  </Show>
                </FormSection>

                <FormSection title={t('heading.pricing')}>
                  <FormRow>
                    <CurrencyField
                      label={t('label.cost-price')}
                      data-testid="field-cost-price"
                      value={draft.costPricePerPack}
                      onChange={v => setDraft('costPricePerPack', v)}
                    />
                    <CurrencyField
                      label={t('label.sell-price')}
                      data-testid="field-sell-price"
                      value={draft.sellPricePerPack}
                      onChange={v =>
                        setDraft({ sellPricePerPack: v, sellTyped: true })
                      }
                    />
                  </FormRow>
                  {/* Required iff active positive reasons are configured (spec
                  OMS-REG-SMV-02.36) — the same condition that gates OK,
                  marked on the
                  field so a disabled OK is explained rather than mysterious
                  (#601). */}
                  <ReasonSelect
                    kind="positive"
                    label={t('label.reason')}
                    inputTestId="field-reason"
                    required={positiveReasonsRequired()}
                    value={draft.reasonOption?.id}
                    placeholder={t('label.select-reason')}
                    onChange={r =>
                      setDraft(
                        'reasonOption',
                        r ? { id: r.id, type: r.type, reason: r.reason } : null
                      )
                    }
                  />
                </FormSection>
              </FormColumn>

              <FormColumn>
                <FormSection title={t('heading.storage-and-pack')}>
                  <LocationVolumeSelect
                    label={t('label.location')}
                    inputTestId="field-location"
                    locations={locations()}
                    loading={allLocations.loading}
                    value={draft.location?.id}
                    placeholder={t('label.none')}
                    // The volume this new line will occupy, so "Available"
                    // means "has room for it" (spec/stock/rules.md › location
                    // fields).
                    requiredVolume={
                      (draft.volumePerPack ?? 0) * (draft.numberOfPacks ?? 0)
                    }
                    onChange={l =>
                      setDraft(
                        'location',
                        l ? { id: l.id, code: l.code, name: l.name } : null
                      )
                    }
                  />
                  <FormRow>
                    <Checkbox
                      label={t('label.on-hold')}
                      testId="field-on-hold"
                      checked={draft.onHold}
                      onChange={v => setDraft('onHold', v)}
                    />
                    <NumberField
                      label={t('label.volume-per-pack')}
                      data-testid="field-volume-per-pack"
                      decimalLimit={10}
                      value={draft.volumePerPack}
                      onChange={v => setDraft('volumePerPack', v)}
                    />
                  </FormRow>
                </FormSection>

                <FormSection title={t('heading.supply-chain')}>
                  <NameSearch
                    label={t('label.manufacturer')}
                    inputTestId="field-manufacturer"
                    storeId={props.storeId}
                    role="manufacturer"
                    selected={
                      draft.manufacturer
                        ? {
                            id: draft.manufacturer.id,
                            name: draft.manufacturer.name,
                          }
                        : undefined
                    }
                    placeholder={t('label.none')}
                    onSelect={name => {
                      // Changing the manufacturer clears the item variant
                      // (spec/stock S2 manufacturer note).
                      setDraft(d => ({
                        ...d,
                        manufacturer: name
                          ? { id: name.id, name: name.name }
                          : null,
                        itemVariantId: null,
                      }));
                    }}
                  />
                  <FormRow>
                    {/* Donor field gated by allowTrackingOfStockByDonor
                      (spec OMS-REG-SMV-02.40). */}
                    <Show when={prefs().allowTrackingOfStockByDonor}>
                      <NameSearch
                        label={t('label.donor')}
                        inputTestId="field-donor"
                        storeId={props.storeId}
                        role="donor"
                        selected={
                          draft.donorId
                            ? {
                                id: draft.donorId,
                                name: draft.donorName ?? '',
                              }
                            : undefined
                        }
                        placeholder={t('label.none')}
                        onSelect={name => {
                          setDraft('donorId', name?.id ?? null);
                          setDraft('donorName', name?.name ?? null);
                        }}
                      />
                    </Show>
                    <ProgramSelect
                      inputTestId="field-program"
                      storeId={props.storeId}
                      itemIds={[chosenItem()?.id].filter(
                        id => id !== undefined
                      )}
                      programId={draft.programId ?? undefined}
                      onChange={p => setDraft('programId', p?.id ?? null)}
                    />
                    <ActivitySelect
                      inputTestId="field-activity"
                      campaignId={draft.campaignId ?? undefined}
                      onChange={c => setDraft('campaignId', c?.id ?? null)}
                    />
                  </FormRow>
                </FormSection>
              </FormColumn>
            </FormColumns>
          </Show>
        </Stack>
      </ContentContainer>
    </Dialog>
  );

  return (
    <>
      {editor}
      {/* A sibling, not a child: the native top layer stacks it over the
        form. */}
      <ItemVariantChoiceDialog
        open={variantPromptOpen()}
        itemName={chosenItem()?.name ?? ''}
        variants={variants()}
        packSize={draft.packSize}
        onChoose={variant => {
          setVariantPromptOpen(false);
          chooseVariant(variant);
        }}
        onManual={() => setVariantPromptOpen(false)}
        onClose={() => setVariantPromptOpen(false)}
      />
    </>
  );
};
