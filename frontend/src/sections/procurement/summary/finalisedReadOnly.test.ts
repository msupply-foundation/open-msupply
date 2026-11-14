import { describe, expect, it } from 'vitest';
import {
  canChangeLines,
  showsAddItem,
  selectionEnabled,
} from '../../procurement-items/itemsList';
import { lineFieldStates } from '../../procurement-items/lineWindow';
import {
  addSuppliersAction,
  canChangeSuppliers,
  routeRow,
} from '../../procurement-sourcing/invitedSuppliers';
import { detailsReadOnly } from '../../procurement-sourcing/supplierDetails';
import { canLoadQuotes } from '../../procurement-sourcing/loadQuotes';
import { quoteActionsShown } from '../../procurement-sourcing/quoteDetails';
import {
  quoteDocumentAccess,
  supplierDocumentAccess,
} from '../../procurement-sourcing/sourceDocuments';
import {
  canChangeQuote,
  evaluationEditable,
} from '../../procurement-evaluation/linePage';
import { evaluationMode } from '../../procurement-evaluation/judging';
import {
  fieldState,
  internalDocumentsPanel,
  suppliersDocumentsPanel,
  PLAN_FIELDS,
} from '../../procurement-plan/planDetails';
import { documentRows } from '../documents/tenderDocuments';
import { canFinalise } from './finalise';

// What a finalised tender lets a user do (spec/procurement rules § finalising
// a tender: "Nothing on it or its parts can change"; S5 › at Finalised). Each
// stage owns its own read-only rule; this checks every one of them at
// Finalised, for a user who has every ability, so a stage that forgets
// Finalised shows here.

const PAST = '2026-01-01T00:00:00Z';
const NOW = new Date('2026-06-01T00:00:00Z');

describe('OMS-REG-PRCM-08.5 changing a finalised tender is rejected', () => {
  it('shows every Plan detail, the notes too, as a read-only value', () => {
    for (const field of PLAN_FIELDS)
      expect(fieldState(field, 'FINALISED', true)).toBe('readOnly');
  });

  it('offers no Finalise action', () => {
    expect(canFinalise('FINALISED', true)).toBe(false);
  });
});

describe('OMS-REG-PRCM-08.6 a finalised tender’s lines, invited suppliers, quotes and documents are read only', () => {
  it('Items: no line can be added, selected, moved or deleted, and the line window opens with no input', () => {
    expect(canChangeLines('FINALISED', true)).toBe(false);
    expect(showsAddItem('FINALISED', true)).toBe(false);
    expect(selectionEnabled('FINALISED', true)).toBe(false);
    expect(lineFieldStates('FINALISED', true)).toEqual({
      item: false,
      quantity: false,
      supplyConditions: false,
      estimatedPrice: false,
      internalComment: false,
    });
  });

  it('Source: no supplier can be invited or removed, and their details are read only', () => {
    expect(canChangeSuppliers('FINALISED', true)).toBe(false);
    expect(addSuppliersAction('FINALISED', 'COMPETITIVE', 2, true).shown).toBe(
      false
    );
    expect(detailsReadOnly('FINALISED', true)).toBe(true);
    expect(routeRow('FINALISED', 'OTHER', true, true)).toEqual({
      kind: 'none',
    });
  });

  it('Source: no quote can be loaded, changed or deleted', () => {
    expect(
      canLoadQuotes('FINALISED', 0, { mutate: true, changeQuotes: true })
    ).toBe(false);
    expect(
      canLoadQuotes('FINALISED', 3, { mutate: true, changeQuotes: true })
    ).toBe(false);
    expect(quoteActionsShown('FINALISED', true)).toBe(false);
  });

  it('Source: no supplier document or quote attachment can be uploaded or removed', () => {
    expect(supplierDocumentAccess('FINALISED', true)).toEqual({
      canUpload: false,
      canRemove: false,
    });
    expect(quoteDocumentAccess('FINALISED', true)).toEqual({
      canUpload: false,
      canRemove: false,
    });
  });

  it('Evaluate: no quote can be judged or changed on the line page', () => {
    expect(evaluationEditable('FINALISED', true, PAST, NOW)).toBe(false);
    expect(evaluationMode('FINALISED', true, PAST, NOW)).toBe('read');
    expect(canChangeQuote('FINALISED', true)).toBe(false);
  });

  it('Plan: no document can be uploaded or have a version removed', () => {
    expect(internalDocumentsPanel('FINALISED', true)).toEqual({
      canUpload: false,
      canRemove: false,
    });
    expect(suppliersDocumentsPanel('FINALISED', true)).toEqual({
      canUpload: false,
      canRemove: false,
    });
  });
});

describe('OMS-REG-PRCM-08.9 a finalised tender’s documents can still be downloaded', () => {
  it('lists every version with its download link, and none with remove', () => {
    const versions = [
      {
        id: 'v1',
        fileName: 'plan.pdf',
        createdDatetime: '2026-03-01T09:00:00Z',
        totalBytes: 10,
        user: { username: 'officer' },
      },
      {
        id: 'v2',
        fileName: 'plan.pdf',
        createdDatetime: '2026-03-02T09:00:00Z',
        totalBytes: 12,
        user: { username: 'officer' },
      },
    ];
    const [row] = documentRows([{ id: 'd1', versions }], {
      canRemove: internalDocumentsPanel('FINALISED', true).canRemove,
    });
    expect(row?.url).toContain('/d1/v2');
    expect(row?.canDelete).toBe(false);
    expect(row?.previousVersions?.map(v => [v.url, v.canDelete])).toEqual([
      [expect.stringContaining('/d1/v1'), false],
    ]);
  });
});
