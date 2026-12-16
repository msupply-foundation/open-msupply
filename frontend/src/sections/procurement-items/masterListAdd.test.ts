import { describe, expect, it } from 'vitest';
import commonEn from '@/intl/locales/en/common.json';
import {
  masterListInput,
  splitMasterList,
  type MasterListItem,
} from './masterListAdd';

/*
 * Adding a master list's items (spec/procurement/items rules § adding items,
 * ui-surface I5): which of the list's items the window adds and which it
 * skips, and the import it sends.
 */

const item = (
  id: string,
  type: MasterListItem['type'] = 'STOCK'
): MasterListItem => ({ id, code: id.toUpperCase(), name: `Item ${id}`, type });

describe('OMS-REG-PRCM-ITM-13.2 the window says how many items it adds, before adding', () => {
  it('adds every stock item on the list, in the list order', () => {
    const split = splitMasterList([item('b'), item('a'), item('c')], []);
    expect(split.adding.map(added => added.id)).toEqual(['b', 'a', 'c']);
    expect(split.skipping).toEqual([]);
    expect(commonEn['tender.items.master-list-adding_other']).toBe(
      '{{count}} items to add.'
    );
  });
});

describe('OMS-REG-PRCM-ITM-13.3 an item already on the tender isn’t added again', () => {
  it('lists it as skipped, and not to add', () => {
    const split = splitMasterList(
      [item('a'), item('b'), item('c')],
      [{ itemId: 'b' }]
    );
    expect(split.adding.map(added => added.id)).toEqual(['a', 'c']);
    expect(split.skipping.map(skipped => skipped.id)).toEqual(['b']);
    expect(commonEn['tender.items.check-already-on-tender']).toBe(
      'Already on this tender'
    );
  });
});

describe('OMS-REG-PRCM-ITM-13.4 a list wholly on the tender adds nothing', () => {
  it('has nothing to add, and says so', () => {
    const split = splitMasterList([item('a')], [{ itemId: 'a' }]);
    expect(split.adding).toEqual([]);
    expect(commonEn['tender.items.master-list-all-on-tender']).toBe(
      'Every item on this list is already on the tender.'
    );
  });
});

describe('OMS-REG-PRCM-ITM-13.5 the list adds one line per item, without a quantity', () => {
  it('sends each item as a line with its own id and no quantity, the list named for the log', () => {
    expect(
      masterListInput('tender-1', 'Dental clinic standard list', [
        { id: 'line-1', itemId: 'a' },
        { id: 'line-2', itemId: 'c' },
      ])
    ).toEqual({
      tenderId: 'tender-1',
      fileName: 'Dental clinic standard list',
      masterListName: 'Dental clinic standard list',
      lines: [
        { id: 'line-1', itemId: 'a' },
        { id: 'line-2', itemId: 'c' },
      ],
    });
  });
});

describe('OMS-REG-PRCM-ITM-13.7 only the list’s stock items are added, each once', () => {
  it('leaves out service and non-stock items, and a repeat', () => {
    const split = splitMasterList(
      [item('a'), item('s', 'SERVICE'), item('n', 'NON_STOCK'), item('a')],
      []
    );
    expect(split.adding.map(added => added.id)).toEqual(['a']);
    expect(split.skipping).toEqual([]);
  });
});
