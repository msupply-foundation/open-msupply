import { convert_data } from '../convert_data';
import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'fs';
import { join } from 'path';
import manifest from '../../../report-manifest.json';
import argumentSchema from '../../../argument_schemas/arguments.json';
import argumentUi from '../../../argument_schemas/arguments_ui.json';

// The tender's lines as tenderLines returns them, out of line order, with
// item A on two lines; the counts as the SQL queries return them
const lines = [
  { lineNumber: 2, itemId: 'item-b', itemCode: 'ORS', itemName: 'Oral rehydration salts' },
  { lineNumber: 1, itemId: 'item-a', itemCode: 'AMX500', itemName: 'Amoxicillin 500mg capsules' },
  { lineNumber: 3, itemId: 'item-a', itemCode: 'AMX500', itemName: 'Amoxicillin 500mg capsules' },
  { lineNumber: 4, itemId: 'item-c', itemCode: 'ZNC20', itemName: 'Zinc 20mg tablets' },
];

const earlier = (tender_id, tender_number, advertised_datetime, item_id, suppliers_quoting) => ({
  tender_id,
  tender_number,
  advertised_datetime,
  item_id,
  suppliers_quoting,
});

// Six earlier tenders, numbered by when they were advertised. Tender 30 had
// item A only; tender 31 had item B only, and no one quoted for it.
const earlierRows = [
  earlier('t-35', 35, '2026-06-01 09:00:00', 'item-a', 2),
  earlier('t-35', 35, '2026-06-01 09:00:00', 'item-b', 1),
  earlier('t-34', 34, '2026-05-01 09:00:00', 'item-a', 4),
  earlier('t-33', 33, '2026-04-01 09:00:00', 'item-a', 3),
  earlier('t-32', 32, '2026-03-01 09:00:00', 'item-a', 1),
  earlier('t-31', 31, '2026-02-01 09:00:00', 'item-b', 0),
  earlier('t-30', 30, '2026-01-01 09:00:00', 'item-a', 5),
];

const response = (args = {}, rows = earlierRows) => ({
  arguments: { timezone: 'Pacific/Auckland', ...args },
  data: {
    tender: { id: 'tender-1', number: 42, description: 'Essential medicines 2027' },
    tenderLines: { nodes: lines },
    thisTenderCompetition: [
      { item_id: 'item-a', suppliers_quoting: 3 },
      { item_id: 'item-b', suppliers_quoting: 0 },
      { item_id: 'item-c', suppliers_quoting: 1 },
    ],
    earlierTenderCompetition: rows,
  },
});

const report = (args, rows) => convert_data(response(args, rows)).data.competitionTrends;
const properties = argumentSchema.definitions.CompetitionTrendsOptions.properties;

describe('OMS-REG-PRCM-SRC-10.6: suppliers quoting for each item, on this tender and each earlier one', () => {
  it('is a TENDER report that reads no quote', () => {
    expect(manifest.context).toBe('TENDER');
    expect(manifest.name).toBe('Competition Trends');
    expect(manifest.queries.sql).toEqual(['thisTenderCompetition', 'earlierTenderCompetition']);
    const query = readFileSync(join(__dirname, '../../../src/query.graphql'), 'utf8');
    expect(query).not.toMatch(/tenderQuotes/);
    for (const name of manifest.queries.sql) {
      const sql = readFileSync(join(__dirname, `../../../src/${name}.sql`), 'utf8');
      expect(sql).not.toMatch(/price|manufacturer|brand/i);
    }
  });

  it('only counts earlier tenders of the store that reached Responses Received', () => {
    const sql = readFileSync(join(__dirname, '../../../src/earlierTenderCompetition.sql'), 'utf8');
    expect(sql).toMatch(/earlier\.store_id = this_tender\.store_id/);
    expect(sql).toMatch(/earlier\.responses_received_datetime IS NOT NULL/);
  });

  it('lists one row for each item, in the order of its first line, with this tender\'s count', () => {
    const rows = report({ earlierTenders: 5 }).rows;
    expect(rows.map(row => [row.itemCode, row.itemName, row.thisTender])).toEqual([
      ['AMX500', 'Amoxicillin 500mg capsules', 3],
      ['ORS', 'Oral rehydration salts', 0],
      ['ZNC20', 'Zinc 20mg tablets', 1],
    ]);
  });

  it('heads a column for each earlier tender, latest first, by its number and advertised date', () => {
    const { earlierTenders } = report({ earlierTenders: 5 }, earlierRows.slice().reverse());
    expect(earlierTenders).toEqual([
      { number: 35, advertisedDatetime: '2026-06-01T09:00:00Z' },
      { number: 34, advertisedDatetime: '2026-05-01T09:00:00Z' },
      { number: 33, advertisedDatetime: '2026-04-01T09:00:00Z' },
      { number: 32, advertisedDatetime: '2026-03-01T09:00:00Z' },
      { number: 31, advertisedDatetime: '2026-02-01T09:00:00Z' },
    ]);
  });

  it("counts each item's suppliers on each earlier tender, blank where the tender didn't have it", () => {
    const rows = report({ earlierTenders: 5 }).rows;
    expect(rows.map(row => row.earlier)).toEqual([
      ['2', '4', '3', '1', ''],
      ['1', '', '', '', '0'],
      ['', '', '', '', ''],
    ]);
  });

  it("reads Postgres's date and time as UTC too", () => {
    const { earlierTenders } = report({ earlierTenders: 1 }, [
      earlier('t-35', 35, '2026-06-01T09:00:00.5', 'item-a', 2),
    ]);
    expect(earlierTenders[0].advertisedDatetime).toBe('2026-06-01T09:00:00.5Z');
  });

  it('has only this tender when the store has no earlier tender with its items', () => {
    const trends = report({ earlierTenders: 5 }, []);
    expect(trends.earlierTenders).toEqual([]);
    expect(trends.rows.map(row => row.earlier)).toEqual([[], [], []]);
  });
});

describe('OMS-REG-PRCM-SRC-10.7: no more earlier tenders than the number chosen', () => {
  it('asks how many earlier tenders to show, 5 by default', () => {
    expect(properties.earlierTenders).toMatchObject({ type: 'integer', default: 5, minimum: 1 });
    expect(argumentUi.elements).toEqual([
      { type: 'Control', scope: '#/properties/earlierTenders', label: 'Earlier tenders' },
    ]);
  });

  it('shows the latest earlier tenders, up to the number chosen', () => {
    for (const [chosen, numbers] of [
      [1, [35]],
      [2, [35, 34]],
      [6, [35, 34, 33, 32, 31, 30]],
      [10, [35, 34, 33, 32, 31, 30]],
    ]) {
      const trends = report({ earlierTenders: chosen });
      expect(trends.earlierTenders.map(tender => tender.number)).toEqual(numbers);
      for (const row of trends.rows) expect(row.earlier).toHaveLength(numbers.length);
    }
  });

  it('shows 5 when no number is given', () => {
    for (const args of [{}, { earlierTenders: null }, { earlierTenders: '' }, { earlierTenders: 'many' }]) {
      const trends = report(args);
      expect(trends.earlierTenderLimit).toBe(5);
      expect(trends.earlierTenders.map(tender => tender.number)).toEqual([35, 34, 33, 32, 31]);
    }
  });

  it('shows at least 1, and the whole number below one that is not', () => {
    for (const [chosen, limit, numbers] of [
      [0, 1, [35]],
      [-3, 1, [35]],
      [2.5, 2, [35, 34]],
      [0.5, 1, [35]],
      ['3', 3, [35, 34, 33]],
    ]) {
      const trends = report({ earlierTenders: chosen });
      // The header names the number that is shown
      expect(trends.earlierTenderLimit).toBe(limit);
      expect(trends.earlierTenders.map(tender => tender.number)).toEqual(numbers);
    }
  });
});
