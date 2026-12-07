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
  /** Re-reads the tender, so the page shows the status it now has. */
  refetchTender: () => unknown;
}

/**
 * Sends a line window's save and re-reads the list, so its numbers and marks
 * are the server's. A refusal keeps the window open. `RecordAlreadyExist`
 * means an earlier request under this id did reach the server, so the list is
 * re-read for it too: the window's "Cancel to see it in the list" is then true.
 * `TenderNotInPlanning` means the tender's status changed under the window, so
 * the tender is re-read and the page behind the window shows the status it has.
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
    if (response.error.__typename === 'TenderNotInPlanning')
      await deps.refetchTender();
    return { kind: 'refused', refusal: response.error };
  }
  await deps.refetch();
  return { kind: 'done' };
};
