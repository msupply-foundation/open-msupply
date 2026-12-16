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
  refetchTender: vi.fn(),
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

  it('leaves the list and the tender alone for any other refusal', async () => {
    const d = deps({
      __typename: 'InsertTenderLineError',
      error: {
        __typename: 'TenderIsFinalised',
        description: 'Tender is finalised',
      },
    } as never);
    const outcome = await saveTenderLine(d, insert);
    expect(outcome.kind).toBe('refused');
    expect(d.refetch).not.toHaveBeenCalled();
    expect(d.refetchTender).not.toHaveBeenCalled();
  });

  it('leaves the list and the tender alone when the request did not go through', async () => {
    const d = deps(undefined);
    expect(await saveTenderLine(d, insert)).toEqual({ kind: 'failed' });
    expect(d.refetch).not.toHaveBeenCalled();
    expect(d.refetchTender).not.toHaveBeenCalled();
  });

  it('does not re-read the tender after a saved line', async () => {
    const d = deps({ __typename: 'TenderLineNode' } as never);
    await saveTenderLine(d, insert);
    expect(d.refetchTender).not.toHaveBeenCalled();
  });
});

const notInPlanning = (
  typename: 'InsertTenderLineError' | 'UpdateTenderLineError'
) =>
  ({
    __typename: typename,
    error: {
      __typename: 'TenderNotInPlanning',
      description: 'Tender is not in planning',
    },
  }) as never;

describe('OMS-REG-PRCM-ITM-02.6 adding a line to a tender that left Planning re-reads the tender', () => {
  it('re-reads the tender once, so the page shows its new status', async () => {
    const d = deps(notInPlanning('InsertTenderLineError'));
    expect((await saveTenderLine(d, insert)).kind).toBe('refused');
    expect(d.refetchTender).toHaveBeenCalledOnce();
  });
});

describe('OMS-REG-PRCM-ITM-03.10 changing a line of a tender that left Planning re-reads the tender', () => {
  it('re-reads the tender once, so the page shows its new status', async () => {
    const update = {
      kind: 'update',
      input: { id: 'line-1' },
    } as unknown as LineSave;
    const d = deps(notInPlanning('UpdateTenderLineError'));
    expect((await saveTenderLine(d, update)).kind).toBe('refused');
    expect(d.refetchTender).toHaveBeenCalledOnce();
  });
});
