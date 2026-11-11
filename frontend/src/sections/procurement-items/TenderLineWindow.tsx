import { mergeProps, Show, type Component } from 'solid-js';
import { formatNumber, t } from '@/intl';
import { ItemSearch } from '@/domain/item';
import { Button } from '@/ui/elements/buttons/Button';
import { CancelButton, OkButton } from '@/ui/elements/buttons/StandardButtons';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { Checkbox } from '@/ui/elements/inputs/Checkbox';
import { CurrencyField } from '@/ui/elements/inputs/CurrencyField';
import { NumberField } from '@/ui/elements/inputs/NumberField';
import { TextArea } from '@/ui/elements/inputs/TextArea';
import { LabelledValue } from '@/ui/elements/typography/LabelledValue';
import { FormColumn } from '@/ui/layout/Form/FormColumn';
import { FormColumns } from '@/ui/layout/Form/FormColumns';
import { FormSection } from '@/ui/layout/Form/FormSection';
import { InsetPanel } from '@/ui/layout/InsetPanel/InsetPanel';
import { HStack } from '@/ui/layout/Stack/HStack';
import { Stack } from '@/ui/layout/Stack/Stack';
import { createFocusTarget } from '@/ui/utils/createFocusTarget';
import { packsEnabled } from './lineQuantity';
import {
  createLineWindow,
  ESTIMATED_PRICE_FIELD,
  estimatedPriceText,
  INTERNAL_COMMENT_HINT,
  QUANTITY_FIELD,
  openingField,
  showsItemSearch,
  showsLineLockedNotice,
  specificationsText,
  type LineWindowOptions,
  type OpeningField,
} from './lineWindow';

// What a read-only value with nothing in it reads as.
const EMPTY = '—';

/**
 * The line window (spec/procurement/items ui-surface I2): adds an item, or
 * shows one line's quantity and notes and changes those the tender's status
 * leaves open. Mounted only while open; OK & Previous and OK & Next move it
 * to another line in place.
 */
export const TenderLineWindow: Component<
  Omit<LineWindowOptions, 'onStepped'> & { storeId: string }
> = props => {
  const focus: Record<OpeningField, ReturnType<typeof createFocusTarget>> = {
    item: createFocusTarget(),
    packSize: createFocusTarget(),
    total: createFocusTarget(),
    internalComment: createFocusTarget(),
  };
  // The line it opens on is read once; stepping moves it on in place.
  const options = mergeProps(props, {
    onStepped: () => opening()?.focus(),
  });
  const state = createLineWindow(options);
  const opening = () => {
    const field = openingField(
      state.isNew(),
      state.fields(),
      state.draft.quantity.totalOnly
    );
    return field && focus[field];
  };

  const unit = () => state.unitName() || t('label.units');
  const totalLabel = () =>
    state.unitName()
      ? t('tender.items.total-unit', { unit: state.unitName()! })
      : t('label.total-units');
  const valueText = (value: number | undefined) =>
    value === undefined ? EMPTY : formatNumber(value);
  const noteText = (text: string) => text.trim() || EMPTY;

  return (
    <Dialog
      open
      onClose={state.cancel}
      dismissable={!state.busy()}
      title={state.line()?.itemName ?? t('heading.add-item')}
      width="wide"
      testId="tender-line-window"
      initialFocus={opening()}
      actions={
        <>
          <CancelButton
            data-testid="dialog-button-cancel"
            onClick={state.cancel}
          />
          <Show when={!state.isNew()}>
            <Button
              variant="secondary"
              data-testid="tender-line-previous"
              disabled={!state.canStep('previous')}
              onClick={() => void state.step('previous')}
            >
              {t('tender.items.ok-and-previous')}
            </Button>
            <Button
              variant="secondary"
              confirms="continuing"
              data-testid="tender-line-next"
              disabled={!state.canStep('next')}
              onClick={() => void state.step('next')}
            >
              {t('button.ok-and-next')}
            </Button>
          </Show>
          <Show
            when={!state.isNew()}
            fallback={
              <Button
                variant="primary"
                confirms="plain"
                data-testid="dialog-button-ok"
                disabled={!state.canAdd()}
                loading={state.busy()}
                onClick={() => void state.ok()}
              >
                {t('button.add')}
              </Button>
            }
          >
            <OkButton
              data-testid="dialog-button-ok"
              disabled={state.busy()}
              loading={state.busy()}
              onClick={() => void state.ok()}
            />
          </Show>
        </>
      }
    >
      <Stack gap="md">
        <Show
          when={showsItemSearch(state.isNew())}
          fallback={
            <HStack gap="lg" wrap align="start">
              <LabelledValue
                label={t('label.code')}
                variant="field"
                data-testid="tender-line-code"
              >
                {state.line()?.itemCode}
              </LabelledValue>
              <LabelledValue
                label={t('tender.items.product-specifications')}
                variant="field"
                data-testid="tender-line-specifications"
              >
                {specificationsText(
                  state.line()?.productSpecifications ?? null,
                  t('tender.items.specifications-source')
                )}
              </LabelledValue>
            </HStack>
          }
        >
          <ItemSearch
            label={t('label.item')}
            storeId={props.storeId}
            width="full"
            placeholder={t('tender.items.item-search-placeholder')}
            focusTarget={focus.item}
            clearable={false}
            disabled={state.busy()}
            error={state.refusals.item}
            value={state.item()?.id}
            selectedItem={state.item()}
            onSelect={item =>
              state.pickItem(
                item
                  ? {
                      id: item.id,
                      code: item.code,
                      name: item.name,
                      unitName: item.unitName,
                    }
                  : undefined
              )
            }
          />
        </Show>

        <Show when={showsLineLockedNotice(props.status())}>
          <Alert severity="neutral" testId="tender-line-locked-notice">
            {t('tender.items.locked-notice')}
          </Alert>
        </Show>
        <Show when={state.refusals.window}>
          {message => (
            <Alert severity="error" testId="tender-line-refusal">
              {message()}
            </Alert>
          )}
        </Show>

        <Show when={!state.isNew() || state.item()}>
          <InsetPanel>
            <FormSection
              title={t('label.quantity')}
              headingLevel="h3"
              heading="group"
            >
              <Stack gap="sm">
                <Show
                  when={state.fields().quantity}
                  fallback={
                    <HStack gap="lg" wrap align="start">
                      <Show when={!state.draft.quantity.totalOnly}>
                        <LabelledValue
                          label={t('label.pack-size')}
                          variant="field"
                          data-testid="tender-line-pack-size"
                        >
                          {valueText(state.draft.quantity.packSize)}
                        </LabelledValue>
                        <LabelledValue
                          label={t('tender.items.packs')}
                          variant="field"
                          data-testid="tender-line-packs"
                        >
                          {valueText(state.draft.quantity.numberOfPacks)}
                        </LabelledValue>
                      </Show>
                      <LabelledValue
                        label={totalLabel()}
                        variant="field"
                        data-testid="tender-line-total"
                      >
                        {valueText(state.draft.quantity.totalQuantity)}
                      </LabelledValue>
                    </HStack>
                  }
                >
                  <HStack gap="md" wrap align="start">
                    <Show when={!state.draft.quantity.totalOnly}>
                      <NumberField
                        label={t('label.pack-size')}
                        {...QUANTITY_FIELD}
                        width="short"
                        endAdornment={state.unitName() ?? undefined}
                        data-testid="tender-line-pack-size"
                        ref={focus.packSize.ref}
                        disabled={state.busy()}
                        error={state.refusals.packSize}
                        value={state.draft.quantity.packSize}
                        onChange={state.setPackSize}
                      />
                      <NumberField
                        label={t('tender.items.packs')}
                        min={0}
                        decimalLimit={0}
                        width="short"
                        data-testid="tender-line-packs"
                        disabled={
                          state.busy() || !packsEnabled(state.draft.quantity)
                        }
                        error={state.refusals.packs}
                        value={state.draft.quantity.numberOfPacks}
                        onChange={state.setPacks}
                      />
                    </Show>
                    <NumberField
                      label={totalLabel()}
                      {...QUANTITY_FIELD}
                      width="short"
                      data-testid="tender-line-total"
                      // A total is answered with whole packs (125 → 132), and
                      // may be answered with the total already held.
                      parentAnswersSynchronously
                      ref={focus.total.ref}
                      disabled={state.busy()}
                      error={state.refusals.total}
                      value={state.draft.quantity.totalQuantity}
                      onChange={state.setTotal}
                    />
                  </HStack>
                  <Show when={state.draft.quantity.roundedTo}>
                    {total => (
                      <Alert severity="warning" testId="tender-line-rounded">
                        {t('tender.items.rounded-up', {
                          total: formatNumber(total()),
                          unit: unit(),
                        })}
                      </Alert>
                    )}
                  </Show>
                  <Checkbox
                    label={t('tender.items.total-quantity-only')}
                    testId="tender-line-total-only"
                    checked={state.draft.quantity.totalOnly}
                    disabled={state.busy()}
                    onChange={state.setTotalOnly}
                  />
                </Show>
              </Stack>
            </FormSection>
          </InsetPanel>

          <FormColumns>
            <FormColumn minWidth="16rem">
              <InsetPanel>
                <Stack gap="md">
                  <Show
                    when={state.fields().supplyConditions}
                    fallback={
                      <LabelledValue
                        label={t('tender.items.supply-conditions')}
                        variant="field"
                        data-testid="tender-line-supply-conditions"
                      >
                        {noteText(state.draft.supplyConditions)}
                      </LabelledValue>
                    }
                  >
                    <TextArea
                      label={t('tender.items.supply-conditions')}
                      rows={6}
                      placeholder={t(
                        'tender.items.supply-conditions-placeholder'
                      )}
                      data-testid="tender-line-supply-conditions"
                      disabled={state.busy()}
                      value={state.draft.supplyConditions}
                      onInput={event =>
                        state.setSupplyConditions(event.currentTarget.value)
                      }
                    />
                  </Show>
                  <Show
                    when={state.fields().estimatedPrice}
                    fallback={
                      <LabelledValue
                        label={t('tender.items.estimated-price')}
                        variant="field"
                        data-testid="tender-line-estimated-price"
                      >
                        {estimatedPriceText(state.draft.estimatedPrice, EMPTY)}
                      </LabelledValue>
                    }
                  >
                    <CurrencyField
                      label={t('tender.items.estimated-price')}
                      {...ESTIMATED_PRICE_FIELD}
                      width="short"
                      data-testid="tender-line-estimated-price"
                      disabled={state.busy()}
                      error={state.refusals.estimatedPrice}
                      value={state.draft.estimatedPrice}
                      onChange={state.setEstimatedPrice}
                    />
                  </Show>
                </Stack>
              </InsetPanel>
            </FormColumn>
            <FormColumn minWidth="16rem">
              <InsetPanel>
                <Show
                  when={state.fields().internalComment}
                  fallback={
                    <LabelledValue
                      label={t('tender.items.internal-comment')}
                      variant="field"
                      data-testid="tender-line-internal-comment"
                    >
                      {noteText(state.draft.internalComment)}
                    </LabelledValue>
                  }
                >
                  <TextArea
                    label={t('tender.items.internal-comment')}
                    helperText={t(INTERNAL_COMMENT_HINT)}
                    rows={6}
                    data-testid="tender-line-internal-comment"
                    ref={focus.internalComment.ref}
                    disabled={state.busy()}
                    value={state.draft.internalComment}
                    onInput={event =>
                      state.setInternalComment(event.currentTarget.value)
                    }
                  />
                </Show>
              </InsetPanel>
            </FormColumn>
          </FormColumns>
        </Show>
      </Stack>
    </Dialog>
  );
};
