import type { LineError, LineSave } from './lineWindow';
import type { WindowOutcome } from './lineWindows';
import type {
  InsertTenderLineResult,
  UpdateTenderLineResult,
} from './tenderItems.generated';

type LineResponse =
  | InsertTenderLineResult['insertTenderLine']
  | UpdateTenderLineResult['updateTenderLine'];

export interface LineSaveDeps {
  /** Sends the request; `undefined` when it did not go through. */
  send: (request: LineSave) => Promise<LineResponse | undefined>;
  /** Re-reads the tab's list. */
  refetch: () => unknown;
}

/**
 * Sends a line window's save and re-reads the list, so its numbers and marks
 * are the server's. A refusal keeps the window open. `RecordAlreadyExist`
 * means an earlier request under this id did reach the server, so the list is
 * re-read for it too: the window's "Cancel to see it in the list" is then true.
 */
export const saveTenderLine = async (
  deps: LineSaveDeps,
  request: LineSave
): Promise<WindowOutcome<LineError>> => {
  const response = await deps.send(request);
  if (!response) return { kind: 'failed' };
  if (response.__typename !== 'TenderLineNode') {
    if (response.error.__typename === 'RecordAlreadyExist')
      await deps.refetch();
    return { kind: 'refused', refusal: response.error };
  }
  await deps.refetch();
  return { kind: 'done' };
};
