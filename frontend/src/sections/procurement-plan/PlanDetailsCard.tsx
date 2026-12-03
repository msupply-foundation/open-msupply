import {
  createEffect,
  createMemo,
  createSignal,
  on,
  Show,
  type Component,
  type JSX,
} from 'solid-js';
import { localisedDateTime, t } from '@/intl';
import {
  customFieldDefinitions,
  EMPTY_FIELD_VALUE,
  orderOptionsHierarchically,
  resolveOptionName,
  shownCustomFields,
  customFieldValue,
  type OrderedOption,
} from '@/domain/customFields';
import { Button } from '@/ui/elements/buttons/Button';
import { DateField } from '@/ui/elements/inputs/DateField';
import { DateTimeField } from '@/ui/elements/inputs/DateTimeField';
import { NumberField } from '@/ui/elements/inputs/NumberField';
import { RadioGroup } from '@/ui/elements/inputs/RadioGroup';
import { TextArea } from '@/ui/elements/inputs/TextArea';
import { TextField } from '@/ui/elements/inputs/TextField';
import { InfoTooltip } from '@/ui/elements/feedback/InfoTooltip';
import { Combobox } from '@/ui/elements/selectors/Combobox';
import { Select } from '@/ui/elements/selectors/Select';
import { LabelledValue } from '@/ui/elements/typography/LabelledValue';
import { Text } from '@/ui/elements/typography/Text';
import { EditIcon, LockIcon } from '@/ui/icons';
import { DetailCard } from '@/ui/layout/Detail/DetailCard';
import { HStack } from '@/ui/layout/Stack/HStack';
import { Stack } from '@/ui/layout/Stack/Stack';
import type { FocusTarget } from '@/ui/utils/createFocusTarget';
import {
  closingDateOnHshNote,
  contractPeriodMonths,
  contractPeriodText,
  dateText,
} from '../procurement/frame/tenderDetails';
import { createCommitDraft } from './createCommitDraft';
import {
  confirmedByText,
  fieldState,
  incotermLabel,
  contractPeriodHelp,
  incotermOptions,
  quoteDeadlineMin,
  showsContractEndDate,
  showsContractPeriod,
  showsRequiredMark,
  TERM_CHOICES,
  termChoice,
  termLabel,
  termOfChoice,
  type PlanChange,
  type PlanField,
  type TenderPlan,
} from './planDetails';
import styles from './PlanDetailsCard.module.css';

/** The tender category custom field's key (spec/procurement/plan data). */
const CATEGORY_KEY = 'tender_category';

const hint = (key: Parameters<typeof t>[0]): JSX.Element => (
  <InfoTooltip text={t(key)} />
);

export interface PlanDetailsCardProps {
  plan: TenderPlan;
  canMutate: boolean;
  /** A rejected change's message, by the field it belongs at. */
  errors: Partial<Record<PlanField, string>>;
  /**
   * Reports a change to save. `typed`: the change comes from a box that keeps
   * what was typed when the save is refused (Our reference, Notes, the
   * contract period), so a later answer from the server doesn't redraw it,
   * and the header's save status keeps its failure until it is saved again
   * or the tab is left.
   */
  onChange: (change: PlanChange, typed: boolean) => void;
  /** Opens the Edit tender window, where the description and method change. */
  onEditBasics: () => void;
  /** Focus handles for the fields a gap can name. */
  focus: Partial<Record<PlanField, FocusTarget>>;
}

/**
 * The Tender details card (spec/procurement/plan ui-surface P1): the
 * description as a value with Edit beside it, or once the tender is confirmed
 * who confirmed it and when, then the fields in one grid of three columns,
 * each taking the next free column, with Term on its own row and Notes the
 * full width. Each field is an input while its status makes it
 * editable and a read-only labelled value otherwise. Each change is reported
 * as it is made; text fields report on commit.
 */
export const PlanDetailsCard: Component<PlanDetailsCardProps> = props => {
  const status = () => props.plan.status;
  const state = (field: PlanField) =>
    fieldState(field, status(), props.canMutate);
  const editable = (field: PlanField) => state(field) === 'editable';
  const marked = (field: PlanField) =>
    showsRequiredMark(field, props.plan, props.canMutate);

  const reference = createCommitDraft(
    () => props.plan.reference ?? '',
    value => props.onChange({ field: 'reference', value }, true)
  );
  const notes = createCommitDraft(
    () => props.plan.notes ?? '',
    value => props.onChange({ field: 'notes', value }, true)
  );

  // TO-DO: `surface="panel"` goes with the tender page's `shaded` body. Remove
  // it once the panel is every card's look on a page body (#2172).
  return (
    <DetailCard
      surface="panel"
      title={t('tender.plan.details-title')}
      titleHidden
      testId="tender-plan-details"
    >
      <div class={styles.grid}>
        <div class={styles.fullRow}>
          <HStack justify="between" align="start" wrap>
            <LabelledValue
              label={t('label.description')}
              class={styles.description}
            >
              <span
                class={styles.headline}
                data-testid="tender-plan-description"
              >
                {props.plan.description || EMPTY_FIELD_VALUE}
              </span>
            </LabelledValue>
            <Show when={editable('description')}>
              <Button
                variant="ghost"
                size="small"
                icon={<EditIcon />}
                data-testid="tender-plan-edit-basics"
                onClick={() => props.onEditBasics()}
              >
                {t('button.edit')}
              </Button>
            </Show>
            {/* In Edit's place once confirmed: it says why the fields below
                are read only, and wraps under the description on a narrow
                card. */}
            <Show when={confirmedByText(props.plan)}>
              {text => (
                <Text
                  as="span"
                  variant="bodySmall"
                  class={styles.confirmedBy}
                  data-testid="tender-plan-confirmed-by"
                >
                  <LockIcon />
                  {text()}
                </Text>
              )}
            </Show>
          </HStack>
        </div>

        <Show
          when={editable('reference')}
          fallback={
            <LabelledValue
              label={
                <>
                  {t('label.our-reference')}{' '}
                  {hint('tender.plan.reference-hint')}
                </>
              }
            >
              {props.plan.reference || EMPTY_FIELD_VALUE}
            </LabelledValue>
          }
        >
          <TextField
            label={t('label.our-reference')}
            labelInfo={hint('tender.plan.reference-hint')}
            value={reference.draft()}
            error={props.errors.reference}
            data-testid="tender-plan-reference"
            onInput={e => reference.onInput(e.currentTarget.value)}
            onFocus={reference.onFocus}
            onBlur={reference.onBlur}
            onKeyDown={e => e.key === 'Enter' && reference.onEnter()}
          />
        </Show>

        <Show
          when={editable('advertiseDate')}
          fallback={
            <LabelledValue
              label={
                <>
                  {t('tender.plan.advertise-date')}{' '}
                  {hint('tender.plan.advertise-date-hint')}
                </>
              }
            >
              {props.plan.plannedAdvertisementDatetime
                ? localisedDateTime(props.plan.plannedAdvertisementDatetime)
                : EMPTY_FIELD_VALUE}
            </LabelledValue>
          }
        >
          <DateTimeField
            label={t('tender.plan.advertise-date')}
            labelInfo={hint('tender.plan.advertise-date-hint')}
            required={marked('advertiseDate')}
            value={props.plan.plannedAdvertisementDatetime}
            error={props.errors.advertiseDate}
            focusTarget={props.focus.advertiseDate}
            testId="tender-plan-advertise-date"
            onChange={value => {
              if (value !== props.plan.plannedAdvertisementDatetime)
                props.onChange({ field: 'advertiseDate', value }, false);
            }}
          />
        </Show>

        <Show
          when={editable('quoteDeadline')}
          fallback={
            <Stack gap="sm">
              <LabelledValue
                label={
                  <>
                    {t('tender.plan.quote-deadline')}{' '}
                    {hint('tender.plan.quote-deadline-hint')}
                  </>
                }
              >
                {props.plan.responseDeadlineDatetime
                  ? localisedDateTime(props.plan.responseDeadlineDatetime)
                  : EMPTY_FIELD_VALUE}
              </LabelledValue>
              {/* Once uploaded, HSH owns the closing date. */}
              <Show when={closingDateOnHshNote(props.plan)}>
                {note => (
                  <Text
                    variant="bodySmall"
                    data-testid="tender-plan-deadline-on-hsh"
                  >
                    {note()}
                  </Text>
                )}
              </Show>
            </Stack>
          }
        >
          <DateTimeField
            label={t('tender.plan.quote-deadline')}
            labelInfo={hint('tender.plan.quote-deadline-hint')}
            required={marked('quoteDeadline')}
            value={props.plan.responseDeadlineDatetime}
            min={quoteDeadlineMin(props.plan.plannedAdvertisementDatetime)}
            error={props.errors.quoteDeadline}
            focusTarget={props.focus.quoteDeadline}
            testId="tender-plan-quote-deadline"
            onChange={value => {
              if (value !== props.plan.responseDeadlineDatetime)
                props.onChange({ field: 'quoteDeadline', value }, false);
            }}
          />
        </Show>

        <Show
          when={editable('incoterm')}
          fallback={
            <LabelledValue
              label={
                <>
                  {t('tender.plan.incoterm')}{' '}
                  {hint('tender.plan.incoterm-hint')}
                </>
              }
            >
              {props.plan.incoterm
                ? incotermLabel(props.plan.incoterm)
                : EMPTY_FIELD_VALUE}
            </LabelledValue>
          }
        >
          <Select
            label={t('tender.plan.incoterm')}
            labelInfo={hint('tender.plan.incoterm-hint')}
            required={marked('incoterm')}
            options={incotermOptions()}
            value={props.plan.incoterm ?? undefined}
            placeholder={t('tender.plan.incoterm-placeholder')}
            error={props.errors.incoterm}
            focusTarget={props.focus.incoterm}
            testId="tender-plan-incoterm"
            onValueChange={value =>
              props.onChange(
                {
                  field: 'incoterm',
                  value: value as NonNullable<TenderPlan['incoterm']>,
                },
                false
              )
            }
          />
        </Show>

        <CategoryField {...props} editable={editable('category')} />

        {/* Term on its own row, across two columns while there are three. */}
        <div class={styles.termChoice}>
          <Show
            when={editable('term')}
            fallback={
              <LabelledValue
                label={
                  <>
                    {t('label.term')} {hint('tender.plan.term-choice-hint')}
                  </>
                }
              >
                {props.plan.term
                  ? termLabel(props.plan.term)
                  : EMPTY_FIELD_VALUE}
              </LabelledValue>
            }
          >
            <RadioGroup
              label={t('label.term')}
              labelInfo={hint('tender.plan.term-choice-hint')}
              orientation="horizontal"
              fieldLayout
              options={TERM_CHOICES}
              value={termChoice(props.plan.term)}
              error={props.errors.term}
              onChange={choice =>
                props.onChange(
                  { field: 'term', value: termOfChoice(choice) },
                  false
                )
              }
            />
          </Show>
        </div>

        <Show when={showsContractPeriod(props.plan.term)}>
          <ContractPeriod
            plan={props.plan}
            editable={editable('contractPeriod')}
            error={props.errors.contractPeriod}
            focus={props.focus.contractPeriod}
            onChange={months =>
              props.onChange({ field: 'contractPeriod', value: months }, true)
            }
          />
        </Show>

        <Show when={showsContractEndDate(props.plan.term)}>
          <Show
            when={editable('contractEndDate')}
            fallback={
              <LabelledValue label={t('tender.plan.term-contract-end-date')}>
                {dateText(props.plan.contractEndDate) || EMPTY_FIELD_VALUE}
              </LabelledValue>
            }
          >
            <DateField
              label={t('tender.plan.term-contract-end-date')}
              value={props.plan.contractEndDate}
              error={props.errors.contractEndDate}
              ref={el => props.focus.contractEndDate?.ref(el)}
              testId="tender-plan-contract-end-date"
              onChange={value => {
                if (value !== props.plan.contractEndDate)
                  props.onChange({ field: 'contractEndDate', value }, false);
              }}
            />
          </Show>
        </Show>

        <div class={styles.fullRow}>
          <Show
            when={editable('notes')}
            fallback={
              <LabelledValue label={t('label.notes')}>
                {props.plan.notes || EMPTY_FIELD_VALUE}
              </LabelledValue>
            }
          >
            <TextArea
              label={t('label.notes')}
              rows={3}
              helperText={t('tender.plan.notes-helper')}
              value={notes.draft()}
              error={props.errors.notes}
              data-testid="tender-plan-notes"
              onInput={e => notes.onInput(e.currentTarget.value)}
              onFocus={notes.onFocus}
              onBlur={notes.onBlur}
            />
          </Show>
        </div>
      </div>
    </DetailCard>
  );
};

/**
 * Category: the tender scope's category custom field as an option lookup.
 * Hidden when the deployment hides the field (or defines none).
 */
const CategoryField = (
  props: PlanDetailsCardProps & { editable: boolean }
): JSX.Element => {
  const reader = customFieldDefinitions('tender');
  const def = createMemo(() =>
    shownCustomFields(reader.noSuspense()).find(d => d.key === CATEGORY_KEY)
  );
  const current = () => {
    const value = customFieldValue(props.plan.customFields, CATEGORY_KEY);
    return typeof value === 'string' ? value : '';
  };
  // A deleted option already stored stays listed, so its name still shows.
  const items = (): OrderedOption[] =>
    orderOptionsHierarchically(
      (def()?.options ?? []).filter(
        option => !option.deletedDatetime || option.id === current()
      )
    );
  return (
    <Show when={def()}>
      {definition => (
        <Show
          when={props.editable}
          fallback={
            <LabelledValue
              label={
                <>
                  {t('label.category')} {hint('tender.plan.category-hint')}
                </>
              }
            >
              {current()
                ? resolveOptionName(definition(), current())
                : EMPTY_FIELD_VALUE}
            </LabelledValue>
          }
        >
          <Combobox<OrderedOption>
            label={t('label.category')}
            labelInfo={hint('tender.plan.category-hint')}
            placeholder={t('label.none')}
            items={items()}
            itemToString={o => o.option.name}
            itemToValue={o => o.option.id}
            value={current() || undefined}
            selectedItem={items().find(o => o.option.id === current())}
            error={props.errors.category}
            inputTestId="tender-plan-category"
            filter={(o, input) =>
              o.option.name.toLowerCase().includes(input.toLowerCase())
            }
            renderItem={o => (
              <span style={{ 'padding-inline-start': `${o.depth}rem` }}>
                {o.option.name}
              </span>
            )}
            onChange={item => {
              const id = item?.option.id ?? null;
              if (id !== (current() || null))
                props.onChange(
                  { field: 'category', key: CATEGORY_KEY, value: id },
                  false
                );
            }}
          />
        </Show>
      )}
    </Show>
  );
};

/**
 * The contract period: one box, in whole months from 1, with the months shown
 * as years and months under it. What is typed is held and saved when the box
 * is left; an emptied box clears the period.
 */
const ContractPeriod = (props: {
  plan: TenderPlan;
  editable: boolean;
  error: string | undefined;
  focus: FocusTarget | undefined;
  onChange: (months: number | undefined) => void;
}): JSX.Element => {
  const saved = createMemo(() => contractPeriodMonths(props.plan));
  const [months, setMonths] = createSignal(saved());
  let active = false;
  createEffect(
    on(
      saved,
      value => {
        if (!active) setMonths(value);
      },
      { defer: true }
    )
  );
  return (
    <Show
      when={props.editable}
      fallback={
        <LabelledValue label={t('tender.plan.term-contract-period')}>
          {contractPeriodText(props.plan) || EMPTY_FIELD_VALUE}
        </LabelledValue>
      }
    >
      <NumberField
        label={t('tender.plan.term-contract-period')}
        endAdornment={t('label.months')}
        helperText={contractPeriodHelp(months())}
        value={months()}
        min={1}
        decimalLimit={0}
        ref={el => props.focus?.ref(el)}
        error={props.error}
        data-testid="tender-plan-period-months"
        onChange={setMonths}
        onFocus={() => {
          active = true;
        }}
        onBlur={() => {
          active = false;
          if (months() !== saved()) props.onChange(months());
        }}
      />
    </Show>
  );
};
