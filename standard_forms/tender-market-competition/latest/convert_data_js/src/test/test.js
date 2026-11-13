import { convert_data } from '../convert_data';
import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'fs';
import { join } from 'path';
import manifest from '../../../report-manifest.json';

// The lines as tenderLines returns them, out of line order, and the counts as
// the lineCompetition SQL query returns them
const response = ({ counts } = {}) => ({
  arguments: { timezone: 'Pacific/Auckland' },
  data: {
    tender: { id: 'tender-1', number: 42, description: 'Essential medicines 2027' },
    tenderLines: {
      nodes: [
        { id: 'line-3', lineNumber: 3, itemCode: 'PCM500', itemName: 'Paracetamol 500mg tablets' },
        { id: 'line-1', lineNumber: 1, itemCode: 'AMX500', itemName: 'Amoxicillin 500mg capsules' },
        { id: 'line-4', lineNumber: 4, itemCode: 'ZNC20', itemName: 'Zinc 20mg tablets' },
        { id: 'line-2', lineNumber: 2, itemCode: 'ORS', itemName: 'Oral rehydration salts' },
      ],
    },
    lineCompetition: counts || [
      { tender_line_id: 'line-1', suppliers_quoting: 3, quote_count: 4 },
      { tender_line_id: 'line-2', suppliers_quoting: 0, quote_count: 0 },
      { tender_line_id: 'line-3', suppliers_quoting: 1, quote_count: 2 },
      { tender_line_id: 'line-4', suppliers_quoting: 2, quote_count: 2 },
    ],
  },
});

const report = input => convert_data(input).data.marketCompetition;

describe('OMS-REG-PRCM-SRC-10.4: for each line, how many suppliers quoted and how many quotes', () => {
  it('is a TENDER report with no options, counting in SQL beside the tender query', () => {
    expect(manifest.context).toBe('TENDER');
    expect(manifest.name).toBe('Market Competition');
    expect(manifest.arguments).toBeUndefined();
    expect(manifest.queries.sql).toEqual(['lineCompetition']);
  });

  it('reads no quote: neither tenderQuotes nor a price or product', () => {
    const query = readFileSync(join(__dirname, '../../../src/query.graphql'), 'utf8');
    expect(query).not.toMatch(/tenderQuotes/);
    const sql = readFileSync(join(__dirname, '../../../src/lineCompetition.sql'), 'utf8');
    expect(sql).not.toMatch(/price|manufacturer|brand/i);
  });

  it('lists one row for each line, in line-number order, with its item and counts', () => {
    expect(report(response()).rows).toEqual([
      { lineNumber: 1, itemCode: 'AMX500', itemName: 'Amoxicillin 500mg capsules', suppliersQuoting: 3, quoteCount: 4 },
      { lineNumber: 2, itemCode: 'ORS', itemName: 'Oral rehydration salts', suppliersQuoting: 0, quoteCount: 0 },
      { lineNumber: 3, itemCode: 'PCM500', itemName: 'Paracetamol 500mg tablets', suppliersQuoting: 1, quoteCount: 2 },
      { lineNumber: 4, itemCode: 'ZNC20', itemName: 'Zinc 20mg tablets', suppliersQuoting: 2, quoteCount: 2 },
    ]);
  });

  it('counts a line the query has no row for as quoted by no one', () => {
    const rows = report(response({ counts: [] })).rows;
    expect(rows.map(row => [row.suppliersQuoting, row.quoteCount])).toEqual([
      [0, 0],
      [0, 0],
      [0, 0],
      [0, 0],
    ]);
  });

  it('reads a count the database returns as text', () => {
    const rows = report(
      response({ counts: [{ tender_line_id: 'line-1', suppliers_quoting: '2', quote_count: '5' }] }),
    ).rows;
    expect(rows[0]).toMatchObject({ suppliersQuoting: 2, quoteCount: 5 });
  });

  it('leaves the raw lines and counts out', () => {
    const data = convert_data(response()).data;
    expect(data.tenderLines).toBeUndefined();
    expect(data.lineCompetition).toBeUndefined();
  });
});

describe("OMS-REG-PRCM-SRC-10.5: the foot counts lines with no, one, and two or more suppliers", () => {
  it('counts each line once, by how many suppliers quoted for it', () => {
    expect(report(response())).toMatchObject({
      noSupplierLines: 1,
      oneSupplierLines: 1,
      twoOrMoreSupplierLines: 2,
    });
  });

  it('counts every line as having no supplier when nothing is quoted', () => {
    expect(report(response({ counts: [] }))).toMatchObject({
      noSupplierLines: 4,
      oneSupplierLines: 0,
      twoOrMoreSupplierLines: 0,
    });
  });
});
