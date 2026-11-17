import { describe, expect, it, vi } from 'vitest';
import { createRoot, createSignal } from 'solid-js';
import { formatCurrency, formatNumber, t } from '@/intl';
import commonEn from '@/intl/locales/en/common.json';
import { processInput } from '@/ui/elements/inputs/numberFieldLogic';
import type { TenderStatus } from '../procurement/frame/tenderSteps';
import { canChangeLines, showsAddItems, type TenderLine } from './itemsList';
import {
  createLineWindow,
  draftFromLine,
  ESTIMATED_PRICE_FIELD,
  estimatedPriceText,
  INTERNAL_COMMENT_HINT,
  lineFieldStates,
  neighbourId,
  openingField,
  QUANTITY_REFUSALS,
  refusalKey,
  refusalPlace,
  savedAfterSave,
  showsItemSearch,
  showsLineLockedNotice,
  specificationsText,
  updateInput,
  type LineError,
  type LineSave,
  type LineWindowOptions,
  type PickedItem,
} from './lineWindow';
import type { WindowOutcome } from './lineWindows';

const STATUSES: TenderStatus[] = [
  'PLANNING',
  'CONFIRMED',
  'ADVERTISED',
  'RESPONSES_RECEIVED',
  'EVALUATION',
  'NEGOTIATION_AND_AWARD',
  'FINALISED',
];
const CONFIRMED_TO_AWARD = STATUSES.slice(1, 6);

const line = (overrides: Partial<TenderLine> = {}): TenderLine => ({
  id: 'l1',
  tenderId: 'tender-1',
  lineNumber: 1,
  itemId: 'item-1',
  itemCode: 'AMX250',
  itemName: 'Amoxicillin 250mg',
  unitName: 'capsule',
  productSpecifications: null,
  packSize: 10,
  numberOfPacks: 5,
  totalQuantity: 50,
  supplyConditions: null,
  internalComment: null,
  estimatedPricePerUnit: null,
  isIncomplete: false,
  isDuplicate: false,
  duplicateLineNumbers: [],
  ...overrides,
});

const amoxicillin: PickedItem = {
  id: 'item-1',
  code: 'AMX250',
  name: 'Amoxicillin 250mg',
  unitName: 'capsule',
};

const DONE = { kind: 'done' } as const;
const refused = (error: LineError): WindowOutcome<LineError> => ({
  kind: 'refused',
  refusal: error,
});

/** A line window over `lines`, in the order shown, with its save mocked. */
const openWindow = ({
  lines = [],
  status = 'PLANNING',
  canMutate = true,
  save: saveImpl = () => Promise.resolve(DONE),
  ...options
}: Partial<Omit<LineWindowOptions, 'status' | 'canMutate'>> & {
  lines?: TenderLine[];
  status?: TenderStatus;
  canMutate?: boolean;
} = {}) => {
  const save = vi.fn((request: LineSave) => saveImpl(request));
  const onClose = vi.fn();
  const onStepped = vi.fn();
  const state = createRoot(() =>
    createLineWindow({
      newLineId: 'new-line',
      tenderId: 'tender-1',
      status: () => status,
      canMutate: () => canMutate,
      neighbour: (lineId, direction) => neighbourId(lines, lineId, direction),
      lineById: id => lines.find(candidate => candidate.id === id),
      onStepped,
      onClose,
      ...options,
      save,
    })
  );
  return { state, save, onClose, onStepped };
};

describe('OMS-REG-PRCM-ITM-02.1 adding an item visible in the store adds a line for it', () => {
  it('adds a line for the picked item under the window’s new id', async () => {
    const { state, save, onClose } = openWindow();
    state.pickItem(amoxicillin);
    await state.ok();
    expect(save).toHaveBeenCalledOnce();
    const request = save.mock.calls[0]![0];
    expect(request.kind).toBe('insert');
    expect(request.input).toMatchObject({
      id: 'new-line',
      tenderId: 'tender-1',
      itemId: 'item-1',
    });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('searches the item catalogue for a new line only', () => {
    expect(showsItemSearch(true)).toBe(true);
    expect(commonEn['tender.items.item-search-placeholder']).toBe(
      'Search the item catalogue'
    );
  });
});

describe('OMS-REG-PRCM-ITM-02.2 the new line is numbered after the last line', () => {
  // The numbering is the server's: service/src/tender_line/insert/test.rs
  // (insert_tender_line_adds_a_line_with_its_details) checks the line numbers.
  // The insert input has no line number field, so this only pins that the
  // window leaves the number to the server.
  it('leaves the number to the server (the insert input has no line number)', async () => {
    const { state, save } = openWindow();
    state.pickItem(amoxicillin);
    await state.ok();
    expect(save.mock.calls[0]![0].input).not.toHaveProperty('lineNumber');
  });
});

describe('OMS-REG-PRCM-ITM-02.3 the new line has the quantity and notes entered', () => {
  it('sends what the window holds', async () => {
    const { state, save } = openWindow();
    state.pickItem(amoxicillin);
    state.setPackSize(10);
    state.setPacks(5);
    state.setSupplyConditions('Minimum 24 months shelf life');
    state.setInternalComment('Split across two suppliers');
    state.setEstimatedPrice(0.05);
    await state.ok();
    expect(save.mock.calls[0]![0].input).toEqual({
      id: 'new-line',
      tenderId: 'tender-1',
      itemId: 'item-1',
      quantity: { packSize: 10, numberOfPacks: 5, totalQuantity: 50 },
      supplyConditions: 'Minimum 24 months shelf life',
      internalComment: 'Split across two suppliers',
      estimatedPricePerUnit: 0.05,
    });
  });

  it('sends a blank note as no note', async () => {
    const { state, save } = openWindow();
    state.pickItem(amoxicillin);
    state.setSupplyConditions('   ');
    await state.ok();
    expect(save.mock.calls[0]![0].input).toMatchObject({
      supplyConditions: null,
      internalComment: null,
      estimatedPricePerUnit: null,
    });
  });
});

describe('OMS-REG-PRCM-ITM-02.4 adding an item already on the tender adds a second line', () => {
  it('adds a new line, never opening the line already there', async () => {
    const existing = line({ itemId: amoxicillin.id });
    const { state, save } = openWindow({ lines: [existing] });
    state.pickItem(amoxicillin);
    expect(state.isNew()).toBe(true);
    await state.ok();
    const request = save.mock.calls[0]![0];
    expect(request.kind).toBe('insert');
    expect(request.input.id).not.toBe(existing.id);
  });
});

describe('OMS-REG-PRCM-ITM-02.6 adding an item to a confirmed tender is rejected', () => {
  it('shows the refusal in the window and keeps it open with the values', async () => {
    const { state, onClose } = openWindow({
      save: () =>
        Promise.resolve(
          refused({
            __typename: 'TenderNotInPlanning',
            description: 'The tender is not in Planning',
          })
        ),
    });
    state.pickItem(amoxicillin);
    state.setTotalOnly(true);
    state.setTotal(100);
    await state.ok();
    expect(state.refusals.window).toBe(
      t('tender.items.refusal-not-in-planning')
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(state.item()).toEqual(amoxicillin);
    expect(state.draft.quantity.totalQuantity).toBe(100);
  });
});

const NOT_IN_PLANNING = refused({
  __typename: 'TenderNotInPlanning',
  description: 'The tender is not in Planning',
});

/**
 * A window opened in Planning on `open` (a new line when none), whose tender
 * was confirmed elsewhere: the page learns it when the save is refused for it
 * and re-reads the tender, so the refusal moves the status on to Confirmed.
 */
const openThenConfirm = (open?: TenderLine) => {
  const [status, setStatus] = createSignal<TenderStatus>('PLANNING');
  const save = vi.fn((_request: LineSave) => {
    setStatus('CONFIRMED');
    return Promise.resolve(NOT_IN_PLANNING);
  });
  const state = createRoot(() =>
    createLineWindow({
      line: open,
      newLineId: 'new-line',
      tenderId: 'tender-1',
      status,
      canMutate: () => true,
      neighbour: () => undefined,
      lineById: () => undefined,
      onClose: vi.fn(),
      save,
    })
  );
  return { state, save, status, setStatus };
};

describe('OMS-REG-PRCM-ITM-02.6 / OMS-REG-PRCM-ITM-03.10 the window locked by a refusal shows what is saved', () => {
  it('shows an existing line’s saved values, not the refused ones', async () => {
    const saved = line({
      packSize: null,
      numberOfPacks: null,
      totalQuantity: null,
      estimatedPricePerUnit: null,
    });
    const { state } = openThenConfirm(saved);
    state.setPackSize(10);
    state.setPacks(7);
    state.setEstimatedPrice(3.5);
    await state.ok();
    expect(state.refusals.window).toBe(
      t('tender.items.refusal-not-in-planning')
    );
    expect(state.fields().quantity).toBe(false);
    expect(state.saved().quantity.packSize).toBeUndefined();
    expect(state.saved().quantity.numberOfPacks).toBeUndefined();
    expect(state.saved().quantity.totalQuantity).toBeUndefined();
    expect(state.saved().estimatedPrice).toBeUndefined();
  });

  it('shows a new line’s empty values', async () => {
    const { state } = openThenConfirm();
    state.pickItem(amoxicillin);
    state.setTotalOnly(true);
    state.setTotal(100);
    state.setSupplyConditions('Cold chain');
    state.setEstimatedPrice(2);
    await state.ok();
    expect(state.fields().quantity).toBe(false);
    expect(state.saved().quantity.totalQuantity).toBeUndefined();
    expect(state.saved().supplyConditions).toBe('');
    expect(state.saved().estimatedPrice).toBeUndefined();
  });

  it('keeps the earlier values after the comment alone is saved', async () => {
    const { state, save } = openThenConfirm(line());
    state.setPackSize(12);
    await state.ok();
    save.mockResolvedValueOnce(DONE);
    state.setInternalComment('Check the lead time');
    await state.ok();
    expect(save.mock.calls[1]![0].input).toEqual({
      id: 'l1',
      internalComment: { value: 'Check the lead time' },
    });
    expect(state.saved().internalComment).toBe('Check the lead time');
    expect(state.saved().quantity.packSize).toBe(10);
  });

  it('records only the fields that were open as saved', () => {
    const before = draftFromLine(line());
    const after = {
      ...before,
      quantity: { ...before.quantity, packSize: 12 },
      supplyConditions: 'Cold chain',
      internalComment: 'Note',
    };
    expect(
      savedAfterSave(before, after, lineFieldStates('CONFIRMED', true))
    ).toEqual({ ...before, internalComment: 'Note' });
    expect(
      savedAfterSave(before, after, lineFieldStates('PLANNING', true))
    ).toEqual(after);
  });
});

describe('OMS-REG-PRCM-ITM-02.6 Add line is disabled once the tender has left Planning', () => {
  it('turns off once the refusal has moved the tender on', async () => {
    const { state } = openThenConfirm();
    state.pickItem(amoxicillin);
    expect(state.canAdd()).toBe(true);
    await state.ok();
    expect(state.canAdd()).toBe(false);
  });
});

describe('OMS-REG-PRCM-ITM-02.6 a new line’s item picker is disabled once the tender has left Planning', () => {
  it('is open in Planning only', () => {
    expect(lineFieldStates('PLANNING', true).item).toBe(true);
    for (const status of STATUSES.slice(1))
      expect(lineFieldStates(status, true).item).toBe(false);
    expect(lineFieldStates('PLANNING', false).item).toBe(false);
  });

  it('locks with the rest of the window once the refusal has moved the tender on', async () => {
    const { state } = openThenConfirm();
    state.pickItem(amoxicillin);
    expect(state.fields().item).toBe(true);
    await state.ok();
    expect(state.fields().item).toBe(false);
    expect(state.fields().quantity).toBe(false);
    expect(state.item()).toEqual(amoxicillin);
  });

  it('is not where a locked new line’s window opens', () => {
    expect(
      openingField(true, lineFieldStates('CONFIRMED', true), false)
    ).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-ITM-02.7 Add items is disabled at Confirmed and not shown once the tender is marked as sent', () => {
  it('is enabled in Planning only, shown disabled at Confirmed, and gone after', () => {
    expect(canChangeLines('PLANNING', true)).toBe(true);
    for (const status of STATUSES.slice(1)) {
      expect(canChangeLines(status, true)).toBe(false);
      expect(showsAddItems(status, true)).toBe(status === 'CONFIRMED');
    }
  });
});

describe('OMS-REG-PRCM-ITM-02.9 cancelling the window adds no line', () => {
  it('closes without saving', () => {
    const { state, save, onClose } = openWindow();
    state.pickItem(amoxicillin);
    state.setTotalOnly(true);
    state.setTotal(100);
    state.cancel();
    expect(save).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe('OMS-REG-PRCM-ITM-02.10 Add is disabled until an item is chosen', () => {
  it('turns on once an item is picked', async () => {
    const { state, save } = openWindow();
    expect(state.canAdd()).toBe(false);
    await state.ok();
    expect(save).not.toHaveBeenCalled();
    state.pickItem(amoxicillin);
    expect(state.canAdd()).toBe(true);
  });
});

describe('OMS-REG-PRCM-ITM-03.9 a value of zero or less is rejected', () => {
  it('shows a quantity refusal on the value its problem names', () => {
    const quantity = (
      problem: Extract<
        LineError,
        { __typename: 'TenderLineInvalidQuantity' }
      >['problem']
    ): LineError => ({
      __typename: 'TenderLineInvalidQuantity',
      description: 'invalid',
      problem,
    });
    expect(refusalPlace(quantity('PACK_SIZE_NOT_POSITIVE'), false)).toBe(
      'packSize'
    );
    expect(refusalPlace(quantity('NUMBER_OF_PACKS_NOT_POSITIVE'), false)).toBe(
      'packs'
    );
    expect(refusalPlace(quantity('NUMBER_OF_PACKS_NOT_WHOLE'), false)).toBe(
      'packs'
    );
    expect(refusalPlace(quantity('TOTAL_QUANTITY_NOT_POSITIVE'), false)).toBe(
      'total'
    );
    expect(refusalPlace(quantity('TOTAL_QUANTITY_NOT_POSITIVE'), true)).toBe(
      'total'
    );
    // A total-only line shows no pack size or packs, so their refusal goes to
    // the window's banner.
    expect(refusalPlace(quantity('PACK_SIZE_NOT_POSITIVE'), true)).toBe(
      'window'
    );
  });

  it('keeps the window open with the refused value on its field', async () => {
    const { state, onClose } = openWindow({
      lines: [line()],
      line: line(),
      save: () =>
        Promise.resolve(
          refused({
            __typename: 'TenderLineInvalidQuantity',
            description: 'The pack size must be greater than zero',
            problem: 'PACK_SIZE_NOT_POSITIVE',
          })
        ),
    });
    state.setPackSize(0);
    await state.ok();
    expect(state.refusals.packSize).toBe(
      t('tender.items.refusal-not-positive')
    );
    expect(state.draft.quantity.packSize).toBe(0);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('OMS-REG-PRCM-ITM-03.3 total quantity only clears the quantity refusals', () => {
  const refusing = (
    problem: 'TOTAL_QUANTITY_DOES_NOT_MATCH_PACKS' | 'NUMBER_OF_PACKS_NOT_WHOLE'
  ) =>
    openWindow({
      line: line(),
      save: () =>
        Promise.resolve(
          refused({
            __typename: 'TenderLineInvalidQuantity',
            description: 'The quantity is refused',
            problem,
          })
        ),
    });

  it('clears a refusal on the total when the box is ticked', async () => {
    const { state } = refusing('TOTAL_QUANTITY_DOES_NOT_MATCH_PACKS');
    state.setTotal(55);
    await state.ok();
    expect(state.refusals.total).toBeDefined();
    state.setTotalOnly(true);
    expect(state.refusals.total).toBeUndefined();
  });

  it('clears a refusal on the packs, so unticking the box doesn’t bring it back', async () => {
    const { state } = refusing('NUMBER_OF_PACKS_NOT_WHOLE');
    state.setPacks(5.5);
    await state.ok();
    expect(state.refusals.packs).toBeDefined();
    state.setTotalOnly(true);
    state.setTotalOnly(false);
    expect(state.refusals.packs).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-ITM-03.10 changing the quantity once confirmed is rejected', () => {
  it('leaves the quantity closed and out of the changes sent', () => {
    for (const status of STATUSES.slice(1))
      expect(lineFieldStates(status, true).quantity).toBe(false);
    const before = draftFromLine(line());
    const after = { ...before, quantity: { ...before.quantity, packSize: 12 } };
    expect(
      updateInput('l1', before, after, lineFieldStates('CONFIRMED', true))
    ).toBeUndefined();
  });

  it('shows the server’s refusal in the window', async () => {
    const { state } = openWindow({
      line: line(),
      save: () =>
        Promise.resolve(
          refused({
            __typename: 'TenderNotInPlanning',
            description: 'The tender is not in Planning',
          })
        ),
    });
    state.setPackSize(12);
    await state.ok();
    expect(state.refusals.window).toBe(
      t('tender.items.refusal-not-in-planning')
    );
  });
});

describe('OMS-REG-PRCM-ITM-03.11 from Confirmed the quantity is read only and the window opens on the comment', () => {
  it('opens on the internal comment', () => {
    for (const status of CONFIRMED_TO_AWARD) {
      const fields = lineFieldStates(status, true);
      expect(fields.quantity).toBe(false);
      expect(openingField(false, fields, false)).toBe('internalComment');
      expect(showsLineLockedNotice(status)).toBe(true);
    }
    expect(commonEn['tender.items.locked-notice']).toBe(
      'The tender is confirmed, so only the internal comment can change.'
    );
  });

  it('opens Planning lines on the first quantity field, and new lines on the item', () => {
    const planning = lineFieldStates('PLANNING', true);
    expect(openingField(false, planning, false)).toBe('packSize');
    expect(openingField(false, planning, true)).toBe('total');
    expect(openingField(true, planning, false)).toBe('item');
    expect(showsLineLockedNotice('PLANNING')).toBe(false);
  });

  it('opens on no field once nothing can change', () => {
    expect(
      openingField(false, lineFieldStates('FINALISED', true), false)
    ).toBeUndefined();
    expect(
      openingField(false, lineFieldStates('PLANNING', false), false)
    ).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-ITM-03.13 Cancel keeps the line’s earlier values', () => {
  it('closes without saving the change', () => {
    const { state, save, onClose } = openWindow({ line: line() });
    state.setTotal(125);
    state.cancel();
    expect(save).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('saves nothing for an untouched line', async () => {
    const { state, save, onClose } = openWindow({ line: line() });
    await state.ok();
    expect(save).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe('OMS-REG-PRCM-ITM-03.14 OK & Next saves the line and opens the next as shown', () => {
  const first = line({ id: 'l1', lineNumber: 1 });
  const second = line({
    id: 'l2',
    lineNumber: 2,
    itemName: 'Paracetamol 500mg',
    packSize: null,
    numberOfPacks: null,
    totalQuantity: 200,
  });
  const third = line({ id: 'l3', lineNumber: 3 });

  it('saves, then opens the line after it in the list as shown', async () => {
    // The list as shown leaves line 2 out (a filter), so line 3 is next.
    const { state, save, onStepped } = openWindow({
      line: first,
      lines: [first, third],
    });
    state.setTotal(60);
    await state.step('next');
    expect(save).toHaveBeenCalledOnce();
    expect(save.mock.calls[0]![0]).toEqual({
      kind: 'update',
      input: {
        id: 'l1',
        quantity: { packSize: 10, numberOfPacks: 6, totalQuantity: 60 },
      },
    });
    expect(state.line()?.id).toBe('l3');
    expect(onStepped).toHaveBeenCalledWith(third);
  });

  it('opens the next line with its own values', async () => {
    const { state } = openWindow({
      line: first,
      lines: [first, second],
    });
    await state.step('next');
    expect(state.line()?.id).toBe('l2');
    expect(state.draft.quantity.totalOnly).toBe(true);
    expect(state.draft.quantity.totalQuantity).toBe(200);
  });

  it('stays on the line when the save is refused', async () => {
    const { state } = openWindow({
      line: first,
      lines: [first, second],
      save: () =>
        Promise.resolve(
          refused({
            __typename: 'TenderLineNegativeEstimatedPrice',
            description: 'negative',
          })
        ),
    });
    state.setEstimatedPrice(1);
    await state.step('next');
    expect(state.line()?.id).toBe('l1');
  });

  it('is disabled at the end of the list it would move past', () => {
    const { state } = openWindow({
      line: third,
      lines: [first, second, third],
    });
    expect(state.canStep('next')).toBe(false);
    expect(state.canStep('previous')).toBe(true);
    expect(neighbourId([first, second], 'l1', 'previous')).toBeUndefined();
    expect(neighbourId([first, second], 'l1', 'next')).toBe('l2');
  });

  it('is offered on an existing line only', () => {
    const { state } = openWindow({ lines: [first] });
    expect(state.canStep('next')).toBe(false);
    expect(state.canStep('previous')).toBe(false);
  });
});

describe('OMS-REG-PRCM-ITM-03.16 the window shows the item’s specifications as set on the item', () => {
  const source = commonEn['tender.items.specifications-source'];

  it('marks the specifications as set on the item', () => {
    expect(source).toBe('(set on the item)');
    expect(specificationsText('Blister packed', source)).toBe(
      'Blister packed (set on the item)'
    );
  });

  it('shows the mark over empty specifications', () => {
    expect(specificationsText(null, source)).toBe(source);
    expect(specificationsText('  ', source)).toBe(source);
  });
});

describe('OMS-REG-PRCM-ITM-03.17 a line’s item can’t be changed in the window', () => {
  it('has no item search on an existing line', () => {
    expect(showsItemSearch(false)).toBe(false);
  });

  it('sends no item with a line’s changes', async () => {
    const { state, save } = openWindow({ line: line() });
    state.setTotal(60);
    await state.ok();
    expect(save.mock.calls[0]![0].input).not.toHaveProperty('itemId');
  });
});

describe('OMS-REG-PRCM-ITM-04.1 a line’s supply conditions are saved', () => {
  it('sends the changed supply conditions alone', async () => {
    const { state, save } = openWindow({ line: line() });
    state.setSupplyConditions('Minimum 24 months shelf life');
    await state.ok();
    expect(save.mock.calls[0]![0].input).toEqual({
      id: 'l1',
      supplyConditions: { value: 'Minimum 24 months shelf life' },
    });
  });

  it('clears them when emptied', async () => {
    const { state, save } = openWindow({
      line: line({ supplyConditions: 'Cold chain' }),
    });
    state.setSupplyConditions('');
    await state.ok();
    expect(save.mock.calls[0]![0].input).toEqual({
      id: 'l1',
      supplyConditions: { value: null },
    });
  });
});

describe('OMS-REG-PRCM-ITM-04.2 a line’s internal comment is saved', () => {
  it('sends the changed internal comment alone', async () => {
    const { state, save } = openWindow({ line: line() });
    state.setInternalComment('Ask two suppliers');
    await state.ok();
    expect(save.mock.calls[0]![0].input).toEqual({
      id: 'l1',
      internalComment: { value: 'Ask two suppliers' },
    });
  });
});

describe('OMS-REG-PRCM-ITM-04.3 a line’s estimated price per unit is saved', () => {
  it('sends the changed price alone', async () => {
    const { state, save } = openWindow({ line: line() });
    state.setEstimatedPrice(0.0425);
    await state.ok();
    expect(save.mock.calls[0]![0].input).toEqual({
      id: 'l1',
      estimatedPricePerUnit: { value: 0.0425 },
    });
  });

  it('clears it when emptied', async () => {
    const { state, save } = openWindow({
      line: line({ estimatedPricePerUnit: 2 }),
    });
    state.setEstimatedPrice(undefined);
    await state.ok();
    expect(save.mock.calls[0]![0].input).toEqual({
      id: 'l1',
      estimatedPricePerUnit: { value: null },
    });
  });
});

describe('OMS-REG-PRCM-ITM-04.4 changing supply conditions once confirmed is rejected', () => {
  it('closes the field and leaves it out of the changes', () => {
    for (const status of STATUSES.slice(1))
      expect(lineFieldStates(status, true).supplyConditions).toBe(false);
    const before = draftFromLine(line());
    expect(
      updateInput(
        'l1',
        before,
        { ...before, supplyConditions: 'Cold chain' },
        lineFieldStates('CONFIRMED', true)
      )
    ).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-ITM-04.8 changing the estimated price once confirmed is rejected', () => {
  it('closes the field and leaves it out of the changes', () => {
    for (const status of STATUSES.slice(1))
      expect(lineFieldStates(status, true).estimatedPrice).toBe(false);
    const before = draftFromLine(line());
    expect(
      updateInput(
        'l1',
        before,
        { ...before, estimatedPrice: 3 },
        lineFieldStates('CONFIRMED', true)
      )
    ).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-ITM-04.5 the internal comment changes after confirmation, before Finalised', () => {
  it('stays open from Confirmed to Negotiation & Award', () => {
    for (const status of ['PLANNING', ...CONFIRMED_TO_AWARD] as const)
      expect(lineFieldStates(status, true).internalComment).toBe(true);
  });

  it('sends only the internal comment after confirmation', async () => {
    const { state, save } = openWindow({ line: line(), status: 'EVALUATION' });
    state.setInternalComment('Supplier B was late last time');
    await state.ok();
    expect(save.mock.calls[0]![0].input).toEqual({
      id: 'l1',
      internalComment: { value: 'Supplier B was late last time' },
    });
  });
});

describe('OMS-REG-PRCM-ITM-04.6 the internal comment is locked once finalised', () => {
  it('closes every field when finalised', () => {
    expect(lineFieldStates('FINALISED', true)).toEqual({
      item: false,
      quantity: false,
      supplyConditions: false,
      estimatedPrice: false,
      internalComment: false,
    });
  });

  it('closes every field without the ability to edit tenders', () => {
    for (const status of STATUSES)
      expect(Object.values(lineFieldStates(status, false)).some(Boolean)).toBe(
        false
      );
  });

  it('shows the server’s refusal in the window', () => {
    expect(
      refusalPlace(
        { __typename: 'TenderIsFinalised', description: 'finalised' },
        false
      )
    ).toBe('window');
  });
});

describe('OMS-REG-PRCM-ITM-04.7 the internal comment’s hint says suppliers don’t see it', () => {
  it('is the hint under the internal comment', () => {
    expect(commonEn[INTERNAL_COMMENT_HINT]).toBe(
      'For your team only. Suppliers do not see this.'
    );
  });
});

describe('OMS-REG-PRCM-ITM-04.9 a negative estimated price is rejected', () => {
  const constraints = { ...ESTIMATED_PRICE_FIELD, max: 999_999_999 };

  it('takes no negative value in the price field', () => {
    expect(ESTIMATED_PRICE_FIELD.min).toBe(0);
    // A typed minus sign is refused outright…
    expect(processInput('-', constraints, 'en')).toEqual({ accepted: false });
    // …and a pasted negative loses its sign.
    const pasted = processInput('-5', constraints, 'en');
    expect(pasted.accepted && pasted.commit?.value).toBe(5);
  });

  it('shows the server’s refusal on the price, keeping the window and the values', async () => {
    const { state, onClose } = openWindow({
      line: line(),
      save: () =>
        Promise.resolve(
          refused({
            __typename: 'TenderLineNegativeEstimatedPrice',
            description: 'The estimated price must be zero or more',
          })
        ),
    });
    state.setSupplyConditions('Cold chain');
    state.setEstimatedPrice(-1);
    await state.ok();
    expect(state.refusals.estimatedPrice).toBe(
      t('tender.items.refusal-negative-price')
    );
    expect(state.draft.estimatedPrice).toBe(-1);
    expect(state.draft.supplyConditions).toBe('Cold chain');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('shows it on the price for a new line too, and adds nothing', async () => {
    const { state, onClose } = openWindow({
      save: () =>
        Promise.resolve(
          refused({
            __typename: 'TenderLineNegativeEstimatedPrice',
            description: 'negative',
          })
        ),
    });
    state.pickItem(amoxicillin);
    state.setEstimatedPrice(-1);
    await state.ok();
    expect(state.refusals.estimatedPrice).toBe(
      t('tender.items.refusal-negative-price')
    );
    expect(state.isNew()).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('clears the refusal once the price changes', async () => {
    const { state } = openWindow({
      line: line(),
      save: () =>
        Promise.resolve(
          refused({
            __typename: 'TenderLineNegativeEstimatedPrice',
            description: 'negative',
          })
        ),
    });
    state.setEstimatedPrice(-1);
    await state.ok();
    state.setEstimatedPrice(1);
    expect(state.refusals.estimatedPrice).toBeUndefined();
  });
});

describe('the line window’s failed request', () => {
  it('retries Add under the same new line id', async () => {
    let issued = 0;
    const save = vi.fn((_request: LineSave) =>
      Promise.resolve<WindowOutcome<LineError>>({ kind: 'failed' })
    );
    // A prop holding a call compiles to a getter, read again on each access.
    const state = createRoot(() =>
      createLineWindow({
        get newLineId() {
          issued += 1;
          return `new-line-${issued}`;
        },
        tenderId: 'tender-1',
        status: () => 'PLANNING',
        canMutate: () => true,
        neighbour: () => undefined,
        lineById: () => undefined,
        save,
        onClose: () => {},
      })
    );
    state.pickItem(amoxicillin);
    await state.ok();
    await state.ok();
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[0]![0].input.id).toBe('new-line-1');
    expect(save.mock.calls[1]![0].input.id).toBe('new-line-1');
  });

  it('keeps the window open as it was', async () => {
    const { state, onClose } = openWindow({
      line: line(),
      save: () => Promise.resolve({ kind: 'failed' }),
    });
    state.setTotal(60);
    await state.ok();
    expect(onClose).not.toHaveBeenCalled();
    expect(state.draft.quantity.totalQuantity).toBe(60);
    expect(state.refusals.window).toBeUndefined();
  });

  it('shows an item the store can’t see on the item search', () => {
    expect(
      refusalPlace(
        { __typename: 'TenderLineItemNotVisible', description: 'not visible' },
        false
      )
    ).toBe('item');
  });
});

describe('the line window’s refusal wording', () => {
  // The server's descriptions are English only; every refusal is worded by a
  // locale key, and a field refusal says what to change.
  const quantity = (problem: keyof typeof QUANTITY_REFUSALS): LineError => ({
    __typename: 'TenderLineInvalidQuantity',
    description: 'server text',
    problem,
  });

  it('words each quantity problem by what to change', () => {
    expect(QUANTITY_REFUSALS.PACK_SIZE_NOT_POSITIVE).toBe(
      'tender.items.refusal-not-positive'
    );
    expect(QUANTITY_REFUSALS.NUMBER_OF_PACKS_NOT_WHOLE).toBe(
      'tender.items.refusal-packs-not-whole'
    );
    expect(commonEn['tender.items.refusal-not-positive']).toBe(
      'Must be greater than zero'
    );
    expect(commonEn['tender.items.refusal-packs-not-whole']).toBe(
      'Must be a whole number of packs'
    );
    expect(refusalKey(quantity('TOTAL_QUANTITY_NOT_POSITIVE'))).toBe(
      'tender.items.refusal-not-positive'
    );
    expect(refusalKey(quantity('NUMBER_OF_PACKS_NOT_POSITIVE'))).toBe(
      'tender.items.refusal-not-positive'
    );
  });

  it('words every refusal by a key in the English catalogue', () => {
    const errors: LineError[] = [
      ...(
        Object.keys(QUANTITY_REFUSALS) as (keyof typeof QUANTITY_REFUSALS)[]
      ).map(quantity),
      ...(
        [
          'TenderLineNegativeEstimatedPrice',
          'TenderLineItemNotVisible',
          'TenderNotInPlanning',
          'TenderIsFinalised',
          'RecordBelongsToAnotherStore',
          'RecordAlreadyExist',
          'RecordNotFound',
        ] as const
      ).map(
        __typename => ({ __typename, description: 'server text' }) as LineError
      ),
    ];
    for (const error of errors) {
      const key = refusalKey(error);
      expect(commonEn).toHaveProperty([key]);
      expect(t(key)).not.toBe('server text');
    }
  });

  it('words a negative price as the bound to keep to', () => {
    expect(commonEn['tender.items.refusal-negative-price']).toBe(
      'Must be zero or more'
    );
  });
});

describe('the line window’s read-only estimated price', () => {
  it('reads in the store’s currency, to the field’s six decimals', () => {
    const text = estimatedPriceText(0.125, '—');
    expect(text).toBe(formatCurrency(0.125, undefined, 6));
    expect(text).not.toBe(formatNumber(0.125));
    expect(text).toContain('0.125');
  });

  it('reads as empty with no price', () => {
    expect(estimatedPriceText(undefined, '—')).toBe('—');
  });
});
