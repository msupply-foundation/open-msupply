import { beforeAll, describe, expect, it } from 'vitest';
import { emptyListText, showsDocumentList } from './DocumentUploadPanel';
import { setDictionaries, setLocale } from '../../../intl/intl';
import commonEn from '../../../intl/locales/en/common.json';

// The documents panel's options for a panel inside a card titled for its
// documents (spec/ui-standards/components.md, record-documents panel; the
// tender Plan tab's cards, OMS-REG-PRCM-PLN-03.16 and .17): with no headings
// and `emptyText={null}`, an empty panel ends at its upload area. Without
// them a Documents tab keeps its heading and its empty line.

beforeAll(() => {
  setDictionaries({ en: commonEn });
  setLocale('en');
});

describe('emptyListText', () => {
  it('defaults to "No documents have been uploaded"', () => {
    expect(emptyListText(undefined)).toBe('No documents have been uploaded');
  });

  it("shows the caller's own line", () => {
    expect(emptyListText('None yet')).toBe('None yet');
  });

  it('.17 shows nothing for null', () => {
    expect(emptyListText(null)).toBeUndefined();
  });
});

describe('showsDocumentList', () => {
  const empty = {
    documentCount: 0,
    emptyText: null,
    headingsHidden: true,
    openError: undefined,
  };

  it('.17 hides an empty, headless list with nothing to say', () => {
    expect(showsDocumentList(empty)).toBe(false);
  });

  it('shows it once it has a document', () => {
    expect(showsDocumentList({ ...empty, documentCount: 1 })).toBe(true);
  });

  it('shows it while a file failed to open, to report the failure', () => {
    expect(showsDocumentList({ ...empty, openError: 'Could not open' })).toBe(
      true
    );
  });

  it('keeps the default panel as it is: heading and empty line', () => {
    expect(
      showsDocumentList({
        ...empty,
        emptyText: undefined,
        headingsHidden: undefined,
      })
    ).toBe(true);
    expect(showsDocumentList({ ...empty, headingsHidden: false })).toBe(true);
    expect(showsDocumentList({ ...empty, emptyText: undefined })).toBe(true);
  });
});
