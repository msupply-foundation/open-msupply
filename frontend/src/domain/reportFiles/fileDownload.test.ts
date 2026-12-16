import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRoot } from 'solid-js';
import type { SaveBlobResult } from '../../platform/openDocument';
import { FLASH_MS } from '../../ui/utils/createFlash';
import { createFileDownload, downloadLabel } from './fileDownload';

// OMS-REG-PRCM-ITM-07.15 (Download the template), OMS-REG-PRCM-ITM-08.17
// (Export issues) and OMS-REG-PRCM-ITM-10.6 (Download items list), the tender
// Items tab's downloads, which use this first: the button says whether the
// file was saved. The catalogs aren't loaded here, so labels read as keys.

const withDownload = async (
  result: SaveBlobResult,
  check: (download: ReturnType<typeof createFileDownload>) => void
) => {
  let dispose = () => {};
  const download = createRoot(d => {
    dispose = d;
    return createFileDownload();
  });
  await download.run(() => Promise.resolve(result));
  check(download);
  dispose();
};

describe('createFileDownload (ITM-07.15, ITM-08.17, ITM-10.6)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('says Saved for a moment once the file is saved', async () => {
    await withDownload({ ok: true, saved: true }, download => {
      expect(download.outcome()).toBe('saved');
      expect(downloadLabel(download.outcome(), 'Download')).toBe(
        'messages.saved'
      );
      expect(download.failure()).toBeUndefined();
      vi.advanceTimersByTime(FLASH_MS);
      expect(download.outcome()).toBeUndefined();
      expect(downloadLabel(download.outcome(), 'Download')).toBe('Download');
    });
  });

  it('says Download failed and keeps the reason when the file is not saved', async () => {
    await withDownload({ ok: false, message: 'No SaveFile plugin' }, d => {
      expect(d.outcome()).toBe('failed');
      expect(downloadLabel(d.outcome(), 'Download')).toBe(
        'message.download-failed'
      );
      expect(d.failure()).toBe('No SaveFile plugin');
      // The label reverts; the reason stays for the banner.
      vi.advanceTimersByTime(FLASH_MS);
      expect(d.outcome()).toBeUndefined();
      expect(d.failure()).toBe('No SaveFile plugin');
    });
  });

  it('says nothing when the save picker is closed without saving', async () => {
    await withDownload({ ok: true, saved: false }, download => {
      expect(download.outcome()).toBeUndefined();
      expect(download.failure()).toBeUndefined();
    });
  });

  it('is busy while saving, takes no second try, and clears an old failure on the next', async () => {
    const download = createRoot(() => createFileDownload());
    let finish: (result: SaveBlobResult) => void = () => {};
    const save = vi.fn(
      () => new Promise<SaveBlobResult>(resolve => (finish = resolve))
    );
    await download.run(() =>
      Promise.resolve<SaveBlobResult>({ ok: false, message: 'first' })
    );
    expect(download.failure()).toBe('first');

    const running = download.run(save);
    expect(download.busy()).toBe(true);
    expect(download.failure()).toBeUndefined();
    void download.run(save);
    expect(save).toHaveBeenCalledTimes(1);
    finish({ ok: true, saved: true });
    await running;
    expect(download.busy()).toBe(false);
    expect(download.outcome()).toBe('saved');
  });
});
