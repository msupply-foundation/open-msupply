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
import { DateField } from '@/ui/elements/inputs/DateField';
import { DateTimeField } from '@/ui/elements/inputs/DateTimeField';
import { NumberField } from '@/ui/elements/inputs/NumberField';
import { TextArea } from '@/ui/elements/inputs/TextArea';
import { TextField } from '@/ui/elements/inputs/TextField';
import { InfoTooltip } from '@/ui/elements/feedback/InfoTooltip';
import { Combobox } from '@/ui/elements/selectors/Combobox';
import { Select } from '@/ui/elements/selectors/Select';
import { LabelledValue } from '@/ui/elements/typography/LabelledValue';
import { DetailCard } from '@/ui/layout/Detail/DetailCard';
import type { FocusTarget } from '@/ui/utils/createFocusTarget';
import { dateText } from '../procurement/frame/tenderDetails';
import { createCommitDraft } from './createCommitDraft';
import {
  fieldState,
  incotermLabel,
  incotermOptions,
  methodChoice,
  methodChoiceLabel,
  methodOptions,
  periodOf,
  quoteDeadlineMin,
  showsContractEndDate,
  showsContractPeriod,
  showsRequiredLine,
  showsRequiredMark,
  splitAtMark,
  termLabel,
  termOptions,
  type MethodChoice,
  type PeriodDraft,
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
  onChange: (change: PlanChange) => void;
  /** Focus handles for the fields a gap can name. */
  focus: Partial<Record<PlanField, FocusTarget>>;
}

/**
 * The Tender details card (spec/procurement/plan ui-surface P1): Description at
 * the full width, then three rows grouped by what the fields are about — how
 * you are buying, what suppliers are sent, your own records — then Notes. Each
 * field is an input while its status makes it editable and a read-only
 * labelled value otherwise. Each change is reported as it is made; text fields
 * report on commit.
 */
export const PlanDetailsCard: Component<PlanDetailsCardProps> = props => {
  const status = () => props.plan.status;
  const state = (field: PlanField) =>
    fieldState(field, status(), props.canMutate);
  const editable = (field: PlanField) => state(field) === 'editable';
  const marked = (field: PlanField) =>
    showsRequiredMark(field, props.plan, props.canMutate);
  const requiredLine = () => t('tender.plan.required-line');

  const reference = createCommitDraft(
    () => props.plan.reference ?? '',
    value => props.onChange({ field: 'reference', value })
  );
  const description = createCommitDraft(
    () => props.plan.description ?? '',
    value => props.onChange({ field: 'description', value })
  );
  const notes = createCommitDraft(
    () => props.plan.notes ?? '',
    value => props.onChange({ field: 'notes', value })
  );

  // TO-DO: `surface="panel"` goes with the tender page's `shaded` body. Remove
  // it once the panel is every card's look on a page body (#2172).
  return (
    <DetailCard
      surface="panel"
      title={t('tender.plan.details-title')}
      subtitle={
        <Show when={showsRequiredLine(status())}>
          <span data-testid="tender-plan-required-line">
            <Show when={splitAtMark(requiredLine())} fallback={requiredLine()}>
              {parts => (
                <>
                  {parts().before}
                  <span class={styles.requiredMark}>*</span>
                  {parts().after}
                </>
              )}
            </Show>
          </span>
        </Show>
      }
      testId="tender-plan-details"
    >
      <div class={styles.grid}>
        <div class={styles.description}>
          <Show
            when={editable('description')}
            fallback={
              <LabelledValue label={t('label.description')}>
                {/* The tender's name reads larger here too, as its input
                    does while planning. */}
                <span class={styles.headline}>
                  {props.plan.description || EMPTY_FIELD_VALUE}
                </span>
              </LabelledValue>
            }
          >
            <TextField
              label={t('label.description')}
              // Beside the label, not under the field.
              labelInfo={
                <span class={styles.labelNote}>
                  {t('tender.plan.description-helper')}
                </span>
              }
              required={marked('description')}
              size="large"
              value={description.draft()}
              error={props.errors.description}
              ref={el => props.focus.description?.ref(el)}
              data-testid="tender-plan-description"
              onInput={e => description.onInput(e.currentTarget.value)}
              onFocus={description.onFocus}
              onBlur={description.onBlur}
              onKeyDown={e => e.key === 'Enter' && description.onEnter()}
            />
          </Show>
        </div>

        {/* How you are buying: the method, the term and its contract field. */}
        <div class={styles.row}>
          <MethodField {...props} marked={marked('method')} />

          <Show
            when={editable('term')}
            fallback={
              <LabelledValue
                label={
                  <>
                    {t('label.term')} {hint('tender.plan.term-hint')}
                  </>
                }
              >
                {props.plan.term
                  ? termLabel(props.plan.term)
                  : EMPTY_FIELD_VALUE}
              </LabelledValue>
            }
          >
            <Select
              label={t('label.term')}
              labelInfo={hint('tender.plan.term-hint')}
              required={marked('term')}
              options={termOptions()}
              value={props.plan.term ?? undefined}
              placeholder={t('tender.plan.term-placeholder')}
              error={props.errors.term}
              focusTarget={props.focus.term}
              testId="tender-plan-term"
              onValueChange={value =>
                props.onChange({
                  field: 'term',
                  value: value as NonNullable<TenderPlan['term']>,
                })
              }
            />
          </Show>

          <Show when={showsContractPeriod(props.plan.term)}>
            <ContractPeriod
              plan={props.plan}
              editable={editable('contractPeriod')}
              error={props.errors.contractPeriod}
              focus={props.focus.contractPeriod}
              onChange={period =>
                props.onChange({ field: 'contractPeriod', value: period })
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
                    props.onChange({ field: 'contractEndDate', value });
                }}
              />
            </Show>
          </Show>
        </div>

        {/* What suppliers are sent: the two dates and the Incoterm. */}
        <div class={styles.row}>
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
                  props.onChange({ field: 'advertiseDate', value });
              }}
            />
          </Show>

          <Show
            when={editable('quoteDeadline')}
            fallback={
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
                  props.onChange({ field: 'quoteDeadline', value });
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
                props.onChange({
                  field: 'incoterm',
                  value: value as NonNullable<TenderPlan['incoterm']>,
                })
              }
            />
          </Show>
        </div>

        {/* Your own records, which suppliers don't see. */}
        <div class={styles.row}>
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

          <CategoryField {...props} editable={editable('category')} />
        </div>

        <div>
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
 * Method: RFQ, RFT or Direct contracting, one select while planning, else the
 * read-only value. Direct contracting needs one invited supplier or none; the
 * server refuses it with more, and its message shows under the field.
 */
const MethodField = (
  props: PlanDetailsCardProps & { marked: boolean }
): JSX.Element => {
  const choice = () => methodChoice(props.plan);
  return (
    <Show
      when={
        fieldState('method', props.plan.status, props.canMutate) === 'editable'
      }
      fallback={
        <LabelledValue
          label={
            <>
              {t('label.method')} {hint('tender.plan.method-hint')}
            </>
          }
        >
          {choice() ? methodChoiceLabel(choice()!) : EMPTY_FIELD_VALUE}
        </LabelledValue>
      }
    >
      <Select
        label={t('label.method')}
        labelInfo={hint('tender.plan.method-hint')}
        required={props.marked}
        options={methodOptions()}
        value={choice() ?? undefined}
        placeholder={t('tender.plan.method-placeholder')}
        error={props.errors.method}
        focusTarget={props.focus.method}
        testId="tender-plan-method"
        onValueChange={value =>
          props.onChange({ field: 'method', value: value as MethodChoice })
        }
      />
    </Show>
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
                props.onChange({
                  field: 'category',
                  key: CATEGORY_KEY,
                  value: id,
                });
            }}
          />
        </Show>
      )}
    </Show>
  );
};

/**
 * The contract period: years, months and days side by side, each labelled with
 * its unit, sharing the column beside the term.
 * The parts are buffered and saved together when focus leaves the group; a part
 * left empty counts as 0.
 */
const ContractPeriod = (props: {
  plan: TenderPlan;
  editable: boolean;
  error: string | undefined;
  focus: FocusTarget | undefined;
  onChange: (period: PeriodDraft) => void;
}): JSX.Element => {
  const saved = createMemo(() => periodOf(props.plan));
  const [years, setYears] = createSignal(saved().years);
  const [months, setMonths] = createSignal(saved().months);
  const [days, setDays] = createSignal(saved().days);
  let active = false;
  createEffect(
    on(
      [() => saved().years, () => saved().months, () => saved().days],
      ([y, m, d]) => {
        if (active) return;
        setYears(y);
        setMonths(m);
        setDays(d);
      },
      { defer: true }
    )
  );
  const commit = () => {
    const next = { years: years(), months: months(), days: days() };
    const was = saved();
    if (
      next.years !== was.years ||
      next.months !== was.months ||
      next.days !== was.days
    )
      props.onChange(next);
  };
  const label = () => <>{t('tender.plan.term-contract-period')}</>;
  return (
    <Show
      when={props.editable}
      fallback={
        <LabelledValue label={label()}>
          {[
            props.plan.contractPeriodYears,
            props.plan.contractPeriodMonths,
            props.plan.contractPeriodDays,
          ].some(Boolean)
            ? [
                `${props.plan.contractPeriodYears ?? 0} ${t('tender.plan.years')}`,
                `${props.plan.contractPeriodMonths ?? 0} ${t('label.months')}`,
                `${props.plan.contractPeriodDays ?? 0} ${t('label.days')}`,
              ].join(' ')
            : EMPTY_FIELD_VALUE}
        </LabelledValue>
      }
    >
      <div
        class={styles.periodParts}
        role="group"
        aria-label={t('tender.plan.term-contract-period')}
        on:focusin={() => {
          active = true;
        }}
        on:focusout={event => {
          const next = event.relatedTarget;
          if (next instanceof Node && event.currentTarget.contains(next))
            return;
          active = false;
          commit();
        }}
      >
        <NumberField
          label={t('tender.plan.years')}
          value={years()}
          min={0}
          decimalLimit={0}
          ref={el => props.focus?.ref(el)}
          error={props.error}
          data-testid="tender-plan-period-years"
          onChange={setYears}
        />
        <NumberField
          label={t('label.months')}
          value={months()}
          min={0}
          decimalLimit={0}
          data-testid="tender-plan-period-months"
          onChange={setMonths}
        />
        <NumberField
          label={t('label.days')}
          value={days()}
          min={0}
          decimalLimit={0}
          data-testid="tender-plan-period-days"
          onChange={setDays}
        />
      </div>
    </Show>
  );
};
