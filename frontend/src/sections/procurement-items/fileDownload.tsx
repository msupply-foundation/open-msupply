import { createSignal } from 'solid-js';
import { t } from '@/intl';
import type { SaveBlobResult } from '@/platform/openDocument';
import { AlertCircleIcon, CheckIcon, DownloadIcon } from '@/ui/icons';
import { createFlash } from '@/ui/utils/createFlash';

export type DownloadOutcome = 'saved' | 'failed';

/**
 * A download button's state, for the Items tab's two downloads (Download the
 * template, Download items list), which save a file the app already holds.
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

/** The button's icon, following its label. */
export const downloadIcon = (outcome: DownloadOutcome | undefined) =>
  outcome === 'saved' ? (
    <CheckIcon />
  ) : outcome === 'failed' ? (
    <AlertCircleIcon />
  ) : (
    <DownloadIcon />
  );
