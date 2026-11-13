import { createSignal, type Accessor } from 'solid-js';
import { createStore } from 'solid-js/store';
import { formatCurrency, t, type LocaleKey } from '@/intl';
import type { TenderStatus } from '../procurement/frame/tenderSteps';
import {
  canChangeLines,
  showsLockedNotice,
  type TenderLine,
} from './itemsList';
import {
  emptyQuantity,
  packSizeEntered,
  packsEntered,
  quantityFromLine,
  quantityInput,
  sameQuantity,
  totalEntered,
  totalOnlyToggled,
  type QuantityDraft,
} from './lineQuantity';
import type { WindowOutcome } from './lineWindows';
import type {
  InsertTenderLineResult,
  InsertTenderLineVariables,
  UpdateTenderLineResult,
  UpdateTenderLineVariables,
} from './tenderItems.generated';

// The line window's state (spec/procurement/items ui-surface I2): adding an
// item, or seeing and changing one line's quantity and notes. The window
// renders it; it is kept here so the behaviour can be tested without a DOM.

/**
 * The quantity inputs: fractional pack sizes and totals, such as 0.1, and
 * nothing below zero. A value of zero is the server's to refuse, on its field
 * (OMS-REG-PRCM-ITM-03.9).
 */
export const QUANTITY_FIELD = { min: 0, decimalLimit: 6 } as const;

/**
 * The estimated price per unit, in the store's currency: zero or more, so a
 * negative price can't be entered (OMS-REG-PRCM-ITM-04.9). Six decimals, as a
 * price per unit is often a fraction of the currency's smallest coin.
 */
export const ESTIMATED_PRICE_FIELD = { min: 0, decimalLimit: 6 } as const;

/**
 * The estimated price as a read-only value: in the store's currency, as the
 * field shows it, to as many decimals as the field takes, or `empty` when the
 * line has none.
 */
export const estimatedPriceText = (
  price: number | undefined,
  empty: string
): string =>
  price === undefined
    ? empty
    : formatCurrency(price, undefined, ESTIMATED_PRICE_FIELD.decimalLimit);

/**
 * The internal comment's hint: suppliers never see the comment
 * (OMS-REG-PRCM-ITM-04.7).
 */
export const INTERNAL_COMMENT_HINT = 'tender.items.internal-comment-hint';

/** The item a new line is for, as the item search picks it. */
export type PickedItem = {
  id: string;
  code: string;
  name: string;
  unitName: string | null;
};

/** What the window edits: the quantity, the two notes and the price. */
export type LineDraft = {
  quantity: QuantityDraft;
  supplyConditions: string;
  internalComment: string;
  estimatedPrice: number | undefined;
};

/** Which of the line's values can be changed at the tender's status. */
export type LineFieldStates = {
  /** A new line's item, picked in the item search. */
  item: boolean;
  quantity: boolean;
  supplyConditions: boolean;
  estimatedPrice: boolean;
  internalComment: boolean;
};

/**
 * The fields the window opens as inputs (rules § editing by status): every
 * one in Planning, only the internal comment from Confirmed until Finalised,
 * and none once finalised or without the "create and edit tenders" ability.
 * A new line's item is locked with the quantity: once the tender has left
 * Planning the server refuses every new line (OMS-REG-PRCM-ITM-02.6).
 */
export const lineFieldStates = (
  status: TenderStatus,
  canMutate: boolean
): LineFieldStates => {
  const planning = canChangeLines(status, canMutate);
  return {
    item: planning,
    quantity: planning,
    supplyConditions: planning,
    estimatedPrice: planning,
    internalComment: canMutate && status !== 'FINALISED',
  };
};

/** The picked item as the item search labels it: its code and name. */
export const itemText = (
  item: Pick<PickedItem, 'code' | 'name'> | undefined,
  empty: string
): string => (item ? `${item.code} - ${item.name}` : empty);

/**
 * The item search is for a new line only. A line's item never changes, so an
 * existing line shows its item as the window's title.
 */
export const showsItemSearch = (isNew: boolean): boolean => isNew;

/** The window's locked notice runs from Confirmed until Finalised. */
export const showsLineLockedNotice = showsLockedNotice;

export type OpeningField = 'item' | 'packSize' | 'total' | 'internalComment';

/**
 * Where the window opens: a new line on the item search, an existing line on
 * its first quantity field, and a line of a confirmed tender on the internal
 * comment. A window with nothing to change opens on no field.
 */
export const openingField = (
  isNew: boolean,
  fields: LineFieldStates,
  totalOnly: boolean
): OpeningField | undefined => {
  if (isNew) return fields.item ? 'item' : undefined;
  if (fields.quantity) return totalOnly ? 'total' : 'packSize';
  if (fields.internalComment) return 'internalComment';
  return undefined;
};

/** The product specifications, marked as set on the item, even when empty. */
export const specificationsText = (
  specifications: string | null,
  source: string
): string => [specifications?.trim(), source].filter(Boolean).join(' ');

export const draftFromLine = (line: TenderLine): LineDraft => ({
  quantity: quantityFromLine(line),
  supplyConditions: line.supplyConditions ?? '',
  internalComment: line.internalComment ?? '',
  estimatedPrice: line.estimatedPricePerUnit ?? undefined,
});

/** A new line has no quantity, no notes and no price. */
export const newLineDraft = (): LineDraft => ({
  quantity: emptyQuantity(),
  supplyConditions: '',
  internalComment: '',
  estimatedPrice: undefined,
});

/** A blank note is no note. */
const note = (text: string): string | null => text.trim() || null;

export const insertInput = (
  id: string,
  tenderId: string,
  itemId: string,
  draft: LineDraft
): InsertTenderLineVariables['input'] => ({
  id,
  tenderId,
  itemId,
  quantity: quantityInput(draft.quantity),
  supplyConditions: note(draft.supplyConditions),
  internalComment: note(draft.internalComment),
  estimatedPricePerUnit: draft.estimatedPrice ?? null,
});

/**
 * The changes to send for an existing line: only what changed, and only the
 * fields open at the tender's status, so after confirmation only the internal
 * comment is sent. `undefined` when nothing changed.
 */
export const updateInput = (
  id: string,
  before: LineDraft,
  after: LineDraft,
  fields: LineFieldStates
): UpdateTenderLineVariables['input'] | undefined => {
  const input: UpdateTenderLineVariables['input'] = { id };
  const quantity = quantityInput(after.quantity);
  if (
    fields.quantity &&
    !sameQuantity(quantityInput(before.quantity), quantity)
  )
    input.quantity = quantity;
  if (
    fields.supplyConditions &&
    note(before.supplyConditions) !== note(after.supplyConditions)
  )
    input.supplyConditions = { value: note(after.supplyConditions) };
  if (
    fields.estimatedPrice &&
    (before.estimatedPrice ?? null) !== (after.estimatedPrice ?? null)
  )
    input.estimatedPricePerUnit = { value: after.estimatedPrice ?? null };
  if (
    fields.internalComment &&
    note(before.internalComment) !== note(after.internalComment)
  )
    input.internalComment = { value: note(after.internalComment) };
  return Object.keys(input).length > 1 ? input : undefined;
};

/**
 * The line's saved values once `sent` has been saved: the draft's value for
 * each field open at the time, and the earlier saved value for each field that
 * was closed and so not sent. A value the window holds for a closed field is
 * not saved, so it is never shown as if it were.
 */
export const savedAfterSave = (
  saved: LineDraft,
  draft: LineDraft,
  sent: LineFieldStates
): LineDraft => ({
  quantity: sent.quantity ? draft.quantity : saved.quantity,
  supplyConditions: sent.supplyConditions
    ? draft.supplyConditions
    : saved.supplyConditions,
  estimatedPrice: sent.estimatedPrice
    ? draft.estimatedPrice
    : saved.estimatedPrice,
  internalComment: sent.internalComment
    ? draft.internalComment
    : saved.internalComment,
});

/** Where a refusal is shown: on its field, or in the window's banner. */
export type RefusalPlace =
  'item' | 'packSize' | 'packs' | 'total' | 'estimatedPrice' | 'window';

/** A server refusal of a line's save. */
export type LineError =
  | Extract<
      InsertTenderLineResult['insertTenderLine'],
      { __typename: 'InsertTenderLineError' }
    >['error']
  | Extract<
      UpdateTenderLineResult['updateTenderLine'],
      { __typename: 'UpdateTenderLineError' }
    >['error'];

/**
 * The field a server refusal concerns. A quantity refusal goes to the value
 * its problem names; one about a value the window doesn't show (the pack size
 * or packs of a total-only line) goes to the banner, as do refusals about the
 * tender itself.
 */
export const refusalPlace = (
  error: LineError,
  totalOnly: boolean
): RefusalPlace => {
  switch (error.__typename) {
    case 'TenderLineInvalidQuantity': {
      const place: RefusalPlace = error.problem.startsWith('TOTAL_QUANTITY_')
        ? 'total'
        : error.problem === 'PACK_SIZE_NOT_POSITIVE'
          ? 'packSize'
          : 'packs';
      return totalOnly && place !== 'total' ? 'window' : place;
    }
    case 'TenderLineNegativeEstimatedPrice':
      return 'estimatedPrice';
    case 'TenderLineItemNotVisible':
      return 'item';
    default:
      return 'window';
  }
};

type QuantityProblem = Extract<
  LineError,
  { __typename: 'TenderLineInvalidQuantity' }
>['problem'];

/**
 * What a quantity refusal tells the user, on the field its problem names:
 * what to change rather than which rule was broken.
 */
export const QUANTITY_REFUSALS: Record<QuantityProblem, LocaleKey> = {
  PACK_SIZE_NOT_POSITIVE: 'tender.items.refusal-not-positive',
  NUMBER_OF_PACKS_NOT_POSITIVE: 'tender.items.refusal-not-positive',
  TOTAL_QUANTITY_NOT_POSITIVE: 'tender.items.refusal-not-positive',
  NUMBER_OF_PACKS_NOT_WHOLE: 'tender.items.refusal-packs-not-whole',
  NUMBER_OF_PACKS_TOO_LARGE: 'tender.items.refusal-packs-too-large',
  NUMBER_OF_PACKS_WITHOUT_PACK_SIZE:
    'tender.items.refusal-packs-without-pack-size',
  TOTAL_QUANTITY_WITHOUT_NUMBER_OF_PACKS:
    'tender.items.refusal-total-without-packs',
  TOTAL_QUANTITY_DOES_NOT_MATCH_PACKS:
    'tender.items.refusal-total-not-packs-product',
};

/**
 * The key a refusal is worded by. The server's descriptions are untranslated
 * English (issue #2018), so every refusal the line operations return has its
 * own key, and a member added to their unions fails the type check here
 * until it is given one.
 */
export const refusalKey = (error: LineError): LocaleKey => {
  switch (error.__typename) {
    case 'TenderLineInvalidQuantity':
      return QUANTITY_REFUSALS[error.problem];
    case 'TenderLineNegativeEstimatedPrice':
      return 'tender.items.refusal-negative-price';
    case 'TenderLineItemNotVisible':
      return 'tender.items.refusal-item-not-visible';
    case 'TenderNotInPlanning':
      return 'tender.items.refusal-not-in-planning';
    case 'TenderIsFinalised':
      return 'tender.items.refusal-finalised';
    case 'RecordBelongsToAnotherStore':
      return 'tender.items.refusal-another-store';
    case 'RecordAlreadyExist':
      return 'tender.items.refusal-already-added';
    case 'RecordNotFound':
      return 'messages.record-not-found';
  }
};

export type StepDirection = 'previous' | 'next';

/** A footer action that saves the line: Add line or Save, or a step. */
export type LineAction = 'ok' | StepDirection;

/**
 * The line before or after a line in the list as shown, or `undefined` at the
 * end of the list it would move past.
 */
export const neighbourId = (
  shown: readonly Pick<TenderLine, 'id'>[],
  lineId: string,
  direction: StepDirection
): string | undefined => {
  const index = shown.findIndex(line => line.id === lineId);
  if (index < 0) return undefined;
  return shown[direction === 'next' ? index + 1 : index - 1]?.id;
};

/** What a save sends: a new line, or the changes to an existing one. */
export type LineSave =
  | { kind: 'insert'; input: InsertTenderLineVariables['input'] }
  | { kind: 'update'; input: UpdateTenderLineVariables['input'] };

export interface LineWindowOptions {
  /** The line to open, or none for a new line. */
  line?: TenderLine;
  /**
   * The id a new line is added under, one per window: read once when the
   * window opens, so a retried Add sends the same id and the server refuses a
   * second line rather than adding one.
   */
  newLineId: string;
  tenderId: string;
  status: Accessor<TenderStatus>;
  canMutate: Accessor<boolean>;
  /** The line before or after a line in the list as shown. */
  neighbour: (lineId: string, direction: StepDirection) => string | undefined;
  /** A line as the list holds it after a save. */
  lineById: (id: string) => TenderLine | undefined;
  /** Sends the save; resolves to how it went. */
  save: (request: LineSave) => Promise<WindowOutcome<LineError>>;
  /** Called when the window moves on to another line. */
  onStepped?: (line: TenderLine) => void;
  onClose: () => void;
}

/**
 * The line window. Nothing is saved until Add line, Save, Save & previous or
 * Save & next; an untouched line saves nothing. A refusal keeps the window
 * open with the user's values and the refusal on its field; a failed request
 * keeps it open as it was. Cancel saves nothing.
 */
export const createLineWindow = (options: LineWindowOptions) => {
  const newLineId = options.newLineId;
  const [line, setLine] = createSignal<TenderLine | undefined>(options.line);
  const [item, setItem] = createSignal<PickedItem | undefined>();
  const [draft, setDraft] = createStore<LineDraft>(
    options.line ? draftFromLine(options.line) : newLineDraft()
  );
  // The line's values as saved: what the read-only view shows, and what a
  // save's changes are measured against.
  const [saved, setSaved] = createSignal<LineDraft>(
    options.line ? draftFromLine(options.line) : newLineDraft()
  );
  const [refusals, setRefusals] = createStore<
    Partial<Record<RefusalPlace, string>>
  >({});
  // The footer action whose save is running, if any.
  const [running, setRunning] = createSignal<LineAction>();
  const busy = () => running() !== undefined;

  const isNew = () => line() === undefined;
  const fields = () => lineFieldStates(options.status(), options.canMutate());
  const unitName = () => line()?.unitName ?? item()?.unitName ?? null;

  const clearRefusal = (place: RefusalPlace) => {
    if (refusals[place] !== undefined) setRefusals(place, undefined);
  };
  const setQuantity = (quantity: QuantityDraft, ...places: RefusalPlace[]) => {
    setDraft('quantity', quantity);
    places.forEach(clearRefusal);
  };

  const pickItem = (picked: PickedItem | undefined) => {
    setItem(picked);
    clearRefusal('item');
  };
  const setPackSize = (value: number | undefined) =>
    setQuantity(packSizeEntered(draft.quantity, value), 'packSize');
  const setPacks = (value: number | undefined) =>
    setQuantity(packsEntered(draft.quantity, value), 'packs');
  const setTotal = (value: number | undefined) =>
    setQuantity(totalEntered(draft.quantity, value), 'total');
  // Ticking or unticking changes which quantities the line has, so every
  // quantity refusal is about values that are no longer what was sent.
  const setTotalOnly = (totalOnly: boolean) =>
    setQuantity(
      totalOnlyToggled(draft.quantity, totalOnly),
      'packSize',
      'packs',
      'total'
    );
  const setSupplyConditions = (text: string) =>
    setDraft('supplyConditions', text);
  const setInternalComment = (text: string) =>
    setDraft('internalComment', text);
  const setEstimatedPrice = (value: number | undefined) => {
    setDraft('estimatedPrice', value);
    clearRefusal('estimatedPrice');
  };

  /** A copy of the draft as it stands, free of the store. */
  const current = (): LineDraft => ({
    quantity: { ...draft.quantity },
    supplyConditions: draft.supplyConditions,
    internalComment: draft.internalComment,
    estimatedPrice: draft.estimatedPrice,
  });

  const request = (): LineSave | undefined => {
    const open = line();
    if (open) {
      const input = updateInput(open.id, saved(), current(), fields());
      return input && { kind: 'update', input };
    }
    const picked = item();
    return picked
      ? {
          kind: 'insert',
          input: insertInput(newLineId, options.tenderId, picked.id, current()),
        }
      : undefined;
  };

  /** True once the line is saved, or when there was nothing to save. */
  const submit = async (action: LineAction): Promise<boolean> => {
    if (busy()) return false;
    if (isNew() && !item()) return false;
    const save = request();
    if (!save) return true;
    const sent = fields();
    setRunning(action);
    setRefusals({
      item: undefined,
      packSize: undefined,
      packs: undefined,
      total: undefined,
      estimatedPrice: undefined,
      window: undefined,
    });
    const outcome = await options.save(save);
    setRunning(undefined);
    if (outcome.kind === 'refused')
      setRefusals(
        refusalPlace(outcome.refusal, draft.quantity.totalOnly),
        t(refusalKey(outcome.refusal))
      );
    if (outcome.kind !== 'done') return false;
    setSaved(savedAfterSave(saved(), current(), sent));
    return true;
  };

  /** Add line or Save: saves the line and closes the window. */
  const ok = async () => {
    if (await submit('ok')) options.onClose();
  };

  const canStep = (direction: StepDirection): boolean => {
    const open = line();
    return (
      open !== undefined &&
      !busy() &&
      options.neighbour(open.id, direction) !== undefined
    );
  };

  /** Save & previous or Save & next: save, then open the line before/after. */
  const step = async (direction: StepDirection) => {
    const open = line();
    if (!open || busy()) return;
    const targetId = options.neighbour(open.id, direction);
    if (targetId === undefined) return;
    if (!(await submit(direction))) return;
    const target = options.lineById(targetId);
    if (!target) return options.onClose();
    setLine(target);
    setSaved(draftFromLine(target));
    setDraft(draftFromLine(target));
    options.onStepped?.(target);
  };

  return {
    line,
    item,
    draft,
    saved,
    refusals,
    busy,
    running,
    isNew,
    fields,
    unitName,
    /**
     * Add is disabled until an item is chosen (OMS-REG-PRCM-ITM-02.10), and
     * once the tender has left Planning, when the server refuses every new
     * line (OMS-REG-PRCM-ITM-02.6).
     */
    canAdd: () =>
      item() !== undefined &&
      !busy() &&
      canChangeLines(options.status(), options.canMutate()),
    pickItem,
    setPackSize,
    setPacks,
    setTotal,
    setTotalOnly,
    setSupplyConditions,
    setInternalComment,
    setEstimatedPrice,
    ok,
    step,
    canStep,
    cancel: options.onClose,
  };
};
