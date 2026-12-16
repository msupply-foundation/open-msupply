import { describe, expect, it } from 'vitest';
import {
  addDisabled,
  addLabel,
  emptyMessage,
  invitableFilter,
  inviteError,
  isNarrowed,
  listedSuppliers,
  nextTicked,
  NOTHING_NARROWED,
  openWindowState,
  toggleTicked,
  windowTitle,
  type InvitableSupplier,
} from './addSuppliers';

const name = (
  id: string,
  extra: Partial<InvitableSupplier> = {}
): InvitableSupplier => ({
  id,
  code: id.toUpperCase(),
  name: `Supplier ${id}`,
  isOnHold: false,
  store: null,
  ...extra,
});

const A = name('a');
const B = name('b');
const C = name('c');

describe('OMS-REG-PRCM-SRC-02.6 the window lists no store, supplier on hold or supplier already invited', () => {
  it('leaves out a store, a supplier on hold and one already invited', () => {
    const store = name('store', { store: { id: 'store-1' } });
    const onHold = name('hold', { isOnHold: true });
    expect(listedSuppliers([A, store, onHold, B, C], ['b'])).toEqual([A, C]);
  });
});

describe('OMS-REG-PRCM-SRC-02.31 with nothing narrowed the window lists every supplier that can be invited', () => {
  it('asks the server for every invitable supplier, unfiltered', () => {
    expect(invitableFilter(NOTHING_NARROWED, [])).toBeUndefined();
    expect(isNarrowed(NOTHING_NARROWED)).toBe(false);
  });

  it('keeps every supplier the server lists', () => {
    expect(listedSuppliers([A, B, C], [])).toEqual([A, B, C]);
  });

  it('says the store has none to invite when the list is empty', () => {
    expect(emptyMessage(false)).toBe('tender.sourcing.no-suppliers-to-invite');
    expect(emptyMessage(true)).toBe('tender.sourcing.no-suppliers-match');
  });
});

describe('OMS-REG-PRCM-SRC-02.7 no supplier is ticked when the window opens', () => {
  it('opens with nothing ticked and nothing narrowed', () => {
    expect(openWindowState()).toEqual({
      narrowing: NOTHING_NARROWED,
      ticked: [],
    });
  });

  it('keeps Add disabled until one is ticked', () => {
    expect(addDisabled(0)).toBe(true);
    expect(addDisabled(1)).toBe(false);
  });
});

describe('OMS-REG-PRCM-SRC-02.9 searching the window by name or code narrows it', () => {
  it('sends the search as a name-or-code filter', () => {
    expect(invitableFilter({ search: ' acm ', customFields: {} }, [])).toEqual({
      codeOrName: { like: 'acm' },
    });
  });

  it('sends the supplier custom-field filters as the dynamic filter', () => {
    expect(
      invitableFilter(
        {
          search: '',
          customFields: { region: { kind: 'text', contains: 'north' } },
        },
        []
      )
    ).toEqual({
      dynamicFilter: {
        And: [
          {
            CustomField: { key: 'region', filter: { Text: { Like: 'north' } } },
          },
        ],
      },
    });
  });

  it('counts a set custom-field filter as narrowing', () => {
    expect(isNarrowed({ search: '', customFields: { region: null } })).toBe(
      false
    );
    expect(
      isNarrowed({
        search: '',
        customFields: { region: { kind: 'text', contains: 'n' } },
      })
    ).toBe(true);
  });
});

describe('OMS-REG-PRCM-SRC-02.8 Select all ticks every supplier listed, as narrowed', () => {
  it('ticks every listed supplier on a competitive tender', () => {
    const listed = listedSuppliers([A, B, C], []).map(s => s.id);
    expect(nextTicked([], listed, false)).toEqual(['a', 'b', 'c']);
  });

  it('ticks only what the narrowed list holds', () => {
    expect(nextTicked([], ['b'], false)).toEqual(['b']);
  });

  it('says Add n suppliers when more than one is ticked', () => {
    expect(addLabel(3)).toBe('tender.sourcing.add-n-suppliers');
    expect(addLabel(1)).toBe('button.add');
  });
});

describe('OMS-REG-PRCM-SRC-02.29 a direct-contracting tender lets only one supplier be ticked', () => {
  it('unticks the other when a second is ticked', () => {
    expect(nextTicked(['a'], ['a', 'b'], true)).toEqual(['b']);
    expect(toggleTicked(['a'], 'b', true)).toEqual(['b']);
  });

  it('ticks nothing from the header select-all', () => {
    expect(nextTicked([], ['a', 'b', 'c'], true)).toEqual([]);
  });

  it('unticks the one ticked', () => {
    expect(toggleTicked(['a'], 'a', true)).toEqual([]);
  });

  it('is titled Add the supplier', () => {
    expect(windowTitle(true)).toBe('tender.sourcing.add-the-supplier');
    expect(windowTitle(false)).toBe('tender.sourcing.add-suppliers');
  });
});

describe('OMS-REG-PRCM-01.8 a supplier already invited is not offered again', () => {
  it('leaves an invited supplier out of the window', () => {
    expect(listedSuppliers([A, B], ['a'])).toEqual([B]);
  });

  it("shows the server's reason when an invite is refused", () => {
    expect(
      inviteError({
        __typename: 'InsertTenderSuppliersError',
        error: {
          __typename: 'SupplierAlreadyInvited',
          description: 'Supplier already invited',
        },
      })
    ).toBe('Supplier already invited');
    expect(
      inviteError({ __typename: 'TenderSupplierConnector', totalCount: 2 })
    ).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-01.9 the same supplier can be invited to two different tenders', () => {
  it('lists a supplier invited only to another tender', () => {
    // The window leaves out only this tender's invited suppliers.
    expect(listedSuppliers([A], [])).toEqual([A]);
  });
});
