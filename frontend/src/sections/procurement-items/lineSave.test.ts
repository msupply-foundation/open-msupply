import { describe, expect, it, vi } from 'vitest';
import { saveTenderLine, type LineSaveDeps } from './lineSave';
import type { LineSave } from './lineWindow';

const insert: LineSave = {
  kind: 'insert',
  input: { id: 'new-line', tenderId: 'tender-1', itemId: 'item-1' },
};

const deps = (response: Awaited<ReturnType<LineSaveDeps['send']>>) => ({
  send: vi.fn(async () => response),
  refetch: vi.fn(),
});

describe('OMS-REG-PRCM-ITM-02.1 a retried Add of the same line re-reads the list', () => {
  it('re-reads the list when the server already holds the line under that id', async () => {
    const d = deps({
      __typename: 'InsertTenderLineError',
      error: {
        __typename: 'RecordAlreadyExist',
        description: 'Record already exists',
      },
    });
    const outcome = await saveTenderLine(d, insert);
    expect(outcome.kind).toBe('refused');
    expect(d.refetch).toHaveBeenCalledOnce();
  });

  it('re-reads the list after a saved line', async () => {
    const d = deps({ __typename: 'TenderLineNode' } as never);
    expect(await saveTenderLine(d, insert)).toEqual({ kind: 'done' });
    expect(d.refetch).toHaveBeenCalledOnce();
  });

  it('leaves the list alone for any other refusal', async () => {
    const d = deps({
      __typename: 'InsertTenderLineError',
      error: {
        __typename: 'TenderNotInPlanning',
        description: 'Tender is not in planning',
      },
    } as never);
    const outcome = await saveTenderLine(d, insert);
    expect(outcome.kind).toBe('refused');
    expect(d.refetch).not.toHaveBeenCalled();
  });

  it('leaves the list alone when the request did not go through', async () => {
    const d = deps(undefined);
    expect(await saveTenderLine(d, insert)).toEqual({ kind: 'failed' });
    expect(d.refetch).not.toHaveBeenCalled();
  });
});
