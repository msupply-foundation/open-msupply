import { describe, expect, it } from 'vitest';
import { customerReturnsToCsv } from './customerReturnsToCsv';
import { statusLabel } from '../detail/returnStatus';
import type { CustomerReturnsResult } from './customerReturns.generated';

type ReturnRow = Extract<
  CustomerReturnsResult['invoices'],
  { __typename: 'InvoiceConnector' }
>['nodes'][number];

// Anchors: spec/customer-returns/cases/OMS-REG-DIST-07.
//   .15 — The list exports to CSV
// The download plumbing (blob / Excel conversion) is out of scope for a unit;
// here we pin the row → CSV projection. In node the catalog isn't loaded, so
// t() falls back to its keys — header assertions pin keys standing in for the
// translated labels; the data cells are exact.

const row = (over: Partial<ReturnRow> = {}): ReturnRow => ({
  id: 'ret-1',
  otherPartyName: 'Lodudu HP',
  status: 'NEW',
  invoiceNumber: 42,
  // Mid-morning UTC: 28 July in every zone the suite runs in, from Los Angeles
  // to Auckland.
  createdDatetime: '2026-07-28T10:14:15.191530+00:00',
  comment: 'damaged',
  theirReference: 'ref-9',
  colour: null,
  onHold: false,
  linkedShipment: null,
  lines: { totalCount: 1 },
  customFields: null,
  ...over,
});

const createdCells = (rows: ReturnRow[]): string[] =>
  customerReturnsToCsv(rows)
    .split('\r\n')
    .slice(1)
    .map(line => line.split(',')[3]!);

describe('OMS-REG-DIST-07.15 — customer returns list CSV export', () => {
  it('emits one header row plus one line per return, columns in list order', () => {
    const [header, ...lines] = customerReturnsToCsv([row()]).split('\r\n');
    expect(header!.split(',')).toEqual([
      'label.name',
      'label.status',
      'label.number',
      'label.created',
      'label.reference',
      'label.comment',
    ]);
    expect(lines).toEqual([
      `Lodudu HP,${statusLabel('NEW')},42,28/07/2026,ref-9,damaged`,
    ]);
  });

  it('writes Created as the local date in the locale format, never the UTC timestamp', () => {
    expect(createdCells([row()])).toEqual(['28/07/2026']);
  });

  it('dates Created by the local day where it differs from the UTC day', () => {
    // Just after and just before local midnight on 25 November. One of the two
    // falls on another UTC day in any zone off UTC: just after midnight in New
    // Zealand is still the 24th in UTC, just before midnight in Los Angeles is
    // already the 26th. Both are the 25th to the user, as the list shows them.
    const justAfterMidnight = new Date(2026, 10, 25, 0, 30).toISOString();
    const justBeforeMidnight = new Date(2026, 10, 25, 23, 30).toISOString();
    expect(
      createdCells([
        row({ createdDatetime: justAfterMidnight }),
        row({ createdDatetime: justBeforeMidnight }),
      ])
    ).toEqual(['25/11/2026', '25/11/2026']);
  });
});
