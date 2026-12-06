import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchReportFile } from './files';

const respondWith = (disposition: string) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response('report', {
          headers: { 'content-disposition': disposition },
        })
    )
  );

const filenameOf = async () => {
  const file = await fetchReportFile('file-id');
  if (file.kind !== 'success') throw new Error(file.message);
  return file.filename;
};

describe('fetchReportFile', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('names the file as the server does', async () => {
    respondWith('inline; filename="20261201_204349_GRY_Dispatch Summary.xlsx"');
    expect(await filenameOf()).toBe(
      '20261201_204349_GRY_Dispatch Summary.xlsx'
    );
  });

  // #2990: a report whose name isn't in English comes with an encoded name
  // beside an ASCII stand-in, and is saved under the encoded one
  it.each([
    '20261201_203525_GRY_ລາຍການຕາມຊື່ (ຕາຕະລາງໄຂວ້).xlsx',
    '20261201_212326_GRY_سند تسلیمی موجودی.xlsx',
  ])('keeps a non-English report name: %s', async name => {
    respondWith(
      `inline; filename="20261201_GRY__.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}`
    );
    expect(await filenameOf()).toBe(name);
  });
});
