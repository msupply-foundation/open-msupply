import { createRoot } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setHomeCurrency } from '../../../../intl/currency';
import type { Column } from '../../../../ui/elements/table/DataTable';
import type {
  InboundInfoFragment,
  InboundLineFragment,
} from '../inboundShipmentDetail.generated';
import { InboundFinancialPanel } from './InboundFinancialPanel';

/*
 * The Financial tab's money columns (OMS-REG-REPL-02.52; spec
 * inbound-shipments/ui-surface.md § tabs, contract.md § Financial & Delivery
 * tab derivation). The DataTable is a stand-in that records its columns, so
 * each cell and footer is read straight off them. Currencies with different
 * symbols tell the PO's columns from the local ones, which the e2e test's
 * AUD/NZD pair can't.
 */

// The table helpers import components that register DOM events on load.
vi.mock('solid-js/web', async importOriginal => ({
  ...(await importOriginal<typeof import('solid-js/web')>()),
  delegateEvents: () => undefined,
}));

// Column widths read the root font size from the DOM.
vi.mock('../../../../ui/utils/rem', () => ({
  rootFontSizePx: () => 16,
  pxToRem: (px: number) => px / 16,
  remToPx: (rem: number) => rem * 16,
}));

let shownColumns: Column<InboundLineFragment, never>[] = [];
vi.mock('../../../../ui/elements/table/DataTable', () => ({
  DataTable: (p: { columns: Column<InboundLineFragment, never>[] }) => {
    shownColumns = p.columns;
    return 'table';
  },
}));
vi.mock('../../../../api/createTableConfig', () => ({
  createTableConfig: () => ({
    config: () => undefined,
    setConfig: () => undefined,
    offerGlobalDefault: () => false,
    saveGlobalTableConfig: () => undefined,
    globalDefaultReason: () => undefined,
  }),
}));

const line = {
  id: 'line-1',
  itemName: 'Amoxicillin',
  numberOfPacks: 10,
  packSize: 1,
  item: { unitName: 'Tab' },
  purchaseOrderLine: {
    lineNumber: 1,
    pricePerPackBeforeDiscount: 0.04,
    pricePerPackAfterDiscount: 0.034,
    pricePerPackAfterSupplierDiscount: 0.034,
  },
  sellPricePerPack: 2.5,
  foreignCurrencyPriceBeforeTax: 0.34,
  totalBeforeTax: 0.68,
} as unknown as InboundLineFragment;

const render = (currency: { code: string; isHomeCurrency: boolean } | null) => {
  const node = {
    currencyRate: 2,
    purchaseOrder: { currency },
  } as unknown as InboundInfoFragment;
  createRoot(() => InboundFinancialPanel({ node, rows: [line] }));
};

const cell = (id: string): string => {
  const column = shownColumns.find(c => c.c.id === id);
  if (!column) throw new Error(`no ${id} column`);
  const render = column.cell as (info: unknown) => string;
  return render({ row: { original: line } });
};
const footer = (id: string): string =>
  (shownColumns.find(c => c.c.id === id)?.footer as () => string)();
const ids = () => shownColumns.map(c => c.c.id);

afterEach(() => {
  setHomeCurrency('USD');
  shownColumns = [];
});

describe('InboundFinancialPanel money columns', () => {
  it('shows PO-currency figures in the order currency and local ones in the home currency (OMS-REG-REPL-02.52)', () => {
    setHomeCurrency('USD');
    render({ code: 'EUR', isHomeCurrency: false });

    expect(cell('poPriceBeforeDiscount')).toBe('€0.04');
    expect(cell('poPrice')).toBe('€0.034');
    expect(cell('lineTotalPo')).toBe('€0.34');
    expect(footer('lineTotalPo')).toBe('€0.34');

    expect(cell('packCostPrice')).toBe('$0.068');
    expect(cell('sellPrice')).toBe('$2.50');
    expect(cell('lineTotalLocal')).toBe('$0.68');
    expect(footer('lineTotalLocal')).toBe('$0.68');
  });

  it('shows a per-pack price to the PO line precision, but a line total at the currency precision', () => {
    setHomeCurrency('USD');
    render({ code: 'JPY', isHomeCurrency: false });

    // JPY has no minor units: a total rounds to a whole yen, a price doesn't.
    expect(cell('poPrice')).toBe('¥0.034');
    expect(cell('lineTotalPo')).toBe('¥0');
  });

  it('treats an order with no currency as the home currency', () => {
    setHomeCurrency('EUR');
    render(null);

    expect(cell('poPrice')).toBe('€0.034');
    expect(cell('lineTotalLocal')).toBe('€0.68');
    expect(ids()).not.toContain('packCostPrice');
    expect(ids()).not.toContain('lineTotalPo');
  });
});
