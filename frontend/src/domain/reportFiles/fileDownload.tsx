import { createSignal, type JSX } from 'solid-js';
import { t } from '../../intl';
import type { SaveBlobResult } from '../../platform/openDocument';
import { AlertCircleIcon, CheckIcon, DownloadIcon } from '../../ui/icons';
import { createFlash } from '../../ui/utils/createFlash';

export type DownloadOutcome = 'saved' | 'failed';

/**
 * A plain download button's state, for a button that saves a file the app
 * already holds (first used by the tender Items tab's Download the template
 * and Download items list). It sits beside ListExportAction, the list
 * screens' Export, which reports the same outcomes but shows a failure in a
 * dialog where this leaves it in a banner under the button; the two are to
 * settle on one.
 *
 * The file leaves the app, so the button reports the outcome itself
 * (spec/ui-standards/controls.md › action feedback): busy while the file is
 * handed over, then "Saved" or "Download failed" on the button for a moment.
 * A failure's message stays for the banner under the button until the next
 * try. A dismissed save picker is the user declining, so it reports nothing.
 * On the web the browser takes the file and this always reads "Saved"; a
 * failure shows on Android, where saving goes through the save picker.
 */
export const createFileDownload = () => {
  const [busy, setBusy] = createSignal(false);
  const outcome = createFlash<DownloadOutcome>();
  const [failure, setFailure] = createSignal<string>();

  const run = async (save: () => Promise<SaveBlobResult>): Promise<void> => {
    if (busy()) return;
    setBusy(true);
    setFailure(undefined);
    outcome.clear();
    try {
      const result = await save();
      if (!result.ok) {
        outcome.show('failed');
        setFailure(result.message);
      } else if (result.saved) outcome.show('saved');
    } finally {
      setBusy(false);
    }
  };

  return { busy, outcome: outcome.value, failure, run };
};

/** The button's label: its own, or the outcome for a moment after a try. */
export const downloadLabel = (
  outcome: DownloadOutcome | undefined,
  label: string
): string =>
  outcome === 'saved'
    ? t('messages.saved')
    : outcome === 'failed'
      ? t('message.download-failed')
      : label;

/**
 * The button's icon, following its label: its own (a download arrow unless
 * given another), or the outcome's for a moment after a try.
 */
export const downloadIcon = (
  outcome: DownloadOutcome | undefined,
  resting?: () => JSX.Element
): JSX.Element =>
  outcome === 'saved' ? (
    <CheckIcon />
  ) : outcome === 'failed' ? (
    <AlertCircleIcon />
  ) : resting ? (
    resting()
  ) : (
    <DownloadIcon />
  );
