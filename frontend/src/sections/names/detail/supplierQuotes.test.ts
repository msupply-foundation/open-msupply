import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import {
  QUOTE_COLUMNS,
  resolveSupplierTab,
  showsQuotesTab,
  supplierQuoteRows,
  supplierTabs,
  tenderPath,
  type QuotesTabAccess,
  type SupplierQuoteNode,
} from './supplierQuotes';

// The supplier detail page's Quotes tab (spec/procurement/sourcing case
// OMS-REG-PRCM-SRC-11, placed by spec/names ui-surface S4). The rendered tab
// is walked on a live stack (PR); here the rules behind it.

beforeAll(() => {
  setDictionaries({ en: commonEn });
  setLocale('en');
});
afterAll(() => setDictionaries({}));

const ALLOWED: QuotesTabAccess = {
  isCentralServer: true,
  canViewTenders: true,
  canViewQuotes: true,
  isInternal: false,
};

const node = (
  over: Partial<Omit<SupplierQuoteNode, 'quote'>> = {},
  quote: Partial<SupplierQuoteNode['quote']> = {}
): SupplierQuoteNode => ({
  tenderId: 't1',
  tenderNumber: 7,
  tenderDescription: 'Antibiotics 2027',
  tenderStatus: 'EVALUATION',
  dateResponded: '2026-10-01',
  ...over,
  quote: {
    id: 'q1',
    lineNumber: 1,
    itemCode: 'AMX500',
    itemName: 'Amoxicillin 500mg',
    offeredPackSize: 100,
    offeredNumberOfPacks: 40,
    pricePerPack: 12.5,
    currencyCode: 'USD',
    manufacturerName: 'Acme Pharma',
    evaluationOutcome: 'NOT_EVALUATED',
    isPreferred: false,
    ...quote,
  },
});

describe("OMS-REG-PRCM-SRC-11.1 a supplier's Quotes tab lists the supplier's quotes", () => {
  it('lists one row per quote the server returns, with S4 columns in order', () => {
    const rows = supplierQuoteRows(
      [
        node({}, { id: 'q1', lineNumber: 1 }),
        node({}, { id: 'q2', lineNumber: 2, itemCode: 'PCM' }),
      ],
      'USD'
    );
    expect(rows.map(r => r.id)).toEqual(['q1', 'q2']);
    expect(QUOTE_COLUMNS).toEqual([
      'tender',
      'tenderStatus',
      'lineNumber',
      'itemCode',
      'itemName',
      'packSize',
      'numberOfPacks',
      'pricePerPack',
      'manufacturer',
      'dateResponded',
      'evaluation',
    ]);
  });

  it('shows each column of the quote', () => {
    const [row] = supplierQuoteRows([node()], 'USD');
    expect(row).toMatchObject({
      tender: '7 – Antibiotics 2027',
      tenderStatus: 'Evaluation',
      lineNumber: 1,
      itemCode: 'AMX500',
      itemName: 'Amoxicillin 500mg',
      packSize: 100,
      numberOfPacks: 40,
      manufacturer: 'Acme Pharma',
      dateResponded: '2026-10-01',
      evaluation: 'Not evaluated',
    });
    // The price per pack carries its currency.
    expect(row?.pricePerPack).toContain('12.50');
    expect(row?.pricePerPack).toMatch(/\$|USD/);
  });

  it("tells an AUD and a USD quote apart: the code shows when the currency isn't the store's", () => {
    const rows = supplierQuoteRows(
      [
        node({}, { id: 'aud', pricePerPack: 2.2, currencyCode: 'AUD' }),
        node({}, { id: 'usd', pricePerPack: 2.2, currencyCode: 'USD' }),
      ],
      'USD'
    );
    expect(rows[0]?.pricePerPack).toMatch(/ AUD$/);
    expect(rows[1]?.pricePerPack).not.toContain('USD');
    expect(rows[0]?.pricePerPack).not.toBe(rows[1]?.pricePerPack);
  });

  it('shows the tender number alone when it has no description', () => {
    const [row] = supplierQuoteRows([node({ tenderDescription: null })], 'USD');
    expect(row?.tender).toBe('7');
  });

  it('joins the number and description as tender.supplier-quotes.tender-label words them', () => {
    // A catalogue with its own joiner: the cell follows the key, not a
    // literal dash.
    setDictionaries({
      en: {
        ...commonEn,
        'tender.supplier-quotes.tender-label':
          '{{description}} (n° {{number}})',
      },
    });
    try {
      const [described, bare] = supplierQuoteRows(
        [
          node(),
          node({ tenderDescription: null }, { id: 'q2', lineNumber: 2 }),
        ],
        'USD'
      );
      expect(described?.tender).toBe('Antibiotics 2027 (n° 7)');
      expect(bare?.tender).toBe('7');
    } finally {
      setDictionaries({ en: commonEn });
    }
  });

  it('words the evaluation: acceptable, disqualified, preferred', () => {
    const rows = supplierQuoteRows(
      [
        node({}, { id: 'a', evaluationOutcome: 'ACCEPTABLE' }),
        node({}, { id: 'd', evaluationOutcome: 'DISQUALIFIED' }),
        node(
          {},
          { id: 'p', evaluationOutcome: 'ACCEPTABLE', isPreferred: true }
        ),
      ],
      'USD'
    );
    expect(rows.map(r => r.evaluation)).toEqual([
      'Acceptable',
      'Disqualified',
      'Preferred',
    ]);
  });
});

describe('OMS-REG-PRCM-SRC-11.2 the Quotes tab lists quotes from tenders at every status', () => {
  it('keeps a quote of every status, Finalised included', () => {
    const statuses = [
      'PLANNING',
      'CONFIRMED',
      'ADVERTISED',
      'RESPONSES_RECEIVED',
      'EVALUATION',
      'NEGOTIATION_AND_AWARD',
      'FINALISED',
    ] as const;
    const rows = supplierQuoteRows(
      statuses.map((tenderStatus, i) =>
        node({ tenderId: `t${i}`, tenderStatus }, { id: `q${i}` })
      ),
      'USD'
    );
    expect(rows).toHaveLength(statuses.length);
    expect(rows.at(-1)?.tenderStatus).toBe('Finalised');
  });
});

describe("OMS-REG-PRCM-SRC-11.3 the Quotes tab lists the newest tender's quotes first", () => {
  it("keeps the server's order (newest tender first, then line) rather than re-sorting", () => {
    const rows = supplierQuoteRows(
      [
        node(
          { tenderId: 'new', tenderNumber: 12 },
          { id: 'n1', lineNumber: 1 }
        ),
        node(
          { tenderId: 'new', tenderNumber: 12 },
          { id: 'n2', lineNumber: 2 }
        ),
        node({ tenderId: 'old', tenderNumber: 3 }, { id: 'o1', lineNumber: 1 }),
      ],
      'USD'
    );
    expect(rows.map(r => r.id)).toEqual(['n1', 'n2', 'o1']);
  });
});

describe('OMS-REG-PRCM-SRC-11.10 the quotes of a direct-contracting tender are listed', () => {
  it('lists a price list tender’s quotes alongside the others, unfiltered', () => {
    const rows = supplierQuoteRows(
      [
        node(
          { tenderId: 'price-list', tenderDescription: 'Price list 2027' },
          { id: 'pl1' }
        ),
        node(
          { tenderId: 'competitive', tenderStatus: 'FINALISED' },
          { id: 'c1' }
        ),
      ],
      'USD'
    );
    expect(rows.map(r => r.tenderId)).toEqual(['price-list', 'competitive']);
  });
});

describe('OMS-REG-PRCM-SRC-11.4 a user without "view tenders" gets no Quotes tab', () => {
  it('hides the tab without view tenders', () => {
    expect(showsQuotesTab(ALLOWED)).toBe(true);
    expect(showsQuotesTab({ ...ALLOWED, canViewTenders: false })).toBe(false);
  });
  it('sends a link to the hidden tab to Details', () => {
    const tabs = supplierTabs({ isInternal: false, showsQuotes: false });
    expect(tabs).not.toContain('quotes');
    expect(resolveSupplierTab('quotes', tabs)).toBe('details');
  });
});

describe('OMS-REG-PRCM-SRC-11.11 a user without "view suppliers\' quotes" gets no Quotes tab', () => {
  it('hides the tab without view suppliers’ quotes', () => {
    expect(showsQuotesTab({ ...ALLOWED, canViewQuotes: false })).toBe(false);
  });
});

describe('OMS-REG-PRCM-SRC-11.5 the Quotes tab isn’t shown on a remote site', () => {
  it('hides the tab off the central server, whatever the abilities', () => {
    expect(showsQuotesTab({ ...ALLOWED, isCentralServer: false })).toBe(false);
  });
});

describe('OMS-REG-PRCM-SRC-11.6 the Quotes tab isn’t shown for a supplier that is itself a store', () => {
  it('hides the tab for an internal supplier', () => {
    expect(showsQuotesTab({ ...ALLOWED, isInternal: true })).toBe(false);
  });
  it('drops Quotes (and Purchase orders) from an internal supplier’s tabs', () => {
    const tabs = supplierTabs({ isInternal: true, showsQuotes: false });
    expect(tabs).toEqual(['details', 'custom-fields', 'contacts']);
    expect(resolveSupplierTab('quotes', tabs)).toBe('details');
    expect(resolveSupplierTab('purchase-orders', tabs)).toBe('details');
  });
  it('places Quotes between Purchase orders and Contacts when shown', () => {
    const tabs = supplierTabs({ isInternal: false, showsQuotes: true });
    expect(tabs).toEqual([
      'details',
      'custom-fields',
      'purchase-orders',
      'quotes',
      'contacts',
    ]);
    expect(resolveSupplierTab('quotes', tabs)).toBe('quotes');
    expect(resolveSupplierTab(undefined, tabs)).toBe('details');
  });
});

describe('OMS-REG-PRCM-SRC-11.7 nothing on the Quotes tab can be changed', () => {
  // The tab's only server call is the supplier quotes read: a query, never a
  // mutation, and the tab has no inputs or row actions to send one.
  const tabSource = readFileSync(
    new URL('./SupplierQuotesTab.tsx', import.meta.url),
    'utf8'
  );
  const document = readFileSync(
    new URL('../names.graphql', import.meta.url),
    'utf8'
  );
  it('reads with a query, never a mutation', () => {
    expect(document).toMatch(/query supplierTenderQuotes\(/);
    expect(document).not.toMatch(/mutation\s/);
  });
  it('renders no input, selection or row action', () => {
    expect(tabSource).not.toMatch(
      /from '[^']*\/inputs\/|enableRowSelection|rowActions|Mutation|graphqlMutate/
    );
    const fetches = tabSource.match(/graphqlFetch\(\s*(\w+)/g) ?? [];
    expect(fetches).toEqual(['graphqlFetch(SupplierTenderQuotes']);
  });
});

describe('OMS-REG-PRCM-SRC-11.8 selecting a quote opens its tender', () => {
  it('goes to the tender in the procurement area', () => {
    const [row] = supplierQuoteRows([node({ tenderId: 'tender-42' })], 'USD');
    expect(tenderPath('store-1', row!.tenderId)).toBe(
      '/store-1/replenishment/procurement/tender-42'
    );
  });

  // The tab must use that path for both a click and the row's link.
  it('the tab opens the tender on a row click and links to it', () => {
    const tabSource = readFileSync(
      new URL('./SupplierQuotesTab.tsx', import.meta.url),
      'utf8'
    );
    expect(tabSource).toMatch(
      /onRowClick=\{row =>\s*navigate\(tenderPath\(params\.storeId, row\.tenderId\)\)\s*\}/
    );
    expect(tabSource).toMatch(
      /rowHref=\{row => tenderPath\(params\.storeId, row\.tenderId\)\}/
    );
  });
});

describe('OMS-REG-PRCM-SRC-11.4/.5/.11 the page feeds the tab its access', () => {
  // showsQuotesTab is tested above; this pins what the page hands it.
  const pageSource = readFileSync(
    new URL('./SupplierDetailPage.tsx', import.meta.url),
    'utf8'
  );
  it('passes the server kind and both abilities', () => {
    expect(pageSource).toMatch(/isCentralServer:\s*isCentralServer\(\)/);
    expect(pageSource).toMatch(
      /canViewTenders:\s*hasPermission\('TENDER_QUERY'\)/
    );
    expect(pageSource).toMatch(
      /canViewQuotes:\s*hasPermission\('TENDER_QUOTE_QUERY'\)/
    );
  });
});
