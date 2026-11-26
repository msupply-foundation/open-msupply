import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import { formatCurrency } from '@/intl';
import commonEn from '@/intl/locales/en/common.json';
import { quotedPricePerPackText } from './evaluateLineCurrency';
import { inShownOrder, rejectionText } from './judging';
import {
  adjustedUnitCostText,
  adjustmentText,
  showsLowest,
  totalText,
  unitCostText,
  type LineQuote,
} from './linePage';
import {
  ADJUSTMENT_FLOOR,
  adjustmentCell,
  adjustmentChange,
  adjustmentEditable,
  adjustmentError,
  EMPTY_ADJUSTMENT,
} from './adjustment';

// Price adjustments on the line page (spec/procurement/evaluation rules
// § adjusted price; ui-surface EV2 › quotes), from the behaviours' briefs:
// case EVL-06. The server works out the adjusted unit cost and the Lowest
// mark; these tests pin what the page asks it for, what it refuses before
// asking, and that it shows the figures the server answers with.

beforeAll(() => {
  setDictionaries({ en: commonEn });
  setLocale('en');
});
afterAll(() => setDictionaries({}));

const TENDER = 't1';
const HOME = 'USD';

const quote = (over: Partial<LineQuote> = {}): LineQuote => ({
  id: 'q1',
  tenderLineId: 'l1',
  tenderSupplierId: 'ts1',
  supplierName: 'Aspen',
  supplierReference: null,
  evaluationOutcome: 'ACCEPTABLE',
  isPreferred: false,
  rank: 1,
  isLowest: true,
  evaluatorComment: null,
  offeredNumberOfPacks: 50,
  offeredPackSize: 10,
  offeredQuantity: 500,
  pricePerPack: 20,
  currencyCode: 'USD',
  rate: 1,
  pricePerPackInStoreCurrency: 20,
  unitCost: 2,
  priceAdjustmentPercent: 0,
  adjustedUnitCost: 2,
  totalInQuoteCurrency: 1000,
  totalInStoreCurrency: 1000,
  shelfLife: '24 months',
  manufacturer: 'Aspen',
  brandName: null,
  countryOfOrigin: null,
  manufacturerLeadTimeWeeks: 4,
  deliveryTimeWeeks: 6,
  deliveryMethod: 'SEA',
  leadTimeComment: null,
  supplierComment: null,
  documentsCount: 0,
  supplierDocumentsCount: 0,
  shelfLifeMonths: null,
  ...over,
});

const other = quote({
  id: 'q2',
  supplierName: 'Bayer',
  unitCost: 2.1,
  adjustedUnitCost: 2.1,
  rank: 2,
  isLowest: false,
});

describe("OMS-REG-PRCM-EVL-06.1 a newly loaded quote's price adjustment is 0", () => {
  it('shows 0% for a quote the server reads with no adjustment', () => {
    expect(adjustmentText(quote())).toBe('0%');
  });
  it('treats an emptied input as 0, and saves nothing when it was 0', () => {
    expect(EMPTY_ADJUSTMENT).toBe(0);
    expect(adjustmentChange(TENDER, quote(), undefined)).toBeUndefined();
    expect(
      adjustmentChange(TENDER, quote({ priceAdjustmentPercent: 5 }), undefined)
    ).toEqual({ tenderId: TENDER, id: 'q1', priceAdjustmentPercent: 0 });
  });
});

describe('OMS-REG-PRCM-EVL-06.2 an adjustment of 10% makes the adjusted unit cost 1.1 times the unit cost', () => {
  it('asks the server for 10%, and nothing else', () => {
    expect(adjustmentChange(TENDER, quote(), 10)).toEqual({
      tenderId: TENDER,
      id: 'q1',
      priceAdjustmentPercent: 10,
    });
  });
  it('shows the adjusted unit cost and Lowest mark the answer carries', () => {
    // +10% on 2.00 is 2.20, dearer than the other quote's 2.10: the server
    // moves the Lowest mark to it.
    const answer = [
      quote({
        priceAdjustmentPercent: 10,
        adjustedUnitCost: 2.2,
        isLowest: false,
        rank: 2,
      }),
      { ...other, isLowest: true, rank: 1 },
    ];
    const [adjusted, cheaper] = inShownOrder(answer, ['q1', 'q2']);
    expect(adjustedUnitCostText(adjusted, HOME)).toBe(
      formatCurrency(2.2, HOME, 6)
    );
    expect(adjusted.adjustedUnitCost).toBeCloseTo(
      (adjusted.unitCost ?? 0) * 1.1
    );
    expect(adjustmentText(adjusted)).toBe('10%');
    expect(showsLowest(adjusted, true)).toBe(false);
    expect(showsLowest(cheaper, true)).toBe(true);
  });
});

describe('OMS-REG-PRCM-EVL-06.3 a negative adjustment makes the adjusted unit cost less than the unit cost', () => {
  it('saves a negative adjustment, which is in range', () => {
    expect(adjustmentError(-5)).toBeUndefined();
    expect(adjustmentChange(TENDER, quote(), -5)).toEqual({
      tenderId: TENDER,
      id: 'q1',
      priceAdjustmentPercent: -5,
    });
  });
  it('shows the lower adjusted unit cost the answer carries', () => {
    const answer = quote({ priceAdjustmentPercent: -5, adjustedUnitCost: 1.9 });
    expect(answer.adjustedUnitCost).toBeLessThan(answer.unitCost ?? 0);
    expect(adjustedUnitCostText(answer, HOME)).toBe(
      formatCurrency(1.9, HOME, 6)
    );
    expect(adjustmentText(answer)).toBe('-5%');
  });
});

describe('OMS-REG-PRCM-EVL-06.4 an adjustment of −100% or less is rejected', () => {
  it('shows the bound at the field and saves nothing', () => {
    expect(ADJUSTMENT_FLOOR).toBe(-100);
    expect(adjustmentError(-100)).toBe('Must be more than −100%');
    expect(adjustmentError(-150)).toBe('Must be more than −100%');
    expect(adjustmentError(-99.99)).toBeUndefined();
    expect(adjustmentChange(TENDER, quote(), -100)).toBeUndefined();
    expect(adjustmentChange(TENDER, quote(), -120)).toBeUndefined();
  });
  it("says what the server's rejection means", () => {
    expect(
      rejectionText({ __typename: 'PriceAdjustmentTooLow', description: 'x' })
    ).toBe('A price adjustment must be more than −100%.');
  });
});

describe('OMS-REG-PRCM-EVL-06.5 an adjustment leaves the price per pack unchanged', () => {
  it('sends no price, and shows the price per pack and unit cost the answer carries unchanged', () => {
    const input = adjustmentChange(TENDER, quote(), 10);
    expect(input).not.toHaveProperty('pricePerPack');
    const before = quote();
    const answer = quote({ priceAdjustmentPercent: 10, adjustedUnitCost: 2.2 });
    expect(quotedPricePerPackText(answer, HOME)).toBe(
      quotedPricePerPackText(before, HOME)
    );
    expect(unitCostText(answer, HOME)).toBe(unitCostText(before, HOME));
  });
});

describe("OMS-REG-PRCM-EVL-06.6 an adjustment leaves the quote's totals unchanged", () => {
  it("shows the total the answer carries, which the adjustment didn't touch", () => {
    const before = quote();
    const answer = quote({ priceAdjustmentPercent: 10, adjustedUnitCost: 2.2 });
    expect(totalText(answer, HOME)).toBe(totalText(before, HOME));
  });
});

describe('the adjustment input', () => {
  it('is an input with prices, while the evaluation can be changed', () => {
    expect(adjustmentEditable(true, 'edit')).toBe(true);
    expect(adjustmentEditable(false, 'edit')).toBe(false);
    expect(adjustmentEditable(true, 'read')).toBe(false);
    expect(adjustmentEditable(true, 'closed')).toBe(false);
  });
  it('shows nothing while price blind, the value when read only, the input otherwise', () => {
    expect(adjustmentCell(false, 'edit')).toBe('hidden');
    expect(adjustmentCell(false, 'read')).toBe('hidden');
    expect(adjustmentCell(true, 'edit')).toBe('input');
    expect(adjustmentCell(true, 'read')).toBe('value');
    expect(adjustmentCell(true, 'closed')).toBe('value');
  });
  it('saves nothing when left unchanged', () => {
    expect(
      adjustmentChange(TENDER, quote({ priceAdjustmentPercent: 10 }), 10)
    ).toBeUndefined();
  });
});
