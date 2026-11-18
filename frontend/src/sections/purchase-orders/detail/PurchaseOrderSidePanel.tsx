import { Show, type Component } from 'solid-js';
import { createStore } from 'solid-js/store';
import { t, localisedDate } from '@/intl';
import {
  SidePanelSection,
  SidePanelActions,
} from '@/ui/layout/SidePanel/SidePanel';
import { FieldRow } from '@/ui/elements/inputs/FieldRow';
import { TextArea } from '@/ui/elements/inputs/TextArea';
import { NumberField } from '@/ui/elements/inputs/NumberField';
import { CurrencyField } from '@/ui/elements/inputs/CurrencyField';
import { DateField } from '@/ui/elements/inputs/DateField';
import { NameSearch, type NameSeed } from '@/domain/name';
import { ShippingMethodSelect } from '@/domain/shippingMethod';
import { createDebouncedField } from '@/domain/debouncedEdit';
import {
  CancelPurchaseOrderAction,
  DeletePurchaseOrderAction,
} from './actions';
import type { PurchaseOrderInfoFragment } from './purchaseOrderDetail.generated';
import {
  sentDayToWire,
  sentWireToDay,
  type PurchaseOrderFieldEdit,
  type PurchaseOrderPatch,
  type SaveFieldResult,
} from './purchaseOrderEdit';
import { formatCurrency } from '@/intl/currency';
import { orderTotals } from './purchaseOrderPricing';
import {
  canCancel,
  canDelete,
  canEnterSentDate,
  canRecordPostSendingDates,
} from './purchaseOrderLadder';
import type { PurchaseOrderStatus } from '../purchaseOrderStatus';

export interface PurchaseOrderSidePanelProps {
  storeId: string;
  node: PurchaseOrderInfoFragment;
  /** How many lines the order has — with none, it has no totals to show. */
  lineCount: number;
  /** True once the order is Sent, Finalised or Cancelled (the comment and
   *  the panel's three dates follow their own gates). Also true for a user
   *  without the change permission. */
  disabled: boolean;
  /** The user lacks the change permission: every field closes, the comment
   *  and the three dates included. */
  readOnly: boolean;
  /** Why Delete is withheld when the user lacks the change permission. */
  editReason?: string | undefined;
  edit: PurchaseOrderFieldEdit;
  /** Resolves with the verdict, so a refusal can be reported at the field. */
  onSaveField: (patch: PurchaseOrderPatch) => Promise<SaveFieldResult>;
  onDeleted: () => void;
  /** The order was cancelled — the screen re-reads it and its lines. */
  onCancelled: () => void;
}

// The fields whose control can carry an inline error (ui-standards/inputs.md §
// server-bound input: a failed save is surfaced at the field, and the entered
// value kept).
type ReportingField =
  'sentDatetime' | 'contractSignedDate' | 'advancePaidDate' | 'donorId';

/*
 * The detail side panel (spec/purchase-orders S9): three sections — Pricing,
 * Other, Dates — and two actions, composed per ui/docs/SIDE_PANEL.md.
 *
 * Delete leaves for the list only once the deletion has succeeded (rules §
 * deleting from the screen; DeletePurchaseOrderAction). Cancel is the one
 * state move the footer ladder never offers — a terminal branch off Sent —
 * so it lives here (rules § cancellation; CancelPurchaseOrderAction).
 */
export const PurchaseOrderSidePanel: Component<
  PurchaseOrderSidePanelProps
> = props => {
  const currency = () => props.node.currency?.code;

  // A save's refusal, keyed to the field it was made from; cleared by the next
  // save of that field that lands. Nothing else reports it — the domain's
  // rejection names no cause (contract ⚠️), so without this a refused date
  // would simply fail to stick.
  const [saveErrors, setSaveErrors] = createStore<
    Partial<Record<ReportingField, string>>
  >({});
  const save = async (field: ReportingField, patch: PurchaseOrderPatch) => {
    const result = await props.onSaveField(patch);
    // No message = already up in a global modal (permission or transport).
    setSaveErrors(field, result.ok ? undefined : result.message);
  };

  const money = (value: number) => formatCurrency(value, currency());

  // The two discounts save as they are typed. Each shows its own draft while
  // it is being edited and the order's figure otherwise — so the other one
  // follows the save, an answer to an earlier keystroke can't land over a
  // later one, and once left an amount shows what the server made of it
  // (createDebouncedField).
  const discountPercentage = createDebouncedField({
    value: () => props.node.supplierDiscountPercentage ?? undefined,
    save: (value: number | undefined) =>
      props.onSaveField({ supplierDiscountPercentage: value ?? 0 }),
  });
  const discountAmount = createDebouncedField({
    value: () => props.node.supplierDiscountAmount,
    save: (value: number) =>
      props.onSaveField({ supplierDiscountAmount: value }),
  });

  const status = () => props.node.status as PurchaseOrderStatus;
  const datesDisabled = () =>
    props.readOnly || !canRecordPostSendingDates(status());
  const moment = (value: string | null | undefined) =>
    value ? localisedDate(value) : '-';
  const sentDay = () => sentWireToDay(props.node.sentDatetime);

  const selectedDonor = (): NameSeed | undefined => {
    const donor = props.node.donor;
    return donor
      ? {
          id: donor.id,
          name: donor.name,
        }
      : undefined;
  };

  // The subtotal is what an entered discount AMOUNT is converted against —
  // and the service DISCARDS an amount entered while it is zero (contract § an
  // order's own screen, confirmed live). So the amount input closes at a zero
  // subtotal rather than taking an edit the server will silently drop; the
  // percentage input stays open, since it is the figure actually stored.
  // One source with the totals band below the lines, so the two surfaces
  // cannot drift (rules § pricing and totals).
  const totals = () => orderTotals(props.node);
  const subtotal = () => totals().subtotal;
  // An order with no lines has NO totals — the server fabricates 0.0 for both
  // (contract ⚠️), so the line count decides whether a figure exists at all
  // (rules § pricing and totals).
  const total = (value: number): string =>
    props.lineCount === 0 ? '-' : money(value);

  return (
    <>
      <SidePanelSection value="pricing" title={t('title.pricing')} collapsible>
        {/* The order's undiscounted total — undiscounted by the SUPPLIER
            discount only: it already nets off every line's own discount
            (contract ⚠️ the field called "before discount"). */}
        <FieldRow
          label={t('label.cost-subtotal')}
          readOnly
          valueTestId="cost-subtotal-value"
        >
          {total(subtotal())}
        </FieldRow>

        {/* The two discount inputs are two views of ONE stored figure: only
            the percentage is stored, and an amount is converted against the
            subtotal as it stands. */}
        <FieldRow label={t('label.supplier-discount-percentage')}>
          <NumberField
            label={t('label.supplier-discount-percentage')}
            hideLabel
            data-testid="supplier-discount-percentage-input"
            size="small"
            width="compact"
            endAdornment="%"
            min={0}
            max={100}
            decimalLimit={2}
            emptyValue={0}
            value={discountPercentage.value()}
            disabled={props.disabled}
            onChange={value => discountPercentage.set(value ?? 0)}
            onFocus={discountPercentage.onFocus}
            onBlur={discountPercentage.onBlur}
          />
        </FieldRow>

        <FieldRow label={t('label.supplier-discount-amount')}>
          <CurrencyField
            label={t('label.supplier-discount-amount')}
            hideLabel
            data-testid="supplier-discount-amount-input"
            size="small"
            width="compact"
            currency={currency()}
            min={0}
            emptyValue={0}
            value={discountAmount.value()}
            disabled={props.disabled || subtotal() === 0}
            onChange={value => discountAmount.set(value ?? 0)}
            onFocus={discountAmount.onFocus}
            onBlur={discountAmount.onBlur}
          />
        </FieldRow>

        {/* The discounted total — the same figure the totals band reads as
            Order total. */}
        <FieldRow
          label={t('label.cost-final')}
          readOnly
          valueTestId="cost-final-value"
        >
          <strong>{total(totals().total)}</strong>
        </FieldRow>
      </SidePanelSection>

      <SidePanelSection value="other" title={t('heading.other')} collapsible>
        <FieldRow label={t('label.donor')}>
          <NameSearch
            label={t('label.donor')}
            hideLabel
            size="small"
            storeId={props.storeId}
            role="donor"
            inputTestId="donor-search-input"
            selected={selectedDonor()}
            disabled={props.disabled}
            // Clearable, and clearing is a real edit: the field is nullable and
            // is cleared through the wrapper, never by omission (contract § an
            // order's own screen).
            error={saveErrors.donorId}
            onSelect={name =>
              void save('donorId', { donorId: { value: name?.id ?? null } })
            }
          />
        </FieldRow>

        <FieldRow label={t('label.shipping-method')}>
          <ShippingMethodSelect
            label={t('label.shipping-method')}
            hideLabel
            inputTestId="shipping-method-input"
            size="small"
            // The order stores the method's NAME, not its id, so the selected
            // option is matched by what was stored.
            value={props.node.shippingMethod ?? undefined}
            disabled={props.disabled}
            onChange={method =>
              void props.onSaveField({ shippingMethod: method?.method ?? '' })
            }
          />
        </FieldRow>

        {/* The ONE field editable in every state, the closed ones included
            (rules § what may be changed, and when) — so it never takes
            `props.disabled`. Confirmed live on a Finalised order. */}
        <FieldRow label={t('label.comment')} align="first-line">
          <TextArea
            label={t('label.comment')}
            hideLabel
            data-testid="comment-field"
            disabled={props.readOnly}
            value={props.edit.state.comment}
            onInput={e => props.edit.setField('comment', e.currentTarget.value)}
            onBlur={() => props.edit.flush()}
          />
        </FieldRow>
      </SidePanelSection>

      <SidePanelSection value="dates" title={t('label.dates')} collapsible>
        {/* The confirmation moment can be changed NOWHERE on this screen, so
            it reads as a value rather than a disabled picker
            (ui-standards/detail-views.md § never-editable fields are never
            disabled controls). It is also the gate on the currency. */}
        <FieldRow
          label={t('label.confirmed')}
          readOnly
          valueTestId="confirmed-datetime-value"
        >
          {moment(props.node.confirmedDatetime)}
        </FieldRow>

        {/* Taken by hand until the order is Sent, read from then on: entering
            Sent stamps the actual moment over whatever was entered (rules §
            what may be changed, and when). A DateTime on the wire, a DAY here
            — written as UTC midnight and read back as its UTC day
            (purchaseOrderEdit.ts). */}
        <FieldRow label={t('label.po-sent')}>
          <Show
            when={canEnterSentDate(status())}
            fallback={
              <span data-testid="sent-datetime-value">{moment(sentDay())}</span>
            }
          >
            <DateField
              label={t('label.po-sent')}
              hideLabel
              size="small"
              width="compact"
              testId="po-sent-field"
              value={sentDay()}
              disabled={props.readOnly}
              error={saveErrors.sentDatetime}
              onChange={value =>
                void save('sentDatetime', {
                  sentDatetime: { value: value ? sentDayToWire(value) : null },
                })
              }
            />
          </Show>
        </FieldRow>

        {/* These two dates record what happens AFTER sending, so they stay
            open on a Sent order and close only once it is Finalised (rules §
            what may be changed, and when) — neither takes `props.disabled`. */}
        <FieldRow label={t('label.contract-signed')}>
          <DateField
            label={t('label.contract-signed')}
            hideLabel
            size="small"
            width="compact"
            testId="contract-signed-field"
            value={props.node.contractSignedDate ?? undefined}
            disabled={datesDisabled()}
            error={saveErrors.contractSignedDate}
            onChange={value =>
              void save('contractSignedDate', {
                contractSignedDate: { value: value ?? null },
              })
            }
          />
        </FieldRow>

        <FieldRow label={t('label.advance-paid')}>
          <DateField
            label={t('label.advance-paid')}
            hideLabel
            size="small"
            width="compact"
            testId="advance-paid-field"
            value={props.node.advancePaidDate ?? undefined}
            disabled={datesDisabled()}
            error={saveErrors.advancePaidDate}
            onChange={value =>
              void save('advancePaidDate', {
                advancePaidDate: { value: value ?? null },
              })
            }
          />
        </FieldRow>
      </SidePanelSection>

      <SidePanelSection value="actions" title={t('heading.actions')}>
        <SidePanelActions>
          <DeletePurchaseOrderAction
            storeId={props.storeId}
            orderId={props.node.id}
            orderNumber={props.node.number}
            disabled={!canDelete(status())}
            disabledReason={canDelete(status()) ? props.editReason : undefined}
            onDeleted={props.onDeleted}
          />
          {/* Present on a Sent order alone: before Sent an order is deleted
              instead, and Finalised or Cancelled is final (rules §
              cancellation). */}
          <CancelPurchaseOrderAction
            storeId={props.storeId}
            orderId={props.node.id}
            offered={canCancel(status())}
            onCancelled={props.onCancelled}
          />
        </SidePanelActions>
      </SidePanelSection>
    </>
  );
};
