import { createSignal, type Accessor } from 'solid-js';
import { createStore } from 'solid-js/store';
import { formatCurrency, t, type LocaleKey } from '@/intl';
import type { TenderStatus } from '../procurement/frame/tenderSteps';
import { canChangeLines, type TenderLine } from './itemsList';
import {
  emptyQuantity,
  packSizeEntered,
  packsEntered,
  quantityFromLine,
  quantityInput,
  sameQuantity,
  totalEntered,
  type QuantityDraft,
} from './lineQuantity';
import type { WindowOutcome } from './lineWindows';
import type {
  InsertTenderLineResult,
  InsertTenderLineVariables,
  TenderItemHistoryResult,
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
 * The store's history of the line's item: the last purchase, the average
 * price and its use over two years. A value with no data is null.
 */
export type ItemHistory = TenderItemHistoryResult['tenderItemHistory'];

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

const LOCKED_STATUSES: readonly TenderStatus[] = [
  'CONFIRMED',
  'ADVERTISED',
  'RESPONSES_RECEIVED',
  'EVALUATION',
  'NEGOTIATION_AND_AWARD',
];

/**
 * The window's locked notice: lines are locked from Confirmed until
 * Finalised, where the page's finalised notice takes over (core S5).
 */
export const showsLineLockedNotice = (status: TenderStatus): boolean =>
  LOCKED_STATUSES.includes(status);

export type OpeningField = 'item' | 'total' | 'internalComment';

/**
 * Where the window opens: a new line on the item search, an existing line on
 * its total, the number to enter, and a line of a confirmed tender on the
 * internal comment. A window with nothing to change opens on no field.
 */
export const openingField = (
  isNew: boolean,
  fields: LineFieldStates
): OpeningField | undefined => {
  if (isNew) return fields.item ? 'item' : undefined;
  if (fields.quantity) return 'total';
  if (fields.internalComment) return 'internalComment';
  return undefined;
};

/**
 * Whether the window is at its working size: a new line opens small, the item
 * search alone, and grows once an item is picked; a line already on the tender
 * opens grown. It never shrinks back while open, so Save & next on a new line
 * keeps the size (OMS-REG-PRCM-ITM-02.12).
 */
export const windowGrown = (
  grown: boolean,
  isNew: boolean,
  picked: boolean
): boolean => grown || !isNew || picked;

/** Where the line is in the tender: "Line 5 of 8", or "Line 9" if new. */
export type LinePosition = { line: number; of?: number };

export const linePosition = (
  line: Pick<TenderLine, 'lineNumber'> | undefined,
  lineCount: number
): LinePosition =>
  line ? { line: line.lineNumber, of: lineCount } : { line: lineCount + 1 };

/**
 * The "Last bought in packs of n" hint offers Use when that pack size isn't
 * the one entered and the quantity can still change.
 */
export const offersLastPackSize = (
  lastPackSize: number | null | undefined,
  packSize: number | undefined,
  canChange: boolean
): lastPackSize is number =>
  canChange && lastPackSize != null && lastPackSize !== packSize;

/** A history price offered as a link that fills the estimated price. */
export type PriceReference = {
  kind: 'last-purchase' | 'average';
  price: number;
};

/**
 * The prices under the estimated price: the last purchase's and the 12-month
 * average, each left out when there is none.
 */
export const priceReferences = (
  history: ItemHistory | undefined
): PriceReference[] => {
  const references: PriceReference[] = [];
  if (history?.lastPurchasePricePerUnit != null)
    references.push({
      kind: 'last-purchase',
      price: history.lastPurchasePricePerUnit,
    });
  if (history?.averagePricePerUnit12Months != null)
    references.push({
      kind: 'average',
      price: history.averagePricePerUnit12Months,
    });
  return references;
};

/**
 * The change in use from the earlier year to the later, as a whole percentage,
 * or `undefined` when either year has no record or nothing was used the year
 * before.
 */
export const usageChange = (
  history: Pick<ItemHistory, 'usedLast12Months' | 'usedPrior12Months'>
): number | undefined => {
  const { usedLast12Months: last, usedPrior12Months: prior } = history;
  if (last == null || prior == null || prior === 0) return undefined;
  return Math.round((last / prior - 1) * 100);
};

/** Whether the store has any record of the item's use to show. */
export const hasUsageHistory = (history: ItemHistory | undefined): boolean =>
  history != null &&
  (history.averageMonthlyConsumption != null ||
    history.usedLast12Months != null ||
    history.usedPrior12Months != null);

/** Where the read of the item's history stands. */
export type HistoryRead = 'loading' | 'failed' | 'read';

/**
 * What Usage history shows: that the history is loading or couldn't be read,
 * rather than that no use is recorded (OMS-REG-PRCM-ITM-11.13); the figures;
 * or, with no record of use, that none is recorded (OMS-REG-PRCM-ITM-11.9).
 */
export const usageShown = (
  read: HistoryRead | undefined,
  history: ItemHistory | undefined
): 'loading' | 'failed' | 'none' | 'history' => {
  if (read === 'loading' || read === 'failed') return read;
  return hasUsageHistory(history) ? 'history' : 'none';
};

/**
 * Whether the closed Estimated price card shows the price: once one is set,
 * a price of 0 included (OMS-REG-PRCM-ITM-04.18).
 */
export const showsClosedPrice = (price: number | undefined): price is number =>
  price !== undefined;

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
 * its problem names; refusals about the tender itself go to the banner.
 */
export const refusalPlace = (error: LineError): RefusalPlace => {
  switch (error.__typename) {
    case 'TenderLineInvalidQuantity':
      return error.problem.startsWith('TOTAL_QUANTITY_')
        ? 'total'
        : error.problem === 'PACK_SIZE_NOT_POSITIVE'
          ? 'packSize'
          : 'packs';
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

/**
 * A footer action that saves the line: Save, or a step. Save & next on a new
 * line adds it and clears the window for the next item.
 */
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
   * Makes the id a new line is added under: called when the window opens and
   * after each line Save & next adds, so a retried save sends the same id and
   * the server refuses a second line rather than adding one.
   */
  createLineId: () => string;
  tenderId: string;
  /** The tender's number of lines, for "Line 5 of 8". */
  lineCount: Accessor<number>;
  status: Accessor<TenderStatus>;
  canMutate: Accessor<boolean>;
  /** The line before or after a line in the list as shown. */
  neighbour: (lineId: string, direction: StepDirection) => string | undefined;
  /** A line as the list holds it after a save. */
  lineById: (id: string) => TenderLine | undefined;
  /** Sends the save; resolves to how it went. */
  save: (request: LineSave) => Promise<WindowOutcome<LineError>>;
  /** Reads the item's history in the store; `undefined` when it can't. */
  loadHistory: (itemId: string) => Promise<ItemHistory | undefined>;
  /**
   * Called when the window moves on: to another line, or, after Save & next
   * on a new line, to a blank one.
   */
  onStepped?: (line: TenderLine | undefined) => void;
  onClose: () => void;
}

/**
 * The line window. Nothing is saved until Save, Save & previous or Save &
 * next; an untouched line saves nothing. A refusal keeps the window open with
 * the user's values and the refusal on its field; a failed request keeps it
 * open as it was. Cancel saves nothing.
 */
export const createLineWindow = (options: LineWindowOptions) => {
  let newLineId = options.createLineId();
  const [line, setLine] = createSignal<TenderLine | undefined>(options.line);
  const [item, setItem] = createSignal<PickedItem | undefined>();
  // The history of the item the window is on, once read.
  const [history, setHistory] = createSignal<ItemHistory>();
  const [historyRead, setHistoryRead] = createSignal<HistoryRead>();
  // True while the quantity is only the pack size filled in from the picked
  // item's history, so picking another item replaces it.
  let packSizeFilled = false;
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

  // Reads the item's history. Only the answer for the item still open is
  // kept, so a slow answer for an earlier item never lands on a later one.
  const loadHistory = (itemId: string, then?: (h: ItemHistory) => void) => {
    setHistory(undefined);
    setHistoryRead('loading');
    // eslint-disable-next-line solid/reactivity -- reads once, as it lands
    void options.loadHistory(itemId).then(loaded => {
      const current = line()?.itemId ?? item()?.id;
      if (current !== itemId) return;
      setHistoryRead(loaded ? 'read' : 'failed');
      if (!loaded) return;
      setHistory(loaded);
      then?.(loaded);
    });
  };
  const clearHistory = () => {
    setHistory(undefined);
    setHistoryRead(undefined);
  };
  if (options.line) loadHistory(options.line.itemId);

  /**
   * Picking an item fills in the pack size it was last bought in, when there
   * is one and no quantity has been entered yet (OMS-REG-PRCM-ITM-02.13).
   * Picking another item replaces a pack size filled in that way while the
   * quantity hasn't been changed (OMS-REG-PRCM-ITM-02.16).
   */
  const pickItem = (picked: PickedItem | undefined) => {
    setItem(picked);
    clearRefusal('item');
    if (packSizeFilled) {
      packSizeFilled = false;
      setQuantity(emptyQuantity(), 'packSize');
    }
    if (!picked) return clearHistory();
    // eslint-disable-next-line solid/reactivity -- reads once, as it lands
    loadHistory(picked.id, loaded => {
      const quantity = draft.quantity;
      const untouched =
        quantity.packSize === undefined && quantity.totalQuantity === undefined;
      if (loaded.lastPackSize == null || !untouched) return;
      setQuantity(packSizeEntered(quantity, loaded.lastPackSize), 'packSize');
      packSizeFilled = true;
    });
  };
  // The user's own changes to the quantity: from then on it is theirs.
  const setPackSize = (value: number | undefined) => {
    packSizeFilled = false;
    setQuantity(packSizeEntered(draft.quantity, value), 'packSize');
  };
  const setPacks = (value: number | undefined) => {
    packSizeFilled = false;
    setQuantity(packsEntered(draft.quantity, value), 'packs');
  };
  const setTotal = (value: number | undefined) => {
    packSizeFilled = false;
    setQuantity(totalEntered(draft.quantity, value), 'total');
  };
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
        refusalPlace(outcome.refusal),
        t(refusalKey(outcome.refusal))
      );
    if (outcome.kind !== 'done') return false;
    setSaved(savedAfterSave(saved(), current(), sent));
    return true;
  };

  /** Save: saves the line and closes the window. */
  const ok = async () => {
    if (await submit('ok')) options.onClose();
  };

  /**
   * A new line can be saved once an item is chosen (OMS-REG-PRCM-ITM-02.10),
   * and only in Planning, when the server takes new lines
   * (OMS-REG-PRCM-ITM-02.6).
   */
  const canAdd = () =>
    item() !== undefined &&
    !busy() &&
    canChangeLines(options.status(), options.canMutate());

  /** The window is on a line with a line before or after it. */
  const hasNeighbour = (direction: StepDirection): boolean => {
    const open = line();
    return (
      open !== undefined && options.neighbour(open.id, direction) !== undefined
    );
  };

  const canStep = (direction: StepDirection): boolean => {
    const open = line();
    if (!open) return direction === 'next' && canAdd();
    return !busy() && hasNeighbour(direction);
  };

  /**
   * Save & next on a new line: adds it, then clears the window for the next
   * item under a new id (OMS-REG-PRCM-ITM-02.14).
   */
  const addAndNext = async () => {
    if (!canAdd()) return;
    if (!(await submit('next'))) return;
    newLineId = options.createLineId();
    setItem(undefined);
    clearHistory();
    packSizeFilled = false;
    setSaved(newLineDraft());
    setDraft(newLineDraft());
    options.onStepped?.(undefined);
  };

  /** Save & previous or Save & next: save, then open the line before/after. */
  const step = async (direction: StepDirection) => {
    const open = line();
    if (!open) return direction === 'next' ? addAndNext() : undefined;
    if (busy()) return;
    const targetId = options.neighbour(open.id, direction);
    if (targetId === undefined) return;
    if (!(await submit(direction))) return;
    const target = options.lineById(targetId);
    if (!target) return options.onClose();
    setLine(target);
    setSaved(draftFromLine(target));
    setDraft(draftFromLine(target));
    loadHistory(target.itemId);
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
    history,
    historyRead,
    position: () => linePosition(line(), options.lineCount()),
    /** Whether the quantity hint offers Use for the last pack size. */
    offersLastPackSize: () =>
      offersLastPackSize(
        history()?.lastPackSize,
        draft.quantity.packSize,
        fields().quantity && !busy()
      ),
    canAdd,
    hasNeighbour,
    pickItem,
    setPackSize,
    setPacks,
    setTotal,
    setSupplyConditions,
    setInternalComment,
    setEstimatedPrice,
    ok,
    step,
    canStep,
    cancel: options.onClose,
  };
};
